package io.github.davidosanjoss.apollo

import android.app.Activity
import android.app.AlertDialog
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import org.mozilla.geckoview.StorageController

/** Configurações: privacidade, DNS, aparência e dados. Tudo vale na hora. */
class SettingsActivity : Activity() {
    private val app get() = application as ApolloApp
    private lateinit var list: LinearLayout
    private var dark = false

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        dark = when (app.settings.theme) {
            Settings.THEME_DARK -> true
            Settings.THEME_LIGHT -> false
            else -> (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        }
        setTheme(if (dark) R.style.ApolloDark else R.style.Apollo)
        super.onCreate(savedInstanceState)
        title = "Configurações"
        list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20), dp(12), dp(20), dp(32)) }
        val scroll = ScrollView(this).apply { addView(list) }
        scroll.setOnApplyWindowInsetsListener { v, insets ->
            val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.ime())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
        setContentView(scroll) // antes do insetsController: sem a tela, ele não existe
        if (Build.VERSION.SDK_INT >= 30) {
            val light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            window.insetsController?.setSystemBarsAppearance(if (dark) 0 else light, light)
        }
        render()
    }

    private val ink get() = if (dark) Color.parseColor("#e8e8ec") else Color.parseColor("#1c1b22")
    private val sub get() = if (dark) Color.parseColor("#a8a8b3") else Color.parseColor("#5b5b66")

    private fun update(change: (Settings) -> Settings) {
        app.updateSettings(change(app.settings))
        render()
    }

    private fun render() {
        list.removeAllViews()
        val s = app.settings
        list.addView(TextView(this).apply { text = "Configurações"; textSize = 24f; setTextColor(ink); typeface = Typeface.DEFAULT_BOLD; setPadding(0, dp(8), 0, dp(4)) })

        section("Privacidade")
        toggle("Bloquear rastreadores", "Proteção estrita da Mozilla, além do uBlock Origin.", s.trackers) { v -> update { it.copy(trackers = v) } }
        toggle("Isolar cookies de terceiros", "Cada site só vê os próprios cookies.", s.thirdPartyCookies) { v -> update { it.copy(thirdPartyCookies = v) } }
        toggle("Limpar endereços", "Tira utm_, fbclid e outros parâmetros de rastreio dos links.", s.urlCleaning) { v -> update { it.copy(urlCleaning = v) } }
        toggle("Só conexões seguras (HTTPS)", "Sites sem HTTPS pedem confirmação antes de abrir.", s.httpsOnly) { v -> update { it.copy(httpsOnly = v) } }
        toggle("Dificultar impressão digital", "Esconde detalhes que identificam o celular.", s.fingerprinting) { v -> update { it.copy(fingerprinting = v) } }
        toggle("Pedir para não vender meus dados (GPC)", "Envia o sinal Global Privacy Control aos sites.", s.gpc) { v -> update { it.copy(gpc = v) } }

        section("Histórico e sugestões")
        toggle("Guardar histórico", "Por workspace; o espaço Anônimo nunca guarda.", s.history) { v -> update { it.copy(history = v) } }
        toggle("Sugestões de pesquisa do Google", "Ao digitar na barra, só o texto vai para o Google (sem cookies).", s.searchSuggest) { v -> update { it.copy(searchSuggest = v) } }
        action("Apagar todo o histórico", "De todos os workspaces.") {
            confirm("Apagar todo o histórico?") {
                app.history.clear(); app.saveHistory()
                Toast.makeText(this, "Histórico apagado", Toast.LENGTH_SHORT).show()
            }
        }

        if (s.httpExceptions.isNotEmpty()) {
            section("Sites liberados sem HTTPS")
            note("Toque para tirar da lista.")
            s.httpExceptions.sorted().forEach { host ->
                list.addView(TextView(this).apply {
                    text = "✕  $host"; textSize = 16f; setTextColor(ink); setPadding(0, dp(10), 0, dp(10))
                    setOnClickListener { update { it.copy(httpExceptions = it.httpExceptions - host) } }
                })
            }
        }

        section("DNS criptografado")
        val group = RadioGroup(this)
        listOf(
            Settings.DNS_SECURE to "Sempre criptografado (recomendado)",
            Settings.DNS_AUTOMATIC to "Criptografado quando der",
            Settings.DNS_OFF to "DNS da operadora ou do Wi-Fi",
        ).forEach { (mode, label) ->
            group.addView(RadioButton(this).apply {
                text = label; id = View.generateViewId(); isChecked = s.dnsMode == mode
                setOnClickListener { if (app.settings.dnsMode != mode) update { it.copy(dnsMode = mode) } }
            })
        }
        list.addView(group)
        if (s.dnsMode != Settings.DNS_OFF) {
            note("Servidor: " + (if (s.dohUrl != null) "o seu (abaixo)" else "Cloudflare (público)"))
            val input = EditText(this).apply {
                hint = "Endereço DoH próprio (https://…/dns-query)"; isSingleLine = true; textSize = 14f
                setText(s.dohUrl ?: "")
            }
            list.addView(input)
            val row = LinearLayout(this).apply { gravity = Gravity.END }
            if (s.dohUrl != null) row.addView(Button(this).apply {
                text = "Usar o público"; setOnClickListener { update { it.copy(dohUrl = null) } }
            })
            row.addView(Button(this).apply {
                text = "Salvar"
                setOnClickListener {
                    val v = input.text.toString().trim()
                    if (v.isEmpty()) update { it.copy(dohUrl = null) }
                    else if (!Settings.validDohUrl(v)) Toast.makeText(this@SettingsActivity, "O endereço precisa começar com https://", Toast.LENGTH_LONG).show()
                    else { update { it.copy(dohUrl = v) }; Toast.makeText(this@SettingsActivity, "DNS salvo", Toast.LENGTH_SHORT).show() }
                }
            })
            list.addView(row)
        }

        section("Aparência")
        val theme = RadioGroup(this)
        listOf(Settings.THEME_SYSTEM to "Igual ao sistema", Settings.THEME_LIGHT to "Claro", Settings.THEME_DARK to "Escuro").forEach { (t, label) ->
            theme.addView(RadioButton(this).apply {
                text = label; id = View.generateViewId(); isChecked = s.theme == t
                setOnClickListener { if (app.settings.theme != t) { app.updateSettings(app.settings.copy(theme = t)); recreate() } }
            })
        }
        list.addView(theme)
        note("O tema escuro também vale para os sites que têm versão escura.")

        syncSection()
        vaultSection()

        section("Dados")
        action("Apagar cache de todos os sites", "Imagens e arquivos guardados para abrir mais rápido. Logins continuam.") {
            app.runtime.storageController.clearData(StorageController.ClearFlags.ALL_CACHES)
            Toast.makeText(this, "Cache apagado", Toast.LENGTH_SHORT).show()
        }
        action("Esquecer permissões lembradas", "Localização, câmera, notificações etc. voltam a perguntar.") {
            confirm("Esquecer todas as permissões?") {
                app.permissionMemory.clear(); app.savePermissions()
                Toast.makeText(this, "Permissões esquecidas", Toast.LENGTH_SHORT).show()
            }
        }
        note("Para sair das contas de um workspace: Workspaces… → toque e segure → Apagar cookies e dados.")
        section("Sobre")
        note("Apollo ${app.updates.current} · GeckoView ${org.mozilla.geckoview.BuildConfig.MOZILLA_VERSION}")
        action("Verificar atualizações", if (app.updates.enabled) "Também verifica sozinho a cada 6 horas, ao abrir o app." else "Versão de teste: as atualizações vêm do computador.") {
            app.updates.check(this, manual = true)
        }
    }

    // ------------------------------------------------------------ Bitwarden

    private fun vaultSection() {
        val v = app.vault
        section("Senhas (Bitwarden)")
        val a = v.account
        if (a == null) {
            note("Não conectado. Para conectar, abra um site e toque na chave da barra de endereço: chave de API da conta + senha mestra, como no computador.")
            return
        }
        val server = when (a.server) { "us" -> "bitwarden.com"; "eu" -> "bitwarden.eu"; else -> a.server }
        note("${a.email} em $server · ${if (v.status == VaultService.Status.UNLOCKED) "desbloqueado" else "bloqueado"}.")
        val opts = VaultService.LOCK_OPTIONS_MIN
        action("Bloquear sozinho depois de ${VaultUi.lockLabel(a.lockAfterMin)} parado", "Toque para mudar. Bloqueado, o celular pede a senha mestra de novo.") {
            AlertDialog.Builder(this).setTitle("Bloquear depois de")
                .setSingleChoiceItems(opts.map { VaultUi.lockLabel(it) }.toTypedArray(), opts.indexOf(a.lockAfterMin)) { d, i ->
                    v.setLockAfter(opts[i]); d.dismiss(); render()
                }.show()
        }
        if (v.status == VaultService.Status.UNLOCKED) action("Bloquear agora", "Esquece a chave do cofre até a próxima senha mestra.") { v.lock(); render() }
        action("Desconectar este celular", "Apaga a chave de API e a cópia do cofre daqui. Nada muda na conta.") {
            confirm("Desconectar o Bitwarden deste celular?") { v.disconnect(); render() }
        }
        note("A senha mestra nunca é guardada. A chave de API e a cópia do cofre ficam cifradas pelo Keystore do Android.")
    }

    // ------------------------------------------------------------ sincronização

    private val onSync = { if (!isFinishing) render() }
    override fun onResume() { super.onResume(); app.sync.listen(onSync); render() }
    override fun onPause() { super.onPause(); app.sync.unlisten(onSync) }

    private var syncProvider = SyncCloud.Provider.GOOGLE

    private fun syncSection() {
        val y = app.sync
        section("Sincronização")
        val connected = y.provider != null && y.status != SyncService.Status.OFF
        val name = y.provider?.label ?: ""
        if (y.status == SyncService.Status.CONNECTING) {
            note("Esperando o login no navegador… Depois de entrar, volte ao Apollo.")
            action("Cancelar", "Desiste deste login.") { y.cancelConnect() }
            return
        }
        if (connected) {
            val whenText = if (y.lastSync == 0L) "ainda não"
                else java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.SHORT, java.text.DateFormat.SHORT).format(java.util.Date(y.lastSync))
            note(when (y.status) {
                SyncService.Status.SYNCING -> "Sincronizando com o $name…"
                else -> "${y.error?.let { "$it " } ?: ""}Conectado ao $name. Última sincronização: $whenText."
            })
            action("Sincronizar agora", "Workspaces e favoritos com os computadores e outros celulares.") { y.syncNow() }
            action("Desconectar este celular", "Para de sincronizar; os dados daqui e da nuvem ficam.") {
                confirm("Desconectar a sincronização?") { y.disconnect() }
            }
            note("Sincroniza workspaces (nome, cor e ordem) e favoritos. Abas, histórico, logins e senhas não saem do celular.")
            return
        }
        note(y.error?.let { "Não conectou: $it" } ?: "Desligada. Use a mesma nuvem, o mesmo ID de aplicativo e a mesma senha do computador.")
        val group = RadioGroup(this).apply { orientation = RadioGroup.HORIZONTAL }
        SyncCloud.Provider.entries.forEach { p ->
            group.addView(RadioButton(this).apply {
                text = p.label; id = View.generateViewId(); isChecked = syncProvider == p
                setOnClickListener { if (syncProvider != p) { syncProvider = p; render() } }
            })
        }
        list.addView(group)
        note(if (syncProvider == SyncCloud.Provider.GOOGLE)
            "O mesmo ID do cliente (tipo \"App para computador\") e a mesma chave secreta usados no computador. Passo a passo em docs/SYNC.md."
            else "O mesmo ID do aplicativo (cliente) usado no computador. Passo a passo em docs/SYNC.md.")
        fun field(hint: String, password: Boolean = false) = EditText(this).apply {
            this.hint = hint; isSingleLine = true; textSize = 14f
            if (password) { inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD; typeface = Typeface.DEFAULT }
        }.also { list.addView(it) }
        val clientId = field("ID do cliente")
        val secret = if (syncProvider == SyncCloud.Provider.GOOGLE) field("Chave secreta do cliente (Client secret)", true) else null
        val pass = field("Senha de sincronização", true)
        val pass2 = field("Repita a senha", true)
        note("A senha cifra tudo aqui, antes de ir para a nuvem. Use a mesma dos computadores; sem ela, ninguém abre os dados.")
        list.addView(LinearLayout(this).apply {
            gravity = Gravity.END
            addView(Button(this@SettingsActivity).apply {
                text = "Conectar"
                setOnClickListener {
                    val problem = when {
                        clientId.text.isBlank() -> "Informe o ID do cliente."
                        pass.text.length < 8 -> "A senha precisa de pelo menos 8 caracteres."
                        pass.text.toString() != pass2.text.toString() -> "As senhas não conferem."
                        secret != null && secret.text.isBlank() -> "O Google pede também a chave do aplicativo (Client secret)."
                        else -> null
                    }
                    if (problem != null) { Toast.makeText(this@SettingsActivity, problem, Toast.LENGTH_LONG).show(); return@setOnClickListener }
                    try {
                        y.connect(syncProvider, clientId.text.toString().trim(), secret?.text?.toString()?.trim(), pass.text.toString())
                    } catch (e: Exception) {
                        Toast.makeText(this@SettingsActivity, "Não deu para abrir o login: ${e.message}", Toast.LENGTH_LONG).show()
                    }
                }
            })
        })
    }

    private fun section(title: String) {
        list.addView(TextView(this).apply {
            text = title; textSize = 14f; typeface = Typeface.DEFAULT_BOLD
            setTextColor(if (dark) Color.parseColor("#9d85ff") else Color.parseColor("#7c5cff"))
            setPadding(0, dp(24), 0, dp(6))
        })
    }

    private fun note(text: String) {
        list.addView(TextView(this).apply { this.text = text; textSize = 13f; setTextColor(sub); setPadding(0, dp(4), 0, dp(4)) })
    }

    private fun toggle(title: String, desc: String, on: Boolean, changed: (Boolean) -> Unit) {
        val sw = Switch(this).apply { isChecked = on; isClickable = false; isFocusable = false }
        val texts = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(TextView(context).apply { text = title; textSize = 16f; setTextColor(ink) })
            addView(TextView(context).apply { text = desc; textSize = 13f; setTextColor(sub) })
        }
        list.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(10), 0, dp(10))
            addView(texts, LinearLayout.LayoutParams(0, -2, 1f))
            addView(sw)
            setOnClickListener { changed(!on) }
        })
    }

    private fun action(title: String, desc: String, run: () -> Unit) {
        list.addView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(10), 0, dp(10))
            addView(TextView(context).apply { text = title; textSize = 16f; setTextColor(ink) })
            addView(TextView(context).apply { text = desc; textSize = 13f; setTextColor(sub) })
            setOnClickListener { run() }
        })
    }

    private fun confirm(title: String, run: () -> Unit) {
        AlertDialog.Builder(this).setTitle(title)
            .setPositiveButton("Sim") { _, _ -> run() }
            .setNegativeButton("Cancelar", null).show()
    }
}
