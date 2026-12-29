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
import android.window.OnBackInvokedDispatcher
import java.io.File
import org.json.JSONObject
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoSessionSettings
import org.mozilla.geckoview.GeckoView

/**
 * A tela do navegador: barra de cima (workspace, endereço, abas, menu) e a página.
 * As regras ficam no [BrowserModel]; aqui só o GeckoView e os toques.
 */
class MainActivity : Activity() {
    private val runtime get() = (application as ApolloApp).runtime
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

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        stateFile = AtomicFile(File(filesDir, "state.json"))
        model = BrowserModel.fromJson(load())
        buildUi()
        if (Build.VERSION.SDK_INT >= 33) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { back() }
        }
        if (!openFromIntent(intent)) show()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        openFromIntent(intent)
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
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(Color.WHITE) }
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
        val menuButton = TextView(this).apply {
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
        gecko = GeckoView(this)

        root.addView(toolbar, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(progress, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3)))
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
        toolbar.setBackgroundColor(if (ws.temporary) Color.parseColor("#e8e8ec") else Color.WHITE)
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
        val s = GeckoSession(settings)
        attach(s, tab.id)
        s.open(runtime)
        sessions[tab.id] = s
        s.loadUri(tab.url)
        return s
    }

    private fun attach(s: GeckoSession, tabId: String) {
        s.navigationDelegate = object : GeckoSession.NavigationDelegate {
            override fun onLocationChange(session: GeckoSession, url: String?, perms: MutableList<GeckoSession.PermissionDelegate.ContentPermission>, hasUserGesture: Boolean) {
                if (url == null) return
                model.updateTab(tabId, url = url)
                if (isActive(tabId) && !address.hasFocus()) address.setText(shown(url))
                saveLater()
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
        for (ctx in fx.clearContexts) runtime.storageController.clearDataForSessionContext(ctx)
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
        val pop = PopupMenu(this, anchor)
        val m = pop.menu
        m.add(0, 1, 0, "Voltar").isEnabled = tab.id in canGoBack
        m.add(0, 2, 1, "Avançar").isEnabled = tab.id in canGoForward
        m.add(0, 3, 2, "Recarregar")
        m.add(0, 4, 3, "Nova aba")
        m.add(0, 5, 4, "Nova aba anônima")
        m.add(0, 6, 5, "Fechar esta aba")
        m.add(0, 7, 6, "Workspaces…")
        pop.setOnMenuItemClickListener {
            when (it.itemId) {
                1 -> sessionFor(tab).goBack()
                2 -> sessionFor(tab).goForward()
                3 -> sessionFor(tab).reload()
                4 -> newTab()
                5 -> newIncognito()
                6 -> closeTab(tab.id)
                7 -> showWorkspaces()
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
        val list = ListView(this).apply { adapter = ArrayAdapter(this@MainActivity, android.R.layout.simple_list_item_1, labels) }
        val dialog = AlertDialog.Builder(this)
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
        val list = ListView(this).apply { adapter = ArrayAdapter(this@MainActivity, android.R.layout.simple_list_item_1, labels) }
        val dialog = AlertDialog.Builder(this)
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
            if (model.workspaces().size > 1) add(if (ws.temporary) "Fechar as abas anônimas" else "Excluir (apaga abas e logins)")
        }
        if (options.isEmpty()) return
        AlertDialog.Builder(this).setTitle(ws.name).setItems(options.toTypedArray()) { _, i ->
            when (options[i]) {
                "Renomear" -> askName("Renomear", ws.name) { model.renameWorkspace(ws.id, it); show() }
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
        AlertDialog.Builder(this)
            .setTitle("Excluir “${ws.name}”?")
            .setMessage("As abas e os logins deste workspace serão apagados deste celular.")
            .setPositiveButton("Excluir") { _, _ -> run() }
            .setNegativeButton("Cancelar", null)
            .show()
    }

    private fun askName(title: String, initial: String, done: (String) -> Unit) {
        val input = EditText(this).apply { setText(initial); isSingleLine = true; setSelectAllOnFocus(true) }
        val box = LinearLayout(this).apply { setPadding(dp(20), dp(8), dp(20), 0); addView(input, LinearLayout.LayoutParams(-1, -2)) }
        AlertDialog.Builder(this).setTitle(title).setView(box)
            .setPositiveButton("Salvar") { _, _ -> input.text.toString().takeIf { it.isNotBlank() }?.let(done) }
            .setNegativeButton("Cancelar", null)
            .show()
        input.requestFocus()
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
    }
}
