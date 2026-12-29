package io.github.davidosanjoss.apollo

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.TextUtils
import android.util.AtomicFile
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.ArrayAdapter
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.PopupMenu
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import android.content.ClipData
import android.content.ClipboardManager
import android.net.Uri
import android.window.OnBackInvokedDispatcher
import java.io.File
import org.json.JSONObject
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoSessionSettings
import org.mozilla.geckoview.GeckoView
import org.mozilla.geckoview.WebRequestError
import org.mozilla.geckoview.WebResponse

/**
 * A tela do navegador: barra de cima (workspace, endereço, abas, menu) e a página.
 * As regras ficam no [BrowserModel]; aqui só o GeckoView e os toques.
 */
class MainActivity : Activity() {
    val app get() = application as ApolloApp
    val runtime get() = app.runtime
    private val prompts by lazy { PagePrompts(this) }
    private val permissions by lazy { SitePermissions(this) }
    /** Abas em "versão para computador". */
    private val desktopTabs = mutableSetOf<String>()
    private lateinit var findBar: LinearLayout
    private lateinit var findInput: EditText
    private lateinit var findCount: TextView
    private lateinit var model: BrowserModel
    private lateinit var stateFile: AtomicFile

    private lateinit var gecko: GeckoView
    private lateinit var address: EditText
    private lateinit var wsButton: TextView
    private lateinit var tabsButton: TextView
    private lateinit var progress: ProgressBar
    private lateinit var toolbar: LinearLayout

    /** Sessões abertas, da menos para a mais usada: além do limite, as antigas hibernam. */
    private val sessions = LinkedHashMap<String, GeckoSession>(16, 0.75f, true)
    private val canGoBack = mutableSetOf<String>()
    private val canGoForward = mutableSetOf<String>()
    private val main = Handler(Looper.getMainLooper())
    private val saveSoon = Runnable { save() }
    /** Senhas de uso único dos botões "Abrir mesmo assim" (só HTTPS) → endereço liberado. */
    private val httpTokens = mutableMapOf<String, String>()

    /** Tema da interface: escuro conforme a configuração (ou o sistema). Diálogos usam [ui]. */
    var dark = false
        private set
    lateinit var ui: Context
        private set
    private lateinit var root: LinearLayout
    private lateinit var menuButton: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        stateFile = AtomicFile(File(filesDir, "state.json"))
        model = BrowserModel.fromJson(load())
        buildUi()
        paint()
        if (Build.VERSION.SDK_INT >= 33) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { back() }
        }
        if (!openFromIntent(intent)) show()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        openFromIntent(intent)
    }

    // ------------------------------------------------------------ resultados (arquivos, permissões)

    private val results = mutableMapOf<Int, (Intent?) -> Unit>()
    private val permissionResults = mutableMapOf<Int, (Boolean) -> Unit>()
    private var nextRequest = 100

    /** Abre outra tela (ex.: escolher arquivo) e devolve o resultado (null = cancelou). */
    fun pickForResult(intent: Intent, done: (Intent?) -> Unit) {
        val code = nextRequest++
        results[code] = done
        try { startActivityForResult(intent, code) } catch (e: Exception) { results.remove(code); done(null) }
    }

    /** Pede permissões do Android; [done] recebe true se todas foram dadas. */
    fun requestAndroidPermissions(perms: Array<String>, done: (Boolean) -> Unit) {
        val code = nextRequest++
        permissionResults[code] = done
        requestPermissions(perms, code)
    }

    @Deprecated("API do Activity")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        results.remove(requestCode)?.invoke(if (resultCode == RESULT_OK) data else null)
    }

    override fun onRequestPermissionsResult(requestCode: Int, perms: Array<out String>, grants: IntArray) {
        super.onRequestPermissionsResult(requestCode, perms, grants)
        permissionResults.remove(requestCode)?.invoke(grants.isNotEmpty() && grants.all { it == android.content.pm.PackageManager.PERMISSION_GRANTED })
    }

    override fun onPause() {
        super.onPause()
        save()
    }

    @Deprecated("Antes do Android 13")
    override fun onBackPressed() = back()

    // ------------------------------------------------------------ tela

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private fun pill(context: Context, color: Int, radius: Int): GradientDrawable =
        GradientDrawable().apply { setColor(color); cornerRadius = radius.toFloat() }

    private fun buildUi() {
        root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(Color.WHITE) }
        toolbar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(8), dp(6), dp(4), dp(6))
        }
        wsButton = TextView(this).apply {
            gravity = Gravity.CENTER
            setTextColor(Color.WHITE)
            typeface = Typeface.DEFAULT_BOLD
            textSize = 15f
            contentDescription = "Workspaces"
            setOnClickListener { showWorkspaces() }
        }
        address = EditText(this).apply {
            isSingleLine = true
            hint = "Pesquisar ou digitar endereço"
            textSize = 15f
            imeOptions = EditorInfo.IME_ACTION_GO
            inputType = EditorInfo.TYPE_CLASS_TEXT or EditorInfo.TYPE_TEXT_VARIATION_URI
            setSelectAllOnFocus(true)
            background = pill(context, Color.parseColor("#f1f1f4"), dp(18))
            setPadding(dp(14), dp(8), dp(14), dp(8))
            setOnEditorActionListener { _, action, ev ->
                if (action == EditorInfo.IME_ACTION_GO || ev?.keyCode == KeyEvent.KEYCODE_ENTER) { go(text.toString()); true } else false
            }
        }
        tabsButton = TextView(this).apply {
            gravity = Gravity.CENTER
            typeface = Typeface.DEFAULT_BOLD
            textSize = 13f
            setTextColor(Color.parseColor("#333333"))
            background = GradientDrawable().apply { setStroke(dp(2), Color.parseColor("#333333")); cornerRadius = dp(5).toFloat() }
            contentDescription = "Abas"
            setOnClickListener { showTabs() }
        }
        menuButton = TextView(this).apply {
            text = "⋮"
            textSize = 22f
            gravity = Gravity.CENTER
            setTextColor(Color.parseColor("#333333"))
            contentDescription = "Menu"
            setOnClickListener { showMenu(it) }
        }
        toolbar.addView(wsButton, LinearLayout.LayoutParams(dp(34), dp(34)).apply { marginEnd = dp(8) })
        toolbar.addView(address, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        toolbar.addView(tabsButton, LinearLayout.LayoutParams(dp(28), dp(28)).apply { marginStart = dp(10) })
        toolbar.addView(menuButton, LinearLayout.LayoutParams(dp(40), dp(40)))

        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply { max = 100; visibility = View.GONE }
        findBar = buildFindBar()
        gecko = GeckoView(this)

        root.addView(toolbar, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(progress, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3)))
        root.addView(findBar, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(gecko, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        // Android 15+: o app desenha por baixo das barras do sistema; o conteúdo fica entre elas.
        root.setOnApplyWindowInsetsListener { v, insets ->
            val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.ime())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
        setContentView(root)
    }

    /** Mostra a aba ativa do workspace ativo e atualiza a barra. */
    private fun show() {
        val tab = model.activeTab()
        val ws = model.activeWorkspace()
        val session = sessionFor(tab)
        if (gecko.session !== session) {
            gecko.session?.setActive(false)
            gecko.releaseSession()
            gecko.setSession(session)
        }
        session.setActive(true)
        hibernateExtra(keep = tab.id)

        wsButton.text = if (ws.temporary) "🕶" else ws.name.trim().take(1).uppercase()
        wsButton.background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(Color.parseColor(ws.color)) }
        toolbar.setBackgroundColor(when {
            ws.temporary -> if (dark) Color.parseColor("#3a3944") else Color.parseColor("#e8e8ec")
            else -> if (dark) C_BG_DARK else Color.WHITE
        })
        val n = model.tabsOf(ws.id).size
        tabsButton.text = if (n > 99) ":D" else n.toString()
        if (!address.hasFocus()) address.setText(shown(tab.url))
        if (tab.url == BrowserModel.HOME) focusAddress()
        saveLater()
    }

    private fun shown(url: String) = if (url == BrowserModel.HOME) "" else url

    private fun focusAddress() {
        address.requestFocus()
        address.selectAll()
        main.post { getSystemService(InputMethodManager::class.java).showSoftInput(address, 0) }
    }

    private fun go(text: String) {
        val url = Address.normalize(text) ?: return
        val tab = model.activeTab()
        model.updateTab(tab.id, url = url)
        sessionFor(tab).loadUri(url)
        address.clearFocus()
        getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(address.windowToken, 0)
        gecko.requestFocus()
        saveLater()
    }

    private fun back() {
        val tab = model.activeTab()
        when {
            address.hasFocus() -> { address.clearFocus(); address.setText(shown(tab.url)) }
            tab.id in canGoBack -> sessionFor(tab).goBack()
            model.tabsOf(model.activeWorkspaceId).size > 1 || model.activeWorkspace().temporary -> closeTab(tab.id)
            else -> moveTaskToBack(true)
        }
    }

    // ------------------------------------------------------------ sessões (uma por aba)

    private fun sessionFor(tab: Tab): GeckoSession {
        sessions[tab.id]?.let { return it }
        val ws = model.workspace(tab.workspaceId)!!
        val settings = GeckoSessionSettings.Builder()
            .contextId(ws.contextId) // logins e cookies do workspace
            .usePrivateMode(ws.temporary) // Anônimo: nada vai para o disco
            .build()
        if (tab.id in desktopTabs) settings.apply {
            userAgentMode = GeckoSessionSettings.USER_AGENT_MODE_DESKTOP
            viewportMode = GeckoSessionSettings.VIEWPORT_MODE_DESKTOP
        }
        val s = GeckoSession(settings)
        attach(s, tab.id)
        s.open(runtime)
        sessions[tab.id] = s
        s.loadUri(tab.url)
        return s
    }

    private fun attach(s: GeckoSession, tabId: String) {
        s.promptDelegate = prompts
        s.permissionDelegate = permissions
        s.navigationDelegate = object : GeckoSession.NavigationDelegate {
            override fun onLocationChange(session: GeckoSession, url: String?, perms: MutableList<GeckoSession.PermissionDelegate.ContentPermission>, hasUserGesture: Boolean) {
                if (url == null) return
                model.updateTab(tabId, url = url)
                if (isActive(tabId) && !address.hasFocus()) address.setText(shown(url))
                saveLater()
            }
            override fun onLoadRequest(session: GeckoSession, request: GeckoSession.NavigationDelegate.LoadRequest): GeckoResult<AllowOrDeny>? {
                ErrorPages.parseAllow(request.uri)?.let { (token, url) ->
                    if (httpTokens.remove(token) == url) {
                        allowHttp(tabId, url)
                        main.post { session.loadUri(url) }
                    }
                    return GeckoResult.fromValue(AllowOrDeny.DENY)
                }
                if (request.uri.startsWith("apollo:")) return GeckoResult.fromValue(AllowOrDeny.DENY)
                app.prepareLoad(request.uri)
                return null
            }
            override fun onLoadError(session: GeckoSession, uri: String?, error: WebRequestError): GeckoResult<String>? {
                val url = uri ?: return null
                // No erro de "só HTTPS" o endereço já vem trocado para https://: libera o http://.
                val httpsOnly = error.code == WebRequestError.ERROR_HTTPS_ONLY
                val shown = if (httpsOnly) "http://" + url.removePrefix("https://").removePrefix("http://") else url
                val token = if (httpsOnly) java.util.UUID.randomUUID().toString().also { httpTokens[it] = shown } else null
                return GeckoResult.fromValue(ErrorPages.dataUri(ErrorPages.html(error.code, shown, token, dark)))
            }
            override fun onCanGoBack(session: GeckoSession, can: Boolean) { if (can) canGoBack += tabId else canGoBack -= tabId }
            override fun onCanGoForward(session: GeckoSession, can: Boolean) { if (can) canGoForward += tabId else canGoForward -= tabId }
            // Link para nova aba (target=_blank, window.open): aba nova no mesmo workspace.
            override fun onNewSession(session: GeckoSession, uri: String): GeckoResult<GeckoSession>? {
                val from = model.tab(tabId) ?: return null
                val ws = model.workspace(from.workspaceId) ?: return null
                model.activateTab(tabId)
                val tab = model.newTab(uri, ws.id)
                val ns = GeckoSession(GeckoSessionSettings.Builder().contextId(ws.contextId).usePrivateMode(ws.temporary).build())
                attach(ns, tab.id)
                sessions[tab.id] = ns
                main.post { show() }
                return GeckoResult.fromValue(ns)
            }
        }
        s.contentDelegate = object : GeckoSession.ContentDelegate {
            override fun onTitleChange(session: GeckoSession, title: String?) { model.updateTab(tabId, title = title ?: ""); saveLater() }
            override fun onCloseRequest(session: GeckoSession) = closeTab(tabId)
            override fun onFullScreen(session: GeckoSession, fullScreen: Boolean) = fullScreen(fullScreen)
            override fun onContextMenu(session: GeckoSession, screenX: Int, screenY: Int, element: GeckoSession.ContentDelegate.ContextElement) =
                showContextMenu(tabId, element)
            override fun onExternalResponse(session: GeckoSession, response: WebResponse) = download(tabId, response)
        }
        s.progressDelegate = object : GeckoSession.ProgressDelegate {
            override fun onProgressChange(session: GeckoSession, p: Int) {
                if (!isActive(tabId)) return
                progress.progress = p
                progress.visibility = if (p in 1..99) View.VISIBLE else View.GONE
            }
            override fun onPageStop(session: GeckoSession, success: Boolean) { if (isActive(tabId)) progress.visibility = View.GONE }
        }
    }

    private fun isActive(tabId: String) = model.activeTab().id == tabId

    /** Libera HTTP para o site: no Anônimo só até fechar o app; nos outros, fica nas configurações. */
    private fun allowHttp(tabId: String, url: String) {
        val host = Settings.host(url) ?: return
        val temporary = model.tab(tabId)?.let { model.workspace(it.workspaceId)?.temporary } ?: true
        if (temporary) app.tempHttpExceptions += host
        else app.updateSettings(app.settings.copy(httpExceptions = app.settings.httpExceptions + host))
    }

    private fun systemDark() =
        (resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES

    /** Aplica claro/escuro na barra, nos campos e nas barras do sistema. */
    private fun paint() {
        dark = when (app.settings.theme) {
            Settings.THEME_DARK -> true
            Settings.THEME_LIGHT -> false
            else -> systemDark()
        }
        ui = android.view.ContextThemeWrapper(this, if (dark) R.style.ApolloDark else R.style.Apollo)
        val bg = if (dark) C_BG_DARK else Color.WHITE
        val ink = if (dark) Color.parseColor("#e8e8ec") else Color.parseColor("#333333")
        val field = if (dark) Color.parseColor("#2b2a33") else Color.parseColor("#f1f1f4")
        window.decorView.setBackgroundColor(bg)
        root.setBackgroundColor(bg)
        address.background = pill(this, field, dp(18))
        address.setTextColor(if (dark) Color.WHITE else Color.BLACK)
        address.setHintTextColor(if (dark) Color.parseColor("#8f8f9d") else Color.parseColor("#80808a"))
        tabsButton.setTextColor(ink)
        tabsButton.background = GradientDrawable().apply { setStroke(dp(2), ink); cornerRadius = dp(5).toFloat() }
        menuButton.setTextColor(ink)
        findBar.setBackgroundColor(field)
        findInput.setTextColor(if (dark) Color.WHITE else Color.BLACK)
        findCount.setTextColor(ink)
        for (i in 0 until findBar.childCount) (findBar.getChildAt(i) as? TextView)?.takeIf { it !is EditText }?.setTextColor(ink)
        if (Build.VERSION.SDK_INT >= 30) {
            val light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            window.insetsController?.setSystemBarsAppearance(if (dark) 0 else light, light)
        }
        gecko.coverUntilFirstPaint(bg)
    }

    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
        super.onConfigurationChanged(newConfig)
        paint(); show()
    }

    override fun onResume() {
        super.onResume()
        // Volta das configurações: o tema pode ter mudado.
        if (::root.isInitialized) { paint(); show() }
    }

    /** Mais de [MAX_OPEN] sessões abertas: fecha as menos usadas (reabrem pelo endereço). */
    private fun hibernateExtra(keep: String) {
        while (sessions.size > MAX_OPEN) {
            val oldest = sessions.keys.first { it != keep }
            sessions.remove(oldest)?.close()
            canGoBack -= oldest; canGoForward -= oldest
        }
    }

    private fun fullScreen(on: Boolean) {
        toolbar.visibility = if (on) View.GONE else View.VISIBLE
        window.insetsController?.let {
            if (on) {
                it.hide(WindowInsets.Type.systemBars())
                it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            } else it.show(WindowInsets.Type.systemBars())
        }
    }

    // ------------------------------------------------------------ ações

    private fun apply(fx: Effects) {
        for (id in fx.closedTabs) { sessions.remove(id)?.close(); canGoBack -= id; canGoForward -= id }
        for (ctx in fx.clearContexts) {
            runtime.storageController.clearDataForSessionContext(ctx)
            app.permissionMemory.forgetContext(ctx)
            app.savePermissions()
        }
    }

    private fun closeTab(id: String) {
        val wasIncognito = model.tab(id)?.workspaceId == model.incognitoId
        val fx = model.closeTab(id)
        if (gecko.session != null && fx.closedTabs.any { sessions[it] === gecko.session }) gecko.releaseSession()
        apply(fx)
        if (wasIncognito && model.incognitoId == null) Toast.makeText(this, "Abas anônimas fechadas: nada ficou salvo", Toast.LENGTH_SHORT).show()
        show()
    }

    private fun newTab(url: String? = null) { model.newTab(url, atEnd = true); show() }

    private fun newIncognito(url: String? = null) { model.openIncognito(url); show() }

    private fun openFromIntent(intent: Intent?): Boolean {
        if (intent?.action == Notifier.ACTION_CLICK) {
            app.notifier.clicked(intent.getIntExtra(Notifier.EXTRA_ID, 0))
            return false
        }
        val url = when (intent?.action) {
            Intent.ACTION_VIEW -> intent.dataString
            Intent.ACTION_WEB_SEARCH -> intent.getStringExtra("query")?.let { Address.normalize(it) }
            else -> null
        } ?: return false
        // Aba vazia (recém-aberta): o link entra nela em vez de deixar uma aba em branco para trás.
        val current = model.activeTab()
        if (current.url == BrowserModel.HOME && current.id !in canGoBack) {
            model.updateTab(current.id, url = url)
            sessions[current.id]?.loadUri(url)
        } else model.newTab(url, atEnd = true)
        show()
        return true
    }

    private fun showMenu(anchor: View) {
        val tab = model.activeTab()
        val pop = PopupMenu(ui, anchor)
        val m = pop.menu
        m.add(0, 1, 0, "Voltar").isEnabled = tab.id in canGoBack
        m.add(0, 2, 1, "Avançar").isEnabled = tab.id in canGoForward
        m.add(0, 3, 2, "Recarregar")
        m.add(0, 4, 3, "Nova aba")
        m.add(0, 5, 4, "Nova aba anônima")
        m.add(0, 6, 5, "Fechar esta aba")
        m.add(0, 7, 6, "Workspaces…")
        m.add(0, 8, 7, "Localizar na página")
        m.add(0, 9, 8, "Compartilhar")
        m.add(0, 10, 9, "Versão para computador").apply { isCheckable = true; isChecked = tab.id in desktopTabs }
        m.add(0, 11, 10, "Downloads")
        m.add(0, 12, 11, "Configurações")
        pop.setOnMenuItemClickListener {
            when (it.itemId) {
                1 -> sessionFor(tab).goBack()
                2 -> sessionFor(tab).goForward()
                3 -> sessionFor(tab).reload()
                4 -> newTab()
                5 -> newIncognito()
                6 -> closeTab(tab.id)
                7 -> showWorkspaces()
                8 -> showFind()
                9 -> share(tab.url, tab.title)
                10 -> toggleDesktop(tab)
                11 -> showDownloads()
                12 -> startActivity(Intent(this, SettingsActivity::class.java))
            }
            true
        }
        pop.show()
    }

    private fun showTabs() {
        val ws = model.activeWorkspace()
        val tabs = model.tabsOf(ws.id)
        val labels = tabs.map { t ->
            val title = t.title.ifBlank { if (t.url == BrowserModel.HOME) "Nova aba" else t.url }
            (if (t.id == model.activeTab().id) "● " else "") + TextUtils.ellipsize(title, android.text.TextPaint(), 2000f, TextUtils.TruncateAt.END)
        }
        val list = ListView(ui).apply { adapter = ArrayAdapter(ui, android.R.layout.simple_list_item_1, labels) }
        val dialog = AlertDialog.Builder(ui)
            .setTitle("Abas — ${ws.name}")
            .setMessage("Toque para abrir; toque e segure para fechar.")
            .setView(list)
            .setPositiveButton("Nova aba") { _, _ -> if (ws.temporary) newIncognito() else newTab() }
            .setNegativeButton("Fechar", null)
            .create()
        list.setOnItemClickListener { _, _, i, _ -> dialog.dismiss(); model.activateTab(tabs[i].id); show() }
        list.setOnItemLongClickListener { _, _, i, _ -> dialog.dismiss(); closeTab(tabs[i].id); true }
        dialog.show()
    }

    private fun showWorkspaces() {
        val all = model.workspaces()
        val labels = all.map { w -> (if (w.id == model.activeWorkspaceId) "● " else "") + w.name + (if (w.temporary) " (nada fica salvo)" else "") }
        val list = ListView(ui).apply { adapter = ArrayAdapter(ui, android.R.layout.simple_list_item_1, labels) }
        val dialog = AlertDialog.Builder(ui)
            .setTitle("Workspaces")
            .setMessage("Cada workspace tem seus logins e abas. Toque e segure para renomear ou excluir.")
            .setView(list)
            .setPositiveButton("Novo workspace") { _, _ -> askName("Novo workspace", "") { model.createWorkspace(it); show() } }
            .setNeutralButton("Aba anônima") { _, _ -> newIncognito() }
            .setNegativeButton("Fechar", null)
            .create()
        list.setOnItemClickListener { _, _, i, _ -> dialog.dismiss(); model.switchWorkspace(all[i].id); show() }
        list.setOnItemLongClickListener { _, _, i, _ -> dialog.dismiss(); editWorkspace(all[i]); true }
        dialog.show()
    }

    private fun editWorkspace(ws: Workspace) {
        val options = buildList {
            if (!ws.temporary) add("Renomear")
            if (!ws.temporary) add("Apagar cookies e dados dos sites")
            if (model.workspaces().size > 1) add(if (ws.temporary) "Fechar as abas anônimas" else "Excluir (apaga abas e logins)")
        }
        if (options.isEmpty()) return
        AlertDialog.Builder(ui).setTitle(ws.name).setItems(options.toTypedArray()) { _, i ->
            when (options[i]) {
                "Renomear" -> askName("Renomear", ws.name) { model.renameWorkspace(ws.id, it); show() }
                "Apagar cookies e dados dos sites" -> confirmClear(ws)
                else -> confirmDelete(ws)
            }
        }.show()
    }

    private fun confirmDelete(ws: Workspace) {
        val run = {
            if (gecko.session != null && model.tabsOf(ws.id).any { sessions[it.id] === gecko.session }) gecko.releaseSession()
            apply(model.deleteWorkspace(ws.id))
            show()
        }
        if (ws.temporary) { run(); return }
        AlertDialog.Builder(ui)
            .setTitle("Excluir “${ws.name}”?")
            .setMessage("As abas e os logins deste workspace serão apagados deste celular.")
            .setPositiveButton("Excluir") { _, _ -> run() }
            .setNegativeButton("Cancelar", null)
            .show()
    }

    private fun confirmClear(ws: Workspace) {
        AlertDialog.Builder(ui)
            .setTitle("Apagar dados de “${ws.name}”?")
            .setMessage("Sai de todas as contas deste workspace e apaga cookies, armazenamento dos sites e permissões lembradas. As abas continuam.")
            .setPositiveButton("Apagar") { _, _ ->
                runtime.storageController.clearDataForSessionContext(ws.contextId)
                app.permissionMemory.forgetContext(ws.contextId)
                app.savePermissions()
                model.tabsOf(ws.id).forEach { t -> sessions[t.id]?.reload() }
                Toast.makeText(this, "Dados apagados", Toast.LENGTH_SHORT).show()
            }
            .setNegativeButton("Cancelar", null)
            .show()
    }

    private fun askName(title: String, initial: String, done: (String) -> Unit) {
        val input = EditText(this).apply { setText(initial); isSingleLine = true; setSelectAllOnFocus(true) }
        val box = LinearLayout(this).apply { setPadding(dp(20), dp(8), dp(20), 0); addView(input, LinearLayout.LayoutParams(-1, -2)) }
        AlertDialog.Builder(ui).setTitle(title).setView(box)
            .setPositiveButton("Salvar") { _, _ -> input.text.toString().takeIf { it.isNotBlank() }?.let(done) }
            .setNegativeButton("Cancelar", null)
            .show()
        input.requestFocus()
    }

    // ------------------------------------------------------------ toque longo, downloads, localizar

    private fun share(url: String, title: String) {
        if (url == BrowserModel.HOME) return
        startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"; putExtra(Intent.EXTRA_TEXT, url); if (title.isNotBlank()) putExtra(Intent.EXTRA_SUBJECT, title)
        }, "Compartilhar"))
    }

    private fun copy(text: String) {
        getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("Apollo", text))
        if (Build.VERSION.SDK_INT < 33) Toast.makeText(this, "Copiado", Toast.LENGTH_SHORT).show()
    }

    /** Toque longo em link, imagem ou vídeo. */
    private fun showContextMenu(tabId: String, e: GeckoSession.ContentDelegate.ContextElement) {
        val link = e.linkUri?.takeIf { it.startsWith("http") }
        val src = e.srcUri?.takeIf { it.startsWith("http") || it.startsWith("data:") }
        if (link == null && src == null) return
        val ws = model.tab(tabId)?.workspaceId ?: return
        val actions = mutableListOf<Pair<String, () -> Unit>>()
        if (link != null) {
            actions += "Abrir em nova aba" to { model.activateTab(tabId); model.newTab(link, ws); show() }
            actions += "Abrir em segundo plano" to {
                val active = model.activeTab().id
                model.newTab(link, ws); model.activateTab(active); show()
                Toast.makeText(this, "Aberto numa aba nova", Toast.LENGTH_SHORT).show()
            }
            if (model.workspace(ws)?.temporary != true) actions += "Abrir em aba anônima" to { newIncognito(link) }
            actions += "Copiar endereço do link" to { copy(link) }
            e.linkText?.trim()?.takeIf { it.isNotEmpty() }?.let { t -> actions += "Copiar texto do link" to { copy(t) } }
            actions += "Compartilhar link" to { share(link, e.linkText ?: "") }
        }
        if (src != null && e.type == GeckoSession.ContentDelegate.ContextElement.TYPE_IMAGE) {
            actions += "Abrir imagem em nova aba" to { model.activateTab(tabId); model.newTab(src, ws); show() }
            if (src.startsWith("http")) actions += "Baixar imagem" to { downloadUrl(tabId, src) }
            if (src.startsWith("http")) actions += "Copiar endereço da imagem" to { copy(src) }
        }
        val title = link ?: e.title ?: src
        AlertDialog.Builder(ui)
            .setTitle(TextUtils.ellipsize(title, android.text.TextPaint().apply { textSize = 40f }, 900f, TextUtils.TruncateAt.MIDDLE))
            .setItems(actions.map { it.first }.toTypedArray()) { _, i -> actions[i].second() }
            .show()
    }

    /** "Baixar imagem": baixa pelo motor do GeckoView e salva como os outros downloads. */
    private fun downloadUrl(tabId: String, url: String) {
        Toast.makeText(this, "Baixando…", Toast.LENGTH_SHORT).show()
        org.mozilla.geckoview.GeckoWebExecutor(runtime).fetch(org.mozilla.geckoview.WebRequest(url)).accept(
            { r -> if (r != null) runOnUiThread { download(tabId, r, quiet = true) } },
            { runOnUiThread { Toast.makeText(this, "Não foi possível baixar a imagem", Toast.LENGTH_LONG).show() } },
        )
    }

    private fun download(tabId: String, response: WebResponse, quiet: Boolean = false) {
        val private = model.tab(tabId)?.let { model.workspace(it.workspaceId)?.temporary } == true
        if (!quiet) Toast.makeText(this, "Baixando…", Toast.LENGTH_SHORT).show()
        app.downloads.save(response, private) { item ->
            if (item == null) { Toast.makeText(this, "Não foi possível baixar o arquivo", Toast.LENGTH_LONG).show(); return@save }
            app.notifier.downloadDone(item, app.downloads.openIntent(item))
            Toast.makeText(this, "Baixado: ${item.name}", Toast.LENGTH_SHORT).show()
        }
    }

    private fun showDownloads() {
        val items = app.downloads.list()
        if (items.isEmpty()) { Toast.makeText(this, "Nenhum download ainda", Toast.LENGTH_SHORT).show(); return }
        val fmt = java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.SHORT, java.text.DateFormat.SHORT)
        AlertDialog.Builder(ui)
            .setTitle("Downloads")
            .setItems(items.map { "${it.name}\n${fmt.format(java.util.Date(it.at))}" }.toTypedArray()) { _, i ->
                try { startActivity(app.downloads.openIntent(items[i])) } catch (e: Exception) {
                    Toast.makeText(this, "Nenhum app abre este arquivo (ou ele foi apagado)", Toast.LENGTH_LONG).show()
                }
            }
            .setNeutralButton("Limpar a lista") { _, _ -> app.downloads.clearList() }
            .setNegativeButton("Fechar", null)
            .show()
    }

    private fun toggleDesktop(tab: Tab) {
        val on = tab.id !in desktopTabs
        if (on) desktopTabs += tab.id else desktopTabs -= tab.id
        sessionFor(tab).settings.apply {
            userAgentMode = if (on) GeckoSessionSettings.USER_AGENT_MODE_DESKTOP else GeckoSessionSettings.USER_AGENT_MODE_MOBILE
            viewportMode = if (on) GeckoSessionSettings.VIEWPORT_MODE_DESKTOP else GeckoSessionSettings.VIEWPORT_MODE_MOBILE
        }
        sessionFor(tab).reload()
    }

    private fun buildFindBar(): LinearLayout {
        findInput = EditText(this).apply {
            isSingleLine = true; hint = "Localizar na página"; textSize = 15f
            imeOptions = EditorInfo.IME_ACTION_SEARCH
            addTextChangedListener(object : android.text.TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun afterTextChanged(s: android.text.Editable?) { find(s.toString(), 0) }
            })
            setOnEditorActionListener { _, _, _ -> find(text.toString(), 0); true }
        }
        findCount = TextView(this).apply { textSize = 13f; setPadding(dp(6), 0, dp(6), 0) }
        fun btn(label: String, desc: String, click: () -> Unit) = TextView(this).apply {
            text = label; textSize = 20f; gravity = Gravity.CENTER; contentDescription = desc; setOnClickListener { click() }
        }
        return LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(10), 0, dp(4), 0)
            setBackgroundColor(Color.parseColor("#f1f1f4"))
            visibility = View.GONE
            addView(findInput, LinearLayout.LayoutParams(0, -2, 1f))
            addView(findCount)
            addView(btn("↑", "Anterior") { find(findInput.text.toString(), GeckoSession.FINDER_FIND_BACKWARDS) }, LinearLayout.LayoutParams(dp(40), dp(44)))
            addView(btn("↓", "Próximo") { find(findInput.text.toString(), 0) }, LinearLayout.LayoutParams(dp(40), dp(44)))
            addView(btn("✕", "Fechar") { hideFind() }, LinearLayout.LayoutParams(dp(40), dp(44)))
        }
    }

    private fun showFind() {
        findBar.visibility = View.VISIBLE
        findInput.requestFocus()
        main.post { getSystemService(InputMethodManager::class.java).showSoftInput(findInput, 0) }
    }

    private fun hideFind() {
        findBar.visibility = View.GONE
        findInput.setText("")
        sessions[model.activeTab().id]?.finder?.clear()
        getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(findInput.windowToken, 0)
    }

    private fun find(text: String, flags: Int) {
        val finder = sessionFor(model.activeTab()).finder
        if (text.isEmpty()) { finder.clear(); findCount.text = ""; return }
        finder.find(text, flags).accept { r ->
            if (r == null) return@accept
            findCount.text = if (r.found) "${r.current}/${r.total}" else "0/0"
        }
    }

    // ------------------------------------------------------------ gravar

    private fun load(): JSONObject? = try { JSONObject(String(stateFile.readFully(), Charsets.UTF_8)) } catch (e: Exception) { null }

    private fun saveLater() { main.removeCallbacks(saveSoon); main.postDelayed(saveSoon, 800) }

    private fun save() {
        main.removeCallbacks(saveSoon)
        val out = stateFile.startWrite()
        try {
            out.write(model.toJson().toString().toByteArray(Charsets.UTF_8))
            stateFile.finishWrite(out)
        } catch (e: Exception) {
            stateFile.failWrite(out)
        }
    }

    companion object {
        /** Abas com a página carregada ao mesmo tempo (as outras reabrem pelo endereço). */
        const val MAX_OPEN = 6
        private val C_BG_DARK = Color.parseColor("#1c1b22")
    }
}
