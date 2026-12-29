package io.github.davidosanjoss.apollo

import android.app.Activity
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PersistableBundle
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import org.json.JSONObject
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.WebExtension
import java.util.concurrent.Executors

/**
 * Bitwarden nas abas, como no computador: a chave na barra de endereço abre a folha
 * (conectar, desbloquear, logins do site, gerar senha); a página avisa campos de senha,
 * logins enviados (oferece salvar/atualizar) e campos de código de verificação.
 * Os valores só vão para os quadros (frames) do mesmo site do login.
 */
class VaultUi(
    private val activity: Activity,
    private val app: ApolloApp,
    private val ui: () -> Ui,
    /** Onde os avisos aparecem (sobre a página, acima da barra de baixo). */
    private val overlay: () -> FrameLayout,
    private val bottomInset: () -> Int,
    private val activeTab: () -> String,
    private val urlOf: (tabId: String) -> String?,
    private val changed: () -> Unit,
) {
    private val vault get() = app.vault
    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()

    private class Frame(val port: WebExtension.Port, val url: String?, val top: Boolean)
    private val frames = mutableMapOf<String, MutableList<Frame>>()
    private val passwordField = mutableSetOf<String>()
    private val otpField = mutableSetOf<String>()
    /** Login em duas etapas: o usuário digitado na primeira tela (vale 10 min). */
    private val usernameStep = mutableMapOf<String, Pair<String, Long>>()
    /** Aviso de preencher já mostrado nesta página (não repete a cada mudança do formulário). */
    private val offered = mutableSetOf<String>()
    private var banner: View? = null
    private var sheet: Ui.Sheet? = null
    private var busy = false

    private val idleTick = object : Runnable {
        override fun run() {
            if (vault.checkIdle()) { sheet?.dismiss(); changed() }
            main.postDelayed(this, 30_000)
        }
    }

    fun resume() { if (vault.checkIdle()) changed(); main.removeCallbacks(idleTick); main.postDelayed(idleTick, 30_000) }
    fun pause() = main.removeCallbacks(idleTick)
    fun touch() = vault.touch()

    // ------------------------------------------------------------ estado da aba

    /** A chave fica destacada quando há algo a fazer aqui (logins do site ou campo de senha). */
    fun hasSomething(tabId: String): Boolean {
        val url = urlOf(tabId) ?: return false
        if (tabId in passwordField || passkeys.any { it.tabId == tabId }) return true
        val v = vault.vault ?: return false
        return VaultMatch.loginsFor(v.logins, url).isNotEmpty()
    }

    fun pageStarted(tabId: String) {
        passkeys.filter { it.tabId == tabId }.forEach { finish(it, WebAuthn.notAllowed()) }
        passwordField -= tabId; otpField -= tabId; offered -= tabId
        if (tabId == activeTab()) hideBanner()
    }

    fun tabClosed(tabId: String) {
        passkeys.filter { it.tabId == tabId }.forEach { finish(it, WebAuthn.notAllowed()) }
        frames.remove(tabId); passwordField -= tabId; otpField -= tabId; usernameStep -= tabId; offered -= tabId
    }

    fun attach(session: GeckoSession, tabId: String) {
        app.withVaultExtension { ext ->
            session.webExtensionController.setMessageDelegate(ext, object : WebExtension.MessageDelegate {
                override fun onConnect(port: WebExtension.Port) {
                    val f = Frame(port, port.sender.url, port.sender.isTopLevel)
                    frames.getOrPut(tabId) { mutableListOf() } += f
                    port.setDelegate(object : WebExtension.PortDelegate {
                        override fun onPortMessage(message: Any, port: WebExtension.Port) {
                            (message as? JSONObject)?.let { main.post { received(tabId, f, it) } }
                        }
                        override fun onDisconnect(port: WebExtension.Port) { main.post { frames[tabId]?.remove(f) } }
                    })
                }
            }, "apollo")
        }
    }

    private fun received(tabId: String, from: Frame, m: JSONObject) {
        val pageUrl = from.url ?: return
        when (m.optString("type")) {
            "fields" -> {
                if (m.optBoolean("password")) passwordField += tabId else if (from.top) passwordField -= tabId
                if (tabId == activeTab()) { changed(); if (m.optBoolean("password")) offerFill(tabId, pageUrl) }
            }
            "username" -> usernameStep[tabId] = m.optString("username") to System.currentTimeMillis()
            "login" -> {
                val step = usernameStep[tabId]?.takeIf { System.currentTimeMillis() - it.second < 10 * 60_000 }?.first
                val user = m.optString("username").takeIf { !m.isNull("username") && it.isNotEmpty() } ?: step
                offerSave(tabId, pageUrl, user, m.optString("password"))
            }
            "otp" -> { otpField += tabId; if (tabId == activeTab()) offerOtp(tabId, pageUrl) }
            "webauthn" -> passkeyRequest(tabId, from, m.optString("request"))
            "webauthnCancel" -> {
                val id = try { JSONObject(m.optString("request")).optLong("id", -1) } catch (e: Exception) { -1L }
                passkeys.filter { it.tabId == tabId && it.frame === from && it.req.id == id }
                    .forEach { finish(it, WebAuthn.error("AbortError", "A operação foi abortada.")) }
            }
        }
    }

    // ------------------------------------------------------------ passkeys

    /** Pedido de passkey de uma aba, à espera da escolha (ou, no "condicional", do menu da chave). */
    private class PasskeyPending(val tabId: String, val frame: Frame, val origin: String, val rpId: String, val req: WebAuthn.Request) {
        var done = false
        val conditional get() = (req as? WebAuthn.Get)?.conditional == true
    }
    private val passkeys = mutableListOf<PasskeyPending>()
    private var passkeySheet: Pair<PasskeyPending, Ui.Sheet>? = null

    private fun respond(frame: Frame, id: Long, r: JSONObject) {
        r.put("id", id)
        frame.port.postMessage(JSONObject().put("type", "webauthnResponse").put("detail", r.toString()))
    }

    private fun finish(p: PasskeyPending, r: JSONObject) {
        if (p.done) return
        p.done = true
        passkeys.remove(p)
        respond(p.frame, p.req.id, r)
        passkeySheet?.let { (q, sh) -> if (q === p) { passkeySheet = null; sh.dismiss() } }
        if (p.tabId == activeTab()) changed()
    }

    private fun passkeyRequest(tabId: String, frame: Frame, raw: String) {
        val req = WebAuthn.parseRequest(raw)
        if (req == null) {
            val id = try { JSONObject(raw).optLong("id", -1) } catch (e: Exception) { -1L }
            if (id >= 0) respond(frame, id, WebAuthn.notAllowed("Pedido de passkey inválido."))
            return
        }
        val origin = frame.url?.let { WebAuthn.originOf(it) }
        val rpId = origin?.let { WebAuthn.effectiveRpId(it, req.rpId) }
            ?: return respond(frame, req.id, WebAuthn.error("SecurityError", "Este site não pode usar passkeys deste domínio."))
        // Sem Bitwarden conectado, ou tipo de chave que ele não cria: o método do Android (Google).
        if (vault.status == VaultService.Status.DISCONNECTED || (req is WebAuthn.Create && !WebAuthn.acceptsEs256(req.algs))) {
            return respond(frame, req.id, JSONObject().put("fallback", true))
        }
        val p = PasskeyPending(tabId, frame, origin, rpId, req)
        if (p.conditional) {
            passkeys.filter { it.tabId == tabId && it.conditional }.forEach { finish(it, WebAuthn.error("AbortError", "Substituído por um pedido novo.")) }
            passkeys += p
            main.postDelayed({ finish(p, WebAuthn.notAllowed("O tempo para escolher acabou.")) }, 10 * 60_000)
            if (tabId == activeTab()) { changed(); offerConditional(p) }
            return
        }
        if (passkeys.any { it.tabId == tabId && !it.conditional }) return respond(frame, req.id, WebAuthn.notAllowed("Já há um pedido de passkey aberto nesta aba."))
        passkeys += p
        main.postDelayed({ finish(p, WebAuthn.notAllowed("O tempo para escolher acabou.")) }, 5 * 60_000)
        if (tabId == activeTab()) openPasskeySheet(p)
    }

    private fun candidates(p: PasskeyPending): List<WebAuthn.Candidate> {
        val v = vault.vault ?: return emptyList()
        val g = p.req as? WebAuthn.Get ?: return emptyList()
        return WebAuthn.candidatesFor(v.logins, p.rpId, g.allow)
    }

    private fun conditionalFor(tabId: String) = passkeys.firstOrNull { it.tabId == tabId && it.conditional }

    /** Login "condicional" (o site espera sem janela): oferece pela barra de aviso. */
    private fun offerConditional(p: PasskeyPending) {
        if (vault.status != VaultService.Status.UNLOCKED) return
        val c = candidates(p)
        val one = c.singleOrNull()
        if (one != null) showBanner("Entrar com passkey como ${one.passkey.userName ?: one.itemName}", "Entrar") { sign(p, one) }
        else if (c.isNotEmpty()) showBanner("${c.size} passkeys para ${p.rpId}", "Escolher") { openSheet(p.tabId) }
    }

    private fun sign(p: PasskeyPending, c: WebAuthn.Candidate) {
        if (p.done) return
        val secret = vault.vault?.passkeySecret(c.itemId, c.passkey.credentialId)
            ?: return finish(p, WebAuthn.notAllowed("Não foi possível ler a passkey no Bitwarden."))
        val (privateKey, userHandle) = secret
        try {
            // Como o Bitwarden: contador 0 fica 0 (passkey sincronizada); os outros sobem.
            val counter = if (c.passkey.counter > 0) c.passkey.counter + 1 else 0
            val a = WebAuthn.makeAssertion(privateKey, WebAuthn.credentialIdBytes(c.passkey.credentialId), userHandle, p.rpId, p.origin,
                p.req.challenge, counter, uv = true)
            finish(p, WebAuthn.assertionResponse(a))
            if (counter > 0) worker.execute { try { vault.updatePasskeyCounter(c.itemId, c.passkey.credentialId, counter) } catch (e: Exception) { } }
        } catch (e: Exception) {
            finish(p, WebAuthn.notAllowed("Não foi possível usar a passkey."))
        } finally { privateKey.fill(0) }
    }

    private fun openPasskeySheet(p: PasskeyPending) {
        sheet?.dismiss()
        passkeySheet?.second?.dismiss()
        val s = Ui.Sheet(activity, ui())
        passkeySheet = p to s
        s.dialog.setOnDismissListener {
            if (passkeySheet?.first === p) passkeySheet = null
            if (!p.done && !busy) {
                val v = vault.vault
                val c = p.req as? WebAuthn.Create
                finish(p, if (c != null && v != null && WebAuthn.alreadyRegistered(v.logins, p.rpId, c.exclude))
                    WebAuthn.error("InvalidStateError", "A passkey já está registrada.") else WebAuthn.notAllowed())
            }
        }
        fillPasskeySheet(p, s, null)
        s.show()
    }

    private fun fillPasskeySheet(p: PasskeyPending, s: Ui.Sheet, error: String?) {
        val u = s.ui; val pal = u.p; val b = s.body
        b.removeAllViews()
        val create = p.req as? WebAuthn.Create
        b.addView(LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
            setPadding(u.dp(6), u.dp(4), u.dp(6), u.dp(8))
            addView(u.icon(R.drawable.ic_key, pal.accent, 24).apply { (layoutParams as LinearLayout.LayoutParams).marginEnd = u.dp(12) })
            addView(LinearLayout(activity).apply {
                orientation = LinearLayout.VERTICAL
                addView(u.text(if (create != null) "Salvar passkey no Bitwarden" else "Entrar com passkey", 18f, pal.text, bold = true))
                addView(u.text(p.rpId + (create?.let { c -> (c.userName ?: c.userDisplayName)?.let { " · $it" } } ?: ""), 13f, pal.muted, lines = 1))
            }, LinearLayout.LayoutParams(0, -2, 1f))
        })
        if (error != null) b.addView(u.text(error, 13f, pal.danger).apply { setPadding(u.dp(6), 0, u.dp(6), u.dp(8)) })
        if (vault.status != VaultService.Status.UNLOCKED) {
            unlockForm(s) { fillPasskeySheet(p, s, null); changed() }
            return
        }
        val v = vault.vault!!
        if (create == null) {
            val c = candidates(p)
            if (c.isEmpty()) b.addView(u.text("Nenhuma passkey de ${p.rpId} no Bitwarden.", 14f, pal.muted).apply { setPadding(u.dp(10), u.dp(6), u.dp(10), u.dp(10)) })
            for (x in c) b.addView(u.row(R.drawable.ic_key, x.passkey.userName ?: x.passkey.userDisplayName ?: x.itemName, x.itemName) { sign(p, x) })
        } else if (WebAuthn.alreadyRegistered(v.logins, p.rpId, create.exclude)) {
            b.addView(u.text("Você já tem uma passkey de ${p.rpId} no Bitwarden.", 14f, pal.muted).apply { setPadding(u.dp(10), u.dp(6), u.dp(10), u.dp(10)) })
        } else {
            b.addView(u.caption("ONDE SALVAR"))
            val targets = VaultMatch.loginsFor(v.logins, p.origin)
            b.addView(u.row(R.drawable.ic_plus, "Login novo", p.rpId) { savePasskey(p, s, create, null) })
            for (l in targets) b.addView(u.row(R.drawable.ic_key, l.username?.let { "${l.name} — $it" } ?: l.name,
                if (l.passkeys.isNotEmpty()) "troca a passkey" else null) { savePasskey(p, s, create, l.id) })
        }
        b.addView(u.divider())
        b.addView(u.row(R.drawable.ic_lock, "Usar outro método (Android)", null) { finish(p, JSONObject().put("fallback", true)) })
    }

    private fun savePasskey(p: PasskeyPending, s: Ui.Sheet, req: WebAuthn.Create, itemId: String?) {
        if (busy || p.done) return
        val att = WebAuthn.makeAttestation(p.rpId, p.origin, req.challenge, uv = true)
        val pk = NewPasskey(WebAuthn.credentialIdStored(att.credentialId), att.privateKeyPkcs8, p.rpId, req.rpName, req.userId,
            req.userName, req.userDisplayName, req.residentKey)
        background("Salvando a passkey…", {
            try { if (itemId == null) vault.savePasskeyNew(p.rpId, p.origin, pk) else vault.savePasskeyTo(itemId, pk) }
            finally { att.privateKeyPkcs8.fill(0) }
        }, onError = { msg -> if (!p.done) fillPasskeySheet(p, s, "Não foi possível salvar a passkey: $msg") }) {
            finish(p, WebAuthn.attestationResponse(att, req.residentKey))
            toast("Passkey salva no Bitwarden")
        }
    }

    // ------------------------------------------------------------ preencher

    private fun loginsHere(tabId: String): List<VaultLogin> {
        val url = urlOf(tabId) ?: return emptyList()
        val v = vault.vault ?: return emptyList()
        return VaultMatch.loginsFor(v.logins, url)
    }

    /** Manda só para os quadros cujo endereço o login aceita (nunca para um iframe de outro site). */
    private fun sendTo(tabId: String, accepts: (String) -> Boolean, msg: JSONObject): Boolean {
        val targets = frames[tabId].orEmpty().filter { f -> f.url != null && accepts(f.url) }
        targets.forEach { it.port.postMessage(msg) }
        return targets.isNotEmpty()
    }

    private fun matchesLogin(l: VaultLogin) = { url: String -> l.uris.any { VaultMatch.uriMatches(it, url) } }
    private fun sameSite(tabId: String) = { url: String -> Sites.siteOf(url) != null && Sites.siteOf(url) == Sites.siteOf(urlOf(tabId)) }

    fun fill(tabId: String, l: VaultLogin) {
        val v = vault.vault ?: return
        val ok = sendTo(tabId, matchesLogin(l), JSONObject().put("type", "fill").put("username", l.username ?: JSONObject.NULL)
            .put("password", v.password(l.id) ?: JSONObject.NULL))
        if (!ok) toast("Nenhum campo de login nesta página")
        // Login com código: depois de preencher a senha, o próximo campo de código já sabe de onde vir.
        if (ok && l.hasTotp) lastTotpLogin[tabId] = l.id
    }
    private val lastTotpLogin = mutableMapOf<String, String>()

    private fun totpFor(tabId: String): VaultLogin? {
        val here = loginsHere(tabId).filter { it.hasTotp }
        return here.firstOrNull { it.id == lastTotpLogin[tabId] } ?: here.singleOrNull()
    }

    private fun code(l: VaultLogin): Pair<String, Int>? = try {
        vault.vault?.totpSecret(l.id)?.let { Totp.code(Totp.parse(it)) }
    } catch (e: Exception) { null }

    private fun fillOtp(tabId: String, l: VaultLogin) {
        val c = code(l) ?: return toast("Código de verificação inválido no cofre")
        if (!sendTo(tabId, matchesLogin(l), JSONObject().put("type", "fillOtp").put("code", c.first))) toast("Nenhum campo de código nesta página")
    }

    private fun fillNewPassword(tabId: String, password: String) {
        if (!sendTo(tabId, sameSite(tabId), JSONObject().put("type", "fillPassword").put("password", password))) toast("Nenhum campo de senha vazio nesta página")
    }

    // ------------------------------------------------------------ avisos sobre a página

    private fun offerFill(tabId: String, url: String) {
        if (tabId in offered) return
        when (vault.status) {
            VaultService.Status.DISCONNECTED -> return
            VaultService.Status.LOCKED -> { offered += tabId; showBanner("Bitwarden bloqueado", "Desbloquear") { openSheet(tabId) } }
            VaultService.Status.UNLOCKED -> {
                val here = loginsHere(tabId).takeIf { it.isNotEmpty() } ?: return
                offered += tabId
                val one = here.singleOrNull()
                if (one != null) showBanner("Entrar como ${one.username ?: one.name}", "Preencher") { fill(tabId, one) }
                else showBanner("${here.size} logins para ${Sites.siteOf(url) ?: url}", "Escolher") { openSheet(tabId) }
            }
        }
    }

    private fun offerOtp(tabId: String, url: String) {
        val l = totpFor(tabId) ?: return
        showBanner("Código de verificação de ${l.name}", "Preencher") { fillOtp(tabId, l) }
    }

    private fun offerSave(tabId: String, url: String, username: String?, password: String) {
        if (password.isEmpty() || vault.status == VaultService.Status.DISCONNECTED) return
        val site = VaultSave.itemName(url)
        val v = vault.vault
        val decision = if (v == null) VaultSave.Decision.Save else VaultSave.decide(v.logins, { v.password(it) }, url, username, password) ?: return
        val update = decision as? VaultSave.Decision.Update
        val text = if (update != null) "Atualizar a senha de $site no Bitwarden?" else "Salvar a senha de $site no Bitwarden?"
        showBanner(text, if (update != null) "Atualizar" else "Salvar", sticky = true) {
            unlocked(tabId) {
                // Desbloqueou agora: decide de novo, com o cofre de verdade.
                val now = vault.vault!!
                val d = if (v == null) VaultSave.decide(now.logins, { now.password(it) }, url, username, password) else decision
                when (d) {
                    null -> toast("Essa senha já está no cofre")
                    is VaultSave.Decision.Update -> background("Atualizando…", { vault.updatePassword(d.itemId, password) }) { toast("Senha atualizada no Bitwarden") }
                    VaultSave.Decision.Save -> background("Salvando…", { vault.saveLogin(NewLogin(site, username, password, url)) }) { toast("Salvo no Bitwarden") }
                }
            }
        }
    }

    private fun showBanner(text: String, action: String, sticky: Boolean = false, run: () -> Unit) {
        hideBanner()
        val u = ui(); val p = u.p
        val b = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
            background = u.round(p.pop, 14, p.line)
            elevation = u.dpf(6f)
            setPadding(u.dp(12), u.dp(6), u.dp(6), u.dp(6))
            addView(u.icon(R.drawable.ic_key, p.accent, 20).apply { (layoutParams as LinearLayout.LayoutParams).marginEnd = u.dp(10) })
            addView(u.text(text, 14f, p.text, lines = 2), LinearLayout.LayoutParams(0, -2, 1f))
            addView(u.button(action, filled = true) { hideBanner(); run() }.apply { minHeight = u.dp(38) }, LinearLayout.LayoutParams(-2, u.dp(38)))
            addView(u.iconButton(R.drawable.ic_close, "Fechar", padDp = 9) { hideBanner() }, LinearLayout.LayoutParams(u.dp(38), u.dp(38)))
        }
        overlay().addView(b, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM).apply { setMargins(u.dp(10), 0, u.dp(10), bottomInset() + u.dp(8)) })
        banner = b
        if (!sticky) main.postDelayed({ if (banner === b) hideBanner() }, 12_000)
        else main.postDelayed({ if (banner === b) hideBanner() }, 60_000)
    }

    fun hideBanner() { banner?.let { (it.parent as? FrameLayout)?.removeView(it) }; banner = null }

    // ------------------------------------------------------------ folha da chave

    fun openSheet(tabId: String = activeTab()) {
        sheet?.dismiss()
        val u = ui()
        val s = Ui.Sheet(activity, u)
        sheet = s
        s.dialog.setOnDismissListener { if (sheet === s) sheet = null }
        fillSheet(s, tabId)
        s.show()
    }

    private fun refreshSheet(tabId: String) { sheet?.let { it.body.removeAllViews(); fillSheet(it, tabId) } }

    private fun fillSheet(s: Ui.Sheet, tabId: String) {
        val u = s.ui; val p = u.p; val b = s.body
        b.addView(LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
            setPadding(u.dp(6), u.dp(4), u.dp(6), u.dp(8))
            addView(u.icon(R.drawable.ic_key, p.accent, 24).apply { (layoutParams as LinearLayout.LayoutParams).marginEnd = u.dp(12) })
            addView(LinearLayout(activity).apply {
                orientation = LinearLayout.VERTICAL
                addView(u.text("Senhas", 18f, p.text, bold = true))
                addView(u.text(when (vault.status) {
                    VaultService.Status.DISCONNECTED -> "Bitwarden não conectado"
                    VaultService.Status.LOCKED -> "Bitwarden bloqueado · ${vault.account?.email}"
                    VaultService.Status.UNLOCKED -> "Bitwarden · ${vault.account?.email}"
                }, 13f, p.muted, lines = 1))
            }, LinearLayout.LayoutParams(0, -2, 1f))
        })
        when (vault.status) {
            VaultService.Status.DISCONNECTED -> connectForm(s, tabId)
            VaultService.Status.LOCKED -> unlockForm(s) { refreshSheet(tabId); changed() }
            VaultService.Status.UNLOCKED -> unlockedSheet(s, tabId)
        }
    }

    private fun field(hint: String, secret: Boolean = false): EditText {
        val u = ui()
        return EditText(activity).apply {
            this.hint = hint; textSize = 15f; setSingleLine()
            setTextColor(u.p.text); setHintTextColor(u.p.muted)
            background = u.round(u.p.panel2, 12)
            setPadding(u.dp(14), 0, u.dp(14), 0)
            inputType = if (secret) InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD else InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            typeface = android.graphics.Typeface.DEFAULT // campo de senha viria em fonte monoespaçada
            importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO
            layoutParams = LinearLayout.LayoutParams(-1, u.dp(48)).apply { setMargins(0, u.dp(4), 0, u.dp(4)) }
        }
    }

    private fun errorText() = ui().text("", 13f, ui().p.danger).apply { visibility = View.GONE; setPadding(ui().dp(4), ui().dp(4), ui().dp(4), ui().dp(4)) }

    private fun connectForm(s: Ui.Sheet, tabId: String) {
        val u = s.ui; val p = u.p; val b = s.body
        b.addView(u.text("Conecte com a chave de API da sua conta e a senha mestra, como no Apollo do computador. " +
            "A chave fica no cofre web do Bitwarden: Configurações › Segurança › Chaves › Ver chave de API. " +
            "A senha mestra nunca sai do celular.", 13f, p.muted).apply { setPadding(u.dp(4), 0, u.dp(4), u.dp(8)) })
        var server = "us"
        val custom = field("https://cofre.exemplo.com").apply { visibility = View.GONE }
        val chips = LinearLayout(activity).apply { orientation = LinearLayout.HORIZONTAL }
        fun paintChips() {
            for (i in 0 until chips.childCount) {
                val c = chips.getChildAt(i) as TextView
                val on = c.tag == server
                c.background = u.round(if (on) p.tint(p.accent) else p.pop, 10, if (on) p.accent else p.line)
                c.setTextColor(if (on) p.accent else p.text)
            }
            custom.visibility = if (server == "custom") View.VISIBLE else View.GONE
        }
        for ((id, label) in listOf("us" to "bitwarden.com", "eu" to "bitwarden.eu", "custom" to "Próprio")) {
            chips.addView(u.text(label, 13f, p.text).apply {
                tag = id; gravity = Gravity.CENTER; setPadding(u.dp(12), 0, u.dp(12), 0)
                setOnClickListener { server = id; paintChips() }
            }, LinearLayout.LayoutParams(-2, u.dp(36)).apply { marginEnd = u.dp(6) })
        }
        b.addView(chips); b.addView(custom); paintChips()
        val clientId = field("client_id (user.…)")
        val secret = field("client_secret", secret = true)
        val password = field("Senha mestra", secret = true).apply { imeOptions = EditorInfo.IME_ACTION_DONE }
        b.addView(clientId); b.addView(secret); b.addView(password)
        val err = errorText(); b.addView(err)
        val go = u.button("Conectar", filled = true) {}
        go.setOnClickListener {
            val srv = if (server == "custom") custom.text.toString().trim() else server
            if (server == "custom" && !VaultApi.validServer(srv)) { err.text = "O servidor precisa usar https://"; err.visibility = View.VISIBLE; return@setOnClickListener }
            if (clientId.text.isBlank() || secret.text.isBlank() || password.text.isEmpty()) { err.text = "Preencha os três campos"; err.visibility = View.VISIBLE; return@setOnClickListener }
            val pw = password.text.toString()
            busyButton(go, "Conectando…")
            background(null, { vault.connect(srv, clientId.text.toString(), secret.text.toString(), pw) }, onError = { msg ->
                go.isEnabled = true; go.text = "Conectar"; err.text = msg; err.visibility = View.VISIBLE
            }) { password.setText(""); refreshSheet(tabId); changed() }
        }
        b.addView(go, LinearLayout.LayoutParams(-1, u.dp(48)).apply { topMargin = u.dp(8) })
    }

    private fun unlockForm(s: Ui.Sheet, done: () -> Unit) {
        val u = s.ui; val b = s.body
        val password = field("Senha mestra", secret = true).apply { imeOptions = EditorInfo.IME_ACTION_DONE }
        b.addView(password)
        val err = errorText(); b.addView(err)
        val go = u.button("Desbloquear", filled = true) {}
        val run = {
            if (password.text.isNotEmpty() && !busy) {
                val pw = password.text.toString()
                busyButton(go, "Desbloqueando…")
                background(null, { vault.unlock(pw) }, onError = { msg ->
                    go.isEnabled = true; go.text = "Desbloquear"; err.text = msg; err.visibility = View.VISIBLE
                }) {
                    password.setText("")
                    activity.getSystemService(android.view.inputmethod.InputMethodManager::class.java).hideSoftInputFromWindow(password.windowToken, 0)
                    s.dialog.window?.setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN)
                    done()
                    // Cópia local aberta; busca o que mudou no servidor sem segurar a tela.
                    worker.execute { try { vault.sync(); main.post { changed() } } catch (e: Exception) { } }
                }
            }
        }
        go.setOnClickListener { run() }
        password.setOnEditorActionListener { _, _, _ -> run(); true }
        b.addView(go, LinearLayout.LayoutParams(-1, u.dp(48)).apply { topMargin = u.dp(8) })
        password.requestFocus()
        s.dialog.window?.setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE)
    }

    /** Roda [then] com o cofre aberto (pede a senha mestra se estiver bloqueado). */
    private fun unlocked(tabId: String, then: () -> Unit) {
        if (vault.status == VaultService.Status.UNLOCKED) return then()
        sheet?.dismiss()
        val s = Ui.Sheet(activity, ui())
        s.body.addView(s.ui.text("Desbloquear o Bitwarden", 18f, s.ui.p.text, bold = true).apply { setPadding(s.ui.dp(6), s.ui.dp(4), 0, s.ui.dp(8)) })
        unlockForm(s) { s.dismiss(); changed(); then() }
        s.show()
    }

    private fun unlockedSheet(s: Ui.Sheet, tabId: String) {
        val u = s.ui; val p = u.p; val b = s.body
        val v = vault.vault ?: return
        val url = urlOf(tabId)
        val site = Sites.siteOf(url)
        val here = if (url != null) VaultMatch.loginsFor(v.logins, url) else emptyList()

        if (tabId in otpField) totpFor(tabId)?.let { l ->
            code(l)?.let { (c, left) ->
                b.addView(u.card().apply {
                    addView(u.row(R.drawable.ic_lock, "Código ${c.chunked(3).joinToString(" ")}", "${left}s") { fillOtp(tabId, l); s.dismiss() })
                }, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = u.dp(8) })
            }
        }

        conditionalFor(tabId)?.let { p ->
            val c = candidates(p)
            if (c.isNotEmpty()) {
                b.addView(u.caption("PASSKEYS PARA ${p.rpId.uppercase()}"))
                for (x in c) b.addView(u.row(R.drawable.ic_key, x.passkey.userName ?: x.passkey.userDisplayName ?: x.itemName, "Entrar") { sign(p, x); s.dismiss() })
            }
        }
        b.addView(u.caption(if (site != null) "LOGINS PARA ${site.uppercase()}" else "LOGINS"))
        val list = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        fun show(items: List<VaultLogin>, empty: String) {
            list.removeAllViews()
            if (items.isEmpty()) list.addView(u.text(empty, 14f, p.muted).apply { setPadding(u.dp(10), u.dp(6), u.dp(10), u.dp(10)) })
            for (l in items.take(40)) list.addView(loginRow(s, tabId, l, matches = l in here))
        }
        show(here, if (site != null) "Nenhum login salvo para este site." else "Abra um site para ver os logins dele.")
        b.addView(list)

        val search = field("Buscar no cofre").apply { inputType = InputType.TYPE_CLASS_TEXT }
        search.addTextChangedListener(object : android.text.TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
            override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
            override fun afterTextChanged(e: android.text.Editable?) {
                val q = e.toString().trim().lowercase()
                if (q.isEmpty()) show(here, "Nenhum login salvo para este site.")
                else show(v.logins.filter { l -> l.name.lowercase().contains(q) || (l.username ?: "").lowercase().contains(q) || l.uris.any { it.uri.lowercase().contains(q) } }
                    .sortedBy { it.name.lowercase() }, "Nada encontrado.")
            }
        })
        b.addView(search)

        b.addView(u.divider())
        b.addView(u.row(R.drawable.ic_sparkle, "Gerar senha forte", null) { generated(s, tabId) })
        b.addView(u.row(R.drawable.ic_reload, "Sincronizar", vault.account?.lastSync?.let { "há ${ago(it)}" }) {
            background("Sincronizando…", { vault.sync() }) { refreshSheet(tabId); changed(); toast("Cofre sincronizado") }
        })
        b.addView(u.row(R.drawable.ic_lock, "Bloquear", "sozinho após ${lockLabel(vault.account?.lockAfterMin ?: 15)}") {
            vault.lock(); s.dismiss(); changed(); toast("Bitwarden bloqueado")
        })
        if (v.skipped > 0) b.addView(u.text("${v.skipped} item(ns) não puderam ser abertos neste aparelho.", 12f, p.muted).apply { setPadding(u.dp(10), u.dp(4), u.dp(10), 0) })
    }

    private fun loginRow(s: Ui.Sheet, tabId: String, l: VaultLogin, matches: Boolean): View {
        val u = s.ui; val p = u.p
        val v = vault.vault!!
        val letter = (l.name.firstOrNull { it.isLetterOrDigit() } ?: '?').uppercaseChar().toString()
        return LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
            minimumHeight = u.dp(56); setPadding(u.dp(8), 0, u.dp(2), 0)
            background = u.ripple(null, 10); isClickable = true
            setOnClickListener { if (matches) { fill(tabId, l); s.dismiss() } else otherSite(l) }
            addView(u.mark(letter, siteColor(l.uris.firstOrNull()?.uri ?: l.name), 32, 9).apply { (layoutParams as LinearLayout.LayoutParams).marginEnd = u.dp(12) })
            addView(LinearLayout(activity).apply {
                orientation = LinearLayout.VERTICAL
                addView(u.text(l.name, 15f, p.text, lines = 1))
                addView(u.text(l.username ?: "sem usuário", 13f, p.muted, lines = 1))
            }, LinearLayout.LayoutParams(0, -2, 1f))
            if (l.username != null) addView(u.iconButton(R.drawable.ic_copy, "Copiar usuário", padDp = 9) { copy(l.username, sensitive = false) }, LinearLayout.LayoutParams(u.dp(40), u.dp(40)))
            addView(u.iconButton(R.drawable.ic_key, "Copiar senha", padDp = 9) { v.password(l.id)?.let { copy(it, sensitive = true) } }, LinearLayout.LayoutParams(u.dp(40), u.dp(40)))
            if (l.hasTotp) addView(u.iconButton(R.drawable.ic_lock, "Copiar código", padDp = 9) { code(l)?.let { copy(it.first, sensitive = true) } }, LinearLayout.LayoutParams(u.dp(40), u.dp(40)))
        }
    }

    /** Login de outro site (achado na busca): só copiar, nunca preencher aqui. */
    private fun otherSite(l: VaultLogin) {
        toast("Esse login é de ${l.uris.firstOrNull()?.uri?.let { Sites.siteOf(if (it.contains("://")) it else "https://$it") } ?: "outro site"}: use os botões para copiar")
    }

    private fun generated(s: Ui.Sheet, tabId: String) {
        val u = s.ui; val p = u.p
        s.body.removeAllViews()
        var pw = PasswordGenerator.generate()
        s.body.addView(u.text("Senha gerada", 18f, p.text, bold = true).apply { setPadding(u.dp(6), u.dp(4), 0, u.dp(8)) })
        val shown = u.text(pw, 17f, p.text).apply {
            typeface = android.graphics.Typeface.MONOSPACE; setTextIsSelectable(true)
            background = u.round(p.panel2, 12); setPadding(u.dp(14), u.dp(14), u.dp(14), u.dp(14))
        }
        s.body.addView(shown)
        s.body.addView(u.text("20 caracteres, com maiúsculas, minúsculas, números e símbolos (sem 0/O e 1/l/I). " +
            "Depois de criar a conta, o Apollo oferece salvar no Bitwarden.", 12f, p.muted).apply { setPadding(u.dp(4), u.dp(8), u.dp(4), u.dp(8)) })
        s.body.addView(LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            addView(u.button("Outra") { pw = PasswordGenerator.generate(); shown.text = pw }, LinearLayout.LayoutParams(0, u.dp(46), 1f).apply { marginEnd = u.dp(6) })
            addView(u.button("Copiar") { copy(pw, sensitive = true) }, LinearLayout.LayoutParams(0, u.dp(46), 1f).apply { marginEnd = u.dp(6) })
            addView(u.button("Preencher", filled = true) { fillNewPassword(tabId, pw); s.dismiss() }, LinearLayout.LayoutParams(0, u.dp(46), 1.3f))
        })
    }

    // ------------------------------------------------------------ utilidades

    private fun busyButton(b: TextView, label: String) { b.isEnabled = false; b.text = label }

    /** Rede e Argon2 fora da tela; erros viram mensagem. */
    private fun background(progress: String?, work: () -> Unit, onError: ((String) -> Unit)? = null, done: () -> Unit) {
        if (busy) return
        busy = true
        progress?.let { toast(it) }
        worker.execute {
            val err = try { work(); null } catch (e: Exception) { android.util.Log.w("Apollo", "Bitwarden: ${e.javaClass.simpleName}", e.cause ?: e); message(e) }
            main.post {
                busy = false
                if (err == null) done() else onError?.invoke(err) ?: toast(err)
            }
        }
    }

    private fun message(e: Exception) = when (e) {
        is VaultCrypto.Error -> if (e.message == "senha mestra incorreta") "Senha mestra incorreta" else "Não deu para abrir o cofre: ${e.message}"
        is BitwardenError -> when (e.code) {
            "network" -> "Sem conexão com o servidor do Bitwarden"
            "invalid-credentials" -> "Chave de API inválida (confira client_id e client_secret)"
            else -> e.message ?: "Erro do Bitwarden"
        }
        else -> "Erro: ${e.message ?: e.javaClass.simpleName}"
    }

    /** Senha copiada é marcada como sensível (não aparece na prévia) e some da área de cópia em 90 s. */
    private fun copy(text: String, sensitive: Boolean) {
        val cm = activity.getSystemService(ClipboardManager::class.java)
        val clip = ClipData.newPlainText("Apollo", text)
        if (sensitive) clip.description.extras = PersistableBundle().apply {
            putBoolean(if (Build.VERSION.SDK_INT >= 33) ClipDescription.EXTRA_IS_SENSITIVE else "android.content.extra.IS_SENSITIVE", true)
        }
        cm.setPrimaryClip(clip)
        if (Build.VERSION.SDK_INT < 33) toast("Copiado")
        if (sensitive) main.postDelayed({
            try {
                if (cm.primaryClip?.getItemAt(0)?.text?.toString() == text) {
                    if (Build.VERSION.SDK_INT >= 28) cm.clearPrimaryClip() else cm.setPrimaryClip(ClipData.newPlainText("", ""))
                }
            } catch (e: Exception) { }
        }, 90_000)
    }

    private fun toast(s: String) = Toast.makeText(activity, s, Toast.LENGTH_SHORT).show()

    private fun ago(t: Long): String {
        val m = (System.currentTimeMillis() - t) / 60_000
        return when { m < 1 -> "menos de 1 min"; m < 60 -> "$m min"; m < 48 * 60 -> "${m / 60} h"; else -> "${m / 1440} dias" }
    }

    private fun siteColor(s: String): Int {
        val colors = intArrayOf(0xFF2563EB.toInt(), 0xFF7C3AED.toInt(), 0xFFDB2777.toInt(), 0xFFEA580C.toInt(), 0xFF059669.toInt(), 0xFF0891B2.toInt(), 0xFF4F46E5.toInt())
        return colors[Math.floorMod(s.hashCode(), colors.size)]
    }

    companion object {
        fun lockLabel(min: Int) = if (min < 60) "$min min" else "${min / 60} h"
    }
}
