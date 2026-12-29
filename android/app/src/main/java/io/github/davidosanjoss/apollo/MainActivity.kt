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
import android.widget.FrameLayout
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
import org.mozilla.geckoview.TranslationsController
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
    /** Último estado de tradução de cada aba (idioma detectado, se está traduzida). */
    private val translations = mutableMapOf<String, TranslationsController.SessionTranslation.TranslationState>()
    /** Site da última dica de nota mostrada em cada aba (avisa uma vez ao entrar no site). */
    private val noteHinted = mutableMapOf<String, String>()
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

    // Sugestões da barra de endereço
    private lateinit var suggestList: ListView
    private var suggestions: List<Suggest.Item> = emptyList()
    private val suggestAdapter = SuggestAdapter()
    private var settingText = false
    private var lastTyped = ""
    private var inlineDone: Suggest.Inline? = null
    private var searchFor = ""
    private var searchResults: Pair<String, List<String>>? = null
    private val searchSoon = Runnable { fetchSearches(searchFor) }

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
        app.sync.local = syncLocal
    }

    override fun onDestroy() {
        if (app.sync.local === syncLocal) app.sync.local = null
        super.onDestroy()
    }

    // ------------------------------------------------------------ sincronização

    /** O que a sincronização mexe aqui: o modelo e os favoritos, sempre na linha da tela. */
    private val syncLocal = object : SyncEngine.Local {
        override fun <T> onMain(block: () -> T): T = SyncService.onMainBlocking(block)
        override val model get() = this@MainActivity.model
        override val bookmarks get() = app.bookmarks
        override fun deleteWorkspace(localId: String) {
            if (gecko.session != null && model.tabsOf(localId).any { sessions[it.id] === gecko.session }) gecko.releaseSession()
            apply(model.deleteWorkspace(localId))
            app.forgetWorkspace(localId)
        }
        override fun changed() { save(); app.saveBookmarks(); if (!isFinishing) show() }
    }

    /** Enquanto o app está na frente: de minuto em minuto, sincroniza se algo mudou (ou a cada 5 min). */
    private val syncTick = object : Runnable {
        override fun run() { app.sync.maybeSync(); main.postDelayed(this, 60_000) }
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
        app.saveHistory()
        main.removeCallbacks(syncTick)
        app.sync.maybeSync(Long.MAX_VALUE) // só o que mudou aqui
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
            addTextChangedListener(object : android.text.TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun afterTextChanged(s: android.text.Editable?) { if (!settingText && hasFocus()) typed(s.toString()) }
            })
            setOnFocusChangeListener { _, focused -> if (!focused) hideSuggestions() }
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
        suggestList = ListView(this).apply {
            visibility = View.GONE
            adapter = suggestAdapter
            divider = null
            setOnItemClickListener { _, _, i, _ -> pick(suggestions[i]) }
        }
        val content = android.widget.FrameLayout(this).apply {
            addView(gecko, android.widget.FrameLayout.LayoutParams(-1, -1))
            addView(suggestList, android.widget.FrameLayout.LayoutParams(-1, -2, Gravity.TOP))
        }
        root.addView(content, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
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
        // Enter com o endereço completado na barra: vai para o completado.
        val url = inlineDone?.takeIf { it.text == text }?.url ?: Address.normalize(text) ?: return
        openUrl(url)
    }

    private fun openUrl(url: String) {
        hideSuggestions()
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
                if (keepsHistory(tabId)) { app.history.record(model.tab(tabId)!!.workspaceId, url, ""); app.saveHistorySoon() }
                noteHint(tabId, url)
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
            override fun onTitleChange(session: GeckoSession, title: String?) {
                model.updateTab(tabId, title = title ?: "")
                val tab = model.tab(tabId)
                if (tab != null && keepsHistory(tabId) && !title.isNullOrBlank()) { app.history.setTitle(tab.workspaceId, tab.url, title); app.saveHistorySoon() }
                saveLater()
            }
            override fun onCloseRequest(session: GeckoSession) = closeTab(tabId)
            override fun onFullScreen(session: GeckoSession, fullScreen: Boolean) = fullScreen(fullScreen)
            override fun onContextMenu(session: GeckoSession, screenX: Int, screenY: Int, element: GeckoSession.ContentDelegate.ContextElement) =
                showContextMenu(tabId, element)
            override fun onExternalResponse(session: GeckoSession, response: WebResponse) = download(tabId, response)
        }
        s.translationsSessionDelegate = object : TranslationsController.SessionTranslation.Delegate {
            override fun onTranslationStateChange(session: GeckoSession, state: TranslationsController.SessionTranslation.TranslationState?) {
                if (state == null) return
                val before = translations[tabId]
                translations[tabId] = state
                if (state.error != null && state.error != before?.error && isActive(tabId)) {
                    Toast.makeText(this@MainActivity, "Não deu para traduzir: ${state.error}", Toast.LENGTH_LONG).show()
                }
            }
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
        main.removeCallbacks(syncTick)
        main.postDelayed(syncTick, 3_000)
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
        val starred = !model.activeWorkspace().temporary && tab.url.startsWith("http") && app.bookmarks.find(tab.workspaceId, tab.url) != null
        var order = 0
        fun item(id: Int, label: String) = m.add(0, id, order++, label)
        item(1, "Voltar").isEnabled = tab.id in canGoBack
        item(2, "Avançar").isEnabled = tab.id in canGoForward
        item(3, "Recarregar")
        item(4, "Nova aba")
        item(5, "Nova aba anônima")
        item(6, "Fechar esta aba")
        if (!model.activeWorkspace().temporary && tab.url.startsWith("http")) item(13, if (starred) "Editar favorito ★" else "Adicionar aos favoritos ☆")
        item(14, "Favoritos")
        item(15, "Histórico")
        if (app.sync.provider != null) item(20, "Abas de outros aparelhos")
        val web = tab.url.startsWith("http")
        val keeps = !model.activeWorkspace().temporary
        if (web && keeps) item(16, "Ler depois")
        if (keeps) app.reading.unread(tab.workspaceId).let { n -> item(17, if (n > 0) "Lista Ler depois ($n)" else "Lista Ler depois") }
        if (web && keeps) item(18, if (app.notes.get(tab.workspaceId, Sites.siteOf(tab.url)) != null) "Nota deste site 📝" else "Nota deste site")
        if (web) item(19, if (translations[tab.id]?.requestedTranslationPair != null) "Mostrar original" else "Traduzir página")
        item(7, "Workspaces…")
        item(8, "Localizar na página")
        item(9, "Compartilhar")
        item(10, "Versão para computador").apply { isCheckable = true; isChecked = tab.id in desktopTabs }
        item(11, "Downloads")
        item(12, "Configurações")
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
                13 -> starPage(tab)
                14 -> showBookmarks(null)
                15 -> showHistory("")
                16 -> readLater(tab)
                17 -> showReading()
                18 -> editNote(tab.workspaceId, Sites.siteOf(tab.url) ?: return@setOnMenuItemClickListener true)
                19 -> translate(tab)
                20 -> showDevices()
            }
            true
        }
        pop.show()
    }

    private fun showTabs() {
        val ws = model.activeWorkspace()
        // Linhas: cabeçalho do grupo (null = aba) e as abas; grupo recolhido mostra só o cabeçalho.
        val rows = mutableListOf<Pair<TabGroup?, Tab?>>()
        var last: String? = null
        for ((g, t) in model.listed(ws.id)) {
            if (g != null && g.id != last) rows += g to null
            last = g?.id
            if (g == null || !g.collapsed) rows += g to t
        }
        val activeId = model.activeTab().id
        val labels: List<CharSequence> = rows.map { (g, t) ->
            if (t == null) {
                val n = model.tabsOf(ws.id).count { it.groupId == g!!.id }
                android.text.SpannableString("${if (g!!.collapsed) "▸" else "▾"} ● ${g.name}  ($n)").apply {
                    setSpan(android.text.style.ForegroundColorSpan(Color.parseColor(g.color)), 2, 3, 0)
                    setSpan(android.text.style.StyleSpan(android.graphics.Typeface.BOLD), 4, 4 + g.name.length, 0)
                }
            } else {
                val title = t.title.ifBlank { if (t.url == BrowserModel.HOME) "Nova aba" else t.url }
                val text = (if (g != null) "   ▎ " else "") + (if (t.id == activeId) "● " else "") +
                    TextUtils.ellipsize(title, android.text.TextPaint(), 2000f, TextUtils.TruncateAt.END)
                android.text.SpannableString(text).apply {
                    if (g != null) setSpan(android.text.style.ForegroundColorSpan(Color.parseColor(g.color)), 3, 4, 0)
                }
            }
        }
        val list = ListView(ui).apply { adapter = ArrayAdapter(ui, android.R.layout.simple_list_item_1, labels) }
        val dialog = AlertDialog.Builder(ui)
            .setTitle("Abas — ${ws.name}")
            .setMessage("Toque para abrir; toque e segure para fechar ou agrupar. Toque no grupo para recolher.")
            .setView(list)
            .setPositiveButton("Nova aba") { _, _ -> if (ws.temporary) newIncognito() else newTab() }
            .setNegativeButton("Fechar", null)
            .create()
        list.setOnItemClickListener { _, _, i, _ ->
            val (g, t) = rows[i]
            dialog.dismiss()
            if (t == null) { model.toggleGroup(g!!.id); saveLater(); showTabs() } else { model.activateTab(t.id); show() }
        }
        list.setOnItemLongClickListener { _, _, i, _ ->
            val (g, t) = rows[i]
            dialog.dismiss()
            if (t == null) groupOptions(g!!) else tabOptions(t)
            true
        }
        dialog.show()
    }

    private fun tabOptions(t: Tab) {
        val opts = mutableListOf("Fechar aba", "Adicionar a um grupo…")
        if (t.groupId != null) opts += "Tirar do grupo"
        AlertDialog.Builder(ui)
            .setTitle(t.title.ifBlank { t.url })
            .setItems(opts.toTypedArray()) { _, which ->
                when (opts[which]) {
                    "Fechar aba" -> closeTab(t.id)
                    "Tirar do grupo" -> { model.setGroup(t.id, null); saveLater(); showTabs() }
                    else -> pickGroup(t)
                }
            }.show()
    }

    private fun pickGroup(t: Tab) {
        val groups = model.groupsOf(t.workspaceId).filter { it.id != t.groupId }
        val labels = groups.map { "● " + it.name } + "Novo grupo…"
        AlertDialog.Builder(ui)
            .setTitle("Adicionar ao grupo")
            .setItems(labels.toTypedArray()) { _, which ->
                if (which < groups.size) { model.setGroup(t.id, groups[which].id); saveLater(); showTabs() }
                else askName("Novo grupo", "") { name -> model.createGroup(name, listOf(t.id)); saveLater(); showTabs() }
            }.show()
    }

    private fun groupOptions(g: TabGroup) {
        AlertDialog.Builder(ui)
            .setTitle(g.name)
            .setItems(arrayOf("Renomear", "Mudar a cor", "Desfazer o grupo (abas ficam)", "Fechar as abas do grupo")) { _, which ->
                when (which) {
                    0 -> askName("Renomear grupo", g.name) { model.renameGroup(g.id, it); saveLater(); showTabs() }
                    1 -> {
                        val names = BrowserModel.GROUP_COLORS.map { c -> android.text.SpannableString("●  $c").apply { setSpan(android.text.style.ForegroundColorSpan(Color.parseColor(c)), 0, 1, 0) } }
                        AlertDialog.Builder(ui).setTitle("Cor do grupo").setItems(names.toTypedArray()) { _, i ->
                            model.recolorGroup(g.id, BrowserModel.GROUP_COLORS[i]); saveLater(); showTabs()
                        }.show()
                    }
                    2 -> { model.ungroup(g.id); saveLater(); showTabs() }
                    3 -> {
                        val ids = model.tabsOf(g.workspaceId).filter { it.groupId == g.id }.map { it.id }
                        if (gecko.session != null && ids.any { sessions[it] === gecko.session }) gecko.releaseSession()
                        apply(model.closeGroup(g.id)); show()
                    }
                }
            }.show()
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
            if (!ws.temporary) app.forgetWorkspace(ws.id)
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

    // ------------------------------------------------------------ histórico, favoritos e sugestões

    private fun keepsHistory(tabId: String): Boolean {
        val ws = model.tab(tabId)?.let { model.workspace(it.workspaceId) } ?: return false
        return !ws.temporary && app.settings.history
    }

    /** O que foi digitado na barra: sugestões, completar o endereço e pedir pesquisas ao Google. */
    private fun typed(text: String) {
        val deleting = text.length <= lastTyped.length
        lastTyped = text
        inlineDone = null
        val ws = model.activeWorkspace()
        val q = text.trim()
        if (q.isEmpty()) { hideSuggestions(); return }
        refreshSuggestions(q)
        // Completar na barra (como no computador), só ao digitar para a frente.
        val inline = if (deleting) null else Suggest.inline(text, suggestions.firstOrNull())
        if (inline != null) {
            settingText = true
            address.setText(inline.text)
            address.setSelection(text.length, inline.text.length)
            settingText = false
            inlineDone = inline
        }
        main.removeCallbacks(searchSoon)
        if (app.settings.searchSuggest && !ws.temporary && SearchSuggest.worth(q)) { searchFor = q; main.postDelayed(searchSoon, 150) }
    }

    private fun refreshSuggestions(q: String) {
        val ws = model.activeWorkspace()
        val active = model.activeTab().id
        val history = if (ws.temporary) emptyList() else app.history.search(ws.id, q).map { Suggest.Page(it.url, it.title) }
        val bookmarks = if (ws.temporary) emptyList() else app.bookmarks.links(ws.id).map { Suggest.Page(it.url, it.title) }
        val tabs = model.tabsOf(ws.id).filter { it.id != active }.map { Suggest.Page(it.url, it.title, it.id) }
        val searches = searchResults?.takeIf { it.first.equals(q, true) }?.second ?: emptyList()
        suggestions = Suggest.build(q, history, bookmarks, tabs, searches)
        suggestAdapter.notifyDataSetChanged()
        suggestList.visibility = if (suggestions.isEmpty()) View.GONE else View.VISIBLE
    }

    /** Só sai o texto digitado: sem cookies (anônimo), sem a página aberta. Falhou = sem sugestões. */
    private fun fetchSearches(q: String) {
        val req = org.mozilla.geckoview.WebRequest.Builder(SearchSuggest.API + Address.encodeUriComponent(q)).build()
        org.mozilla.geckoview.GeckoWebExecutor(runtime).fetch(req, org.mozilla.geckoview.GeckoWebExecutor.FETCH_FLAGS_ANONYMOUS).accept({ r ->
            val body = r?.body ?: return@accept
            Thread {
                val list = try { SearchSuggest.parse(body.use { String(it.readBytes(), Charsets.UTF_8) }, q) } catch (e: Exception) { emptyList() }
                runOnUiThread {
                    searchResults = q to list
                    val now = (inlineDone?.let { address.text.toString().substring(0, address.selectionStart.coerceAtLeast(0)) } ?: address.text.toString()).trim()
                    if (address.hasFocus() && now.equals(q, true)) refreshSuggestions(q)
                }
            }.start()
        }, { })
    }

    private fun hideSuggestions() {
        main.removeCallbacks(searchSoon)
        if (::suggestList.isInitialized) suggestList.visibility = View.GONE
        lastTyped = ""
    }

    private fun pick(s: Suggest.Item) {
        if (s.kind == Suggest.Kind.TAB && s.tabId != null && model.tab(s.tabId) != null) {
            hideSuggestions(); address.clearFocus()
            getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(address.windowToken, 0)
            model.activateTab(s.tabId); show()
        } else openUrl(s.url)
    }

    private inner class SuggestAdapter : android.widget.BaseAdapter() {
        override fun getCount() = suggestions.size
        override fun getItem(i: Int) = suggestions[i]
        override fun getItemId(i: Int) = i.toLong()
        override fun getView(i: Int, convert: View?, parent: ViewGroup): View {
            val s = suggestions[i]
            val ink = if (dark) Color.parseColor("#e8e8ec") else Color.parseColor("#1c1b22")
            val sub = if (dark) Color.parseColor("#a8a8b3") else Color.parseColor("#5b5b66")
            val row = LinearLayout(this@MainActivity).apply {
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(14), dp(9), dp(14), dp(9))
                setBackgroundColor(if (dark) C_BG_DARK else Color.WHITE)
            }
            row.addView(TextView(this@MainActivity).apply {
                text = when (s.kind) { Suggest.Kind.SEARCH -> "🔍"; Suggest.Kind.HISTORY -> "🕘"; Suggest.Kind.BOOKMARK -> "★"; Suggest.Kind.TAB -> "⧉" }
                textSize = 16f; setTextColor(sub); gravity = Gravity.CENTER
            }, LinearLayout.LayoutParams(dp(30), -2))
            row.addView(LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                addView(TextView(context).apply { text = s.title.ifBlank { Suggest.bareUrl(s.url) }; textSize = 15f; setTextColor(ink); isSingleLine = true; ellipsize = TextUtils.TruncateAt.END })
                if (s.kind != Suggest.Kind.SEARCH) addView(TextView(context).apply {
                    text = (if (s.kind == Suggest.Kind.TAB) "Ir para a aba · " else "") + Suggest.bareUrl(s.url)
                    textSize = 12f; setTextColor(sub); isSingleLine = true; ellipsize = TextUtils.TruncateAt.END
                })
            }, LinearLayout.LayoutParams(0, -2, 1f))
            return row
        }
    }

    /** ☆: adiciona e já abre a edição (nome, pasta); ★: edita. */
    private fun starPage(tab: Tab) {
        val existing = app.bookmarks.find(tab.workspaceId, tab.url)
        val b = existing ?: app.bookmarks.add(tab.workspaceId, tab.title, tab.url).also {
            app.saveBookmarks()
            Toast.makeText(this, "Adicionado aos favoritos", Toast.LENGTH_SHORT).show()
        }
        editBookmark(b) { }
    }

    private fun editBookmark(b: Bookmark, done: () -> Unit) {
        val title = EditText(ui).apply { setText(b.title); isSingleLine = true; hint = "Nome" }
        val url = EditText(ui).apply { setText(b.url); isSingleLine = true; hint = "Endereço"; inputType = EditorInfo.TYPE_TEXT_VARIATION_URI }
        val where = TextView(ui).apply {
            text = "Pasta: " + (app.bookmarks.path(b.parentId).joinToString(" › ") { it.title }.ifEmpty { "Favoritos" })
            setPadding(0, dp(12), 0, 0)
        }
        val box = LinearLayout(ui).apply {
            orientation = LinearLayout.VERTICAL; setPadding(dp(22), dp(8), dp(22), 0)
            addView(title); if (!b.folder) addView(url); addView(where)
        }
        AlertDialog.Builder(ui).setTitle(if (b.folder) "Editar pasta" else "Editar favorito").setView(box)
            .setPositiveButton("Salvar") { _, _ ->
                val u = if (b.folder) null else Address.normalize(url.text.toString())
                app.bookmarks.edit(b.id, title.text.toString(), u); app.saveBookmarks(); done()
            }
            .setNeutralButton("Mover…") { _, _ -> moveBookmark(b, done) }
            .setNegativeButton("Excluir") { _, _ -> app.bookmarks.remove(b.id); app.saveBookmarks(); done() }
            .show()
    }

    private fun moveBookmark(b: Bookmark, done: () -> Unit) {
        val targets = listOf<Bookmark?>(null) + app.bookmarks.folderTargets(b.id)
        val labels = targets.map { t -> if (t == null) "Favoritos (topo)" else app.bookmarks.path(t.id).joinToString(" › ") { it.title } }
        AlertDialog.Builder(ui).setTitle("Mover “${b.title}” para").setItems(labels.toTypedArray()) { _, i ->
            app.bookmarks.move(b.id, targets[i]?.id); app.saveBookmarks(); done()
        }.setNegativeButton("Cancelar", null).show()
    }

    /** Favoritos do workspace, pasta por pasta. Toque abre; toque e segure edita. */
    private fun showBookmarks(folderId: String?) {
        val ws = model.activeWorkspace()
        if (ws.temporary) { Toast.makeText(this, "O espaço Anônimo não tem favoritos", Toast.LENGTH_SHORT).show(); return }
        val folder = app.bookmarks.get(folderId)
        val items = app.bookmarks.children(ws.id, folder?.id)
        val rows = (if (folder != null) listOf("⬑  Voltar") else emptyList()) +
            items.map { (if (it.folder) "📁  " else "★  ") + it.title }
        val list = ListView(ui).apply { adapter = ArrayAdapter(ui, android.R.layout.simple_list_item_1, rows) }
        val offset = if (folder != null) 1 else 0
        val dialog = AlertDialog.Builder(ui)
            .setTitle(if (folder == null) "Favoritos — ${ws.name}" else app.bookmarks.path(folder.id).joinToString(" › ") { it.title })
            .setMessage(if (items.isEmpty()) "Nada aqui ainda. No menu, “Adicionar aos favoritos” guarda a página aberta." else "Toque para abrir; toque e segure para editar, mover ou excluir.")
            .setView(list)
            .setPositiveButton("Nova pasta") { _, _ ->
                askName("Nova pasta", "") { app.bookmarks.addFolder(ws.id, it, folder?.id); app.saveBookmarks(); showBookmarks(folder?.id) }
            }
            .setNegativeButton("Fechar", null)
            .create()
        list.setOnItemClickListener { _, _, i, _ ->
            dialog.dismiss()
            if (i < offset) { showBookmarks(folder?.parentId); return@setOnItemClickListener }
            val b = items[i - offset]
            if (b.folder) showBookmarks(b.id) else openUrl(b.url)
        }
        list.setOnItemLongClickListener { _, _, i, _ ->
            if (i < offset) return@setOnItemLongClickListener false
            val b = items[i - offset]
            dialog.dismiss()
            if (b.folder) editBookmark(b) { showBookmarks(folder?.id) }
            else AlertDialog.Builder(ui).setTitle(b.title).setItems(arrayOf("Abrir em nova aba", "Editar, mover ou excluir")) { _, k ->
                if (k == 0) newTab(b.url) else editBookmark(b) { showBookmarks(folder?.id) }
            }.show()
            true
        }
        dialog.show()
    }

    /** Histórico do workspace, mais recente primeiro, com busca. */
    // ------------------------------------------------------------ abas de outros aparelhos

    private fun showDevices() {
        val devices = app.sync.otherDevices()
        val now = System.currentTimeMillis()
        // Linhas: cabeçalho do aparelho (url null) e as abas dele.
        val rows = mutableListOf<Pair<CharSequence, String?>>()
        for (d in devices) {
            val mins = (now - d.updatedAt) / 60_000
            val ago = when { mins < 1 -> "agora"; mins < 60 -> "há $mins min"; mins < 24 * 60 -> "há ${mins / 60} h"; else -> "há ${mins / (24 * 60)} dias" }
            val head = "${if (d.kind == "android") "📱" else "💻"} ${d.name} · $ago"
            rows += android.text.SpannableString(head).apply { setSpan(android.text.style.StyleSpan(android.graphics.Typeface.BOLD), 0, head.length, 0) } to null
            if (d.tabs.isEmpty()) rows += "   Nenhuma aba aberta" to null
            for ((title, url) in d.tabs) rows += "   " + title.ifBlank { url } + "\n   " + (Sites.siteOf(url) ?: url) to url
        }
        val list = ListView(ui).apply { adapter = ArrayAdapter(ui, android.R.layout.simple_list_item_1, rows.map { it.first }) }
        val dialog = AlertDialog.Builder(ui)
            .setTitle("Abas de outros aparelhos")
            .setMessage(if (devices.isEmpty()) "Nenhum outro aparelho ainda. As abas aparecem depois que o computador (Apollo 1.4 ou mais novo) sincronizar." else "Toque para abrir numa aba nova. Atualiza a cada sincronização.")
            .setView(list)
            .setPositiveButton("Sincronizar agora") { _, _ -> app.sync.syncNow(); Toast.makeText(this, "Sincronizando…", Toast.LENGTH_SHORT).show() }
            .setNegativeButton("Fechar", null)
            .show()
        list.setOnItemClickListener { _, _, i, _ ->
            val url = rows[i].second ?: return@setOnItemClickListener
            dialog.dismiss()
            model.newTab(url, atEnd = true); show()
        }
    }

    // ------------------------------------------------------------ ler depois

    private fun readLater(tab: Tab) {
        app.reading.add(tab.workspaceId, tab.url, tab.title)
        app.saveReading()
        Toast.makeText(this, "Guardado em Ler depois", Toast.LENGTH_SHORT).show()
    }

    private fun showReading() {
        val ws = model.activeWorkspace()
        val items = app.reading.list(ws.id)
        val labels = items.map { (if (it.readAt != null) "✓ " else "• ") + it.title + "\n" + (Sites.siteOf(it.url) ?: it.url) }
        val list = ListView(ui).apply { adapter = ArrayAdapter(ui, android.R.layout.simple_list_item_1, labels) }
        val dialog = AlertDialog.Builder(ui)
            .setTitle("Ler depois — ${ws.name}")
            .setMessage(if (items.isEmpty()) "Nada guardado. No menu, “Ler depois” guarda a página para ler com calma." else "Toque para abrir (fica como lido); toque e segure para mais opções.")
            .setView(list)
            .setNegativeButton("Fechar", null)
            .apply { if (items.any { it.readAt != null }) setNeutralButton("Limpar lidos") { _, _ -> app.reading.clearRead(ws.id); app.saveReading() } }
            .show()
        list.setOnItemClickListener { _, _, i, _ ->
            dialog.dismiss()
            app.reading.mark(items[i].id, true); app.saveReading()
            openUrl(items[i].url)
        }
        list.setOnItemLongClickListener { _, _, i, _ ->
            val it = items[i]
            AlertDialog.Builder(ui).setTitle(it.title)
                .setItems(arrayOf("Abrir em nova aba", if (it.readAt != null) "Marcar como não lido" else "Marcar como lido", "Remover da lista")) { _, which ->
                    when (which) {
                        0 -> { app.reading.mark(it.id, true); model.newTab(it.url, atEnd = true); show() }
                        1 -> app.reading.mark(it.id, it.readAt == null)
                        2 -> app.reading.remove(it.id)
                    }
                    app.saveReading()
                    dialog.dismiss()
                    if (which != 0) showReading()
                }.show()
            true
        }
    }

    // ------------------------------------------------------------ notas por site

    /** Entrou num site com nota (neste workspace): avisa uma vez por aba. */
    private fun noteHint(tabId: String, url: String) {
        val tab = model.tab(tabId) ?: return
        val site = Sites.siteOf(url) ?: return
        if (noteHinted[tabId] == site) return
        noteHinted[tabId] = site
        if (isActive(tabId) && app.notes.get(tab.workspaceId, site) != null) {
            Toast.makeText(this, "📝 Você tem uma nota para $site (menu → Nota deste site)", Toast.LENGTH_LONG).show()
        }
    }

    private fun editNote(workspaceId: String, site: String) {
        val note = app.notes.get(workspaceId, site)
        val input = EditText(ui).apply {
            setText(note?.text ?: ""); hint = "Anotações sobre $site (vale para todas as páginas do site)"
            minLines = 5; maxLines = 12; gravity = Gravity.TOP
            filters = arrayOf(android.text.InputFilter.LengthFilter(SiteNotes.MAX))
            inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE or android.text.InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
        }
        val box = FrameLayout(ui).apply { setPadding(dp(20), dp(8), dp(20), 0); addView(input) }
        AlertDialog.Builder(ui)
            .setTitle("Nota — $site")
            .setView(box)
            .setPositiveButton("Salvar") { _, _ ->
                app.notes.set(workspaceId, site, input.text.toString()); app.saveNotes()
                Toast.makeText(this, if (input.text.isBlank()) "Nota apagada" else "Nota salva", Toast.LENGTH_SHORT).show()
            }
            .setNegativeButton("Cancelar", null)
            .setNeutralButton("Todas as notas") { _, _ -> showNotes(workspaceId) }
            .show()
    }

    private fun showNotes(workspaceId: String) {
        val notes = app.notes.list(workspaceId)
        val labels = notes.map { it.site + "\n" + it.text.lineSequence().first().take(80) }
        val list = ListView(ui).apply { adapter = ArrayAdapter(ui, android.R.layout.simple_list_item_1, labels) }
        val dialog = AlertDialog.Builder(ui)
            .setTitle("Notas — ${model.workspace(workspaceId)?.name ?: ""}")
            .setMessage(if (notes.isEmpty()) "Nenhuma nota ainda. Em qualquer site: menu → Nota deste site." else "Toque para ler ou editar.")
            .setView(list)
            .setNegativeButton("Fechar", null)
            .show()
        list.setOnItemClickListener { _, _, i, _ -> dialog.dismiss(); editNote(workspaceId, notes[i].site) }
    }

    // ------------------------------------------------------------ traduzir

    /** Tradução local do Firefox: o texto não sai do celular; o modelo do idioma é baixado na primeira vez. */
    private fun translate(tab: Tab) {
        val session = sessionFor(tab)
        val st = translations[tab.id]
        val t = session.sessionTranslation ?: run { Toast.makeText(this, "Tradução indisponível neste aparelho", Toast.LENGTH_LONG).show(); return }
        if (st?.requestedTranslationPair != null) { t.restoreOriginalPage(); return }
        val from = st?.detectedLanguages?.docLangTag
        if (from == null) { Toast.makeText(this, "Ainda não deu para detectar o idioma da página. Espere carregar e tente de novo.", Toast.LENGTH_LONG).show(); return }
        TranslationsController.RuntimeTranslation.listSupportedLanguages().accept({ sup ->
            val langs = sup?.toLanguages.orEmpty().filter { it.code != from }
            if (langs.isEmpty()) { Toast.makeText(this, "Sem idiomas para traduzir", Toast.LENGTH_LONG).show(); return@accept }
            val device = resources.configuration.locales[0].language
            val saved = getSharedPreferences("apollo", MODE_PRIVATE).getString("translate-to", null)
            val first = listOfNotNull(saved, st.detectedLanguages?.userLangTag, device, "pt").map { it.substringBefore('-') }
            val sorted = langs.sortedBy { l -> first.indexOf(l.code).let { if (it < 0) Int.MAX_VALUE else it } }
            val fromName = sup?.fromLanguages?.firstOrNull { it.code == from }?.localizedDisplayName ?: from
            AlertDialog.Builder(ui)
                .setTitle("Traduzir do $fromName para:")
                .setItems(sorted.map { it.localizedDisplayName ?: it.code }.toTypedArray()) { _, i ->
                    val to = sorted[i].code
                    getSharedPreferences("apollo", MODE_PRIVATE).edit().putString("translate-to", to).apply()
                    Toast.makeText(this, "Traduzindo… na primeira vez, o modelo do idioma é baixado (alguns MB).", Toast.LENGTH_LONG).show()
                    t.translate(from, to, TranslationsController.SessionTranslation.TranslationOptions.Builder().downloadModel(true).build())
                        .exceptionally<Void> { e -> Toast.makeText(this, "Não deu para traduzir: ${e.message}", Toast.LENGTH_LONG).show(); null }
                }
                .setNegativeButton("Cancelar", null)
                .show()
        }, { e -> Toast.makeText(this, "Tradução indisponível: ${e?.message}", Toast.LENGTH_LONG).show() })
    }

    private fun showHistory(query: String) {
        val ws = model.activeWorkspace()
        if (ws.temporary) { Toast.makeText(this, "O espaço Anônimo não guarda histórico", Toast.LENGTH_SHORT).show(); return }
        val visits = app.history.recent(ws.id, query, 300)
        val fmt = java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.SHORT, java.text.DateFormat.SHORT)
        val rows = visits.map { v -> "${v.title.ifBlank { Suggest.bareUrl(v.url) }}\n${Suggest.bareUrl(v.url)} · ${fmt.format(java.util.Date(v.lastVisit))}" }
        val search = EditText(ui).apply { hint = "Pesquisar no histórico"; isSingleLine = true; setText(query); imeOptions = EditorInfo.IME_ACTION_SEARCH }
        val list = ListView(ui).apply { adapter = ArrayAdapter(ui, android.R.layout.simple_list_item_1, rows) }
        val box = LinearLayout(ui).apply {
            orientation = LinearLayout.VERTICAL; setPadding(dp(16), 0, dp(16), 0)
            addView(search); addView(list, LinearLayout.LayoutParams(-1, dp(420)))
        }
        val dialog = AlertDialog.Builder(ui)
            .setTitle("Histórico — ${ws.name}")
            .setMessage(when {
                !app.settings.history -> "O histórico está desligado nas configurações."
                visits.isEmpty() -> "Nada encontrado."
                else -> "Toque para abrir; toque e segure para apagar."
            })
            .setView(box)
            .setPositiveButton("Fechar", null)
            .setNeutralButton("Apagar tudo") { _, _ ->
                AlertDialog.Builder(ui).setTitle("Apagar o histórico de “${ws.name}”?")
                    .setPositiveButton("Apagar") { _, _ -> app.history.clearWorkspace(ws.id); app.saveHistory() }
                    .setNegativeButton("Cancelar", null).show()
            }
            .create()
        search.setOnEditorActionListener { _, _, _ -> dialog.dismiss(); showHistory(search.text.toString()); true }
        list.setOnItemClickListener { _, _, i, _ -> dialog.dismiss(); openUrl(visits[i].url) }
        list.setOnItemLongClickListener { _, _, i, _ ->
            app.history.delete(ws.id, visits[i].url); app.saveHistorySoon()
            dialog.dismiss(); showHistory(search.text.toString()); true
        }
        dialog.show()
    }

    companion object {
        /** Abas com a página carregada ao mesmo tempo (as outras reabrem pelo endereço). */
        const val MAX_OPEN = 6
        private val C_BG_DARK = Color.parseColor("#1c1b22")
    }
}
