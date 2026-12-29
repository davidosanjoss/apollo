package io.github.davidosanjoss.apollo

import android.app.Application
import android.util.Log
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.ContentBlocking
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.GeckoRuntimeSettings
import org.mozilla.geckoview.WebExtension
import org.mozilla.geckoview.WebExtensionController

/** Um GeckoRuntime por processo (o GeckoView não aceita dois), com o uBlock Origin. */
class ApolloApp : Application() {
    override fun onCreate() {
        super.onCreate()
        // Cópias de arquivos enviados a páginas (PagePrompts) não servem depois que o app fecha.
        Thread { java.io.File(cacheDir, "uploads").deleteRecursively() }.start()
    }

    val runtime: GeckoRuntime by lazy {
        // Idioma das páginas e da interface do motor ("Procurar…", datas) = o do aparelho.
        val locales = resources.configuration.locales.let { l -> Array(l.size()) { l[it].toLanguageTag() } }
        GeckoRuntime.create(this, GeckoRuntimeSettings.Builder().locales(locales).build()).also {
            applySettings(it.settings)
            installBlocker(it)
            installVaultExtension(it)
            it.webNotificationDelegate = notifier
        }
    }
    val notifier: Notifier by lazy { Notifier(this) }
    val downloads: Downloads by lazy { Downloads(this) }
    val updates: AppUpdate by lazy { AppUpdate(this) }
    private val prefs by lazy { getSharedPreferences("apollo", MODE_PRIVATE) }
    val permissionMemory: PermissionMemory by lazy { PermissionMemory(prefs.getString("permissions", null)) }
    fun savePermissions() { prefs.edit().putString("permissions", permissionMemory.toJson()).apply() }

    private fun readJson(name: String): org.json.JSONObject? = try {
        org.json.JSONObject(String(android.util.AtomicFile(java.io.File(filesDir, name)).readFully(), Charsets.UTF_8))
    } catch (e: Exception) { null }

    private fun writeJson(name: String, json: org.json.JSONObject) {
        val f = android.util.AtomicFile(java.io.File(filesDir, name))
        val out = f.startWrite()
        try { out.write(json.toString().toByteArray(Charsets.UTF_8)); f.finishWrite(out) } catch (e: Exception) { f.failWrite(out) }
    }

    val bookmarks: Bookmarks by lazy { Bookmarks.fromJson(readJson("bookmarks.json")) }
    fun saveBookmarks() = writeJson("bookmarks.json", bookmarks.toJson())

    val history: History by lazy { History.fromJson(readJson("history.json")).also { it.prune() } }
    private val main = android.os.Handler(android.os.Looper.getMainLooper())
    private val saveHistoryNow = Runnable { writeJson("history.json", history.toJson()) }
    /** O histórico muda a cada página: grava com atraso, de uma vez. */
    fun saveHistorySoon() { main.removeCallbacks(saveHistoryNow); main.postDelayed(saveHistoryNow, 3000) }
    fun saveHistory() { main.removeCallbacks(saveHistoryNow); saveHistoryNow.run() }

    val notes: SiteNotes by lazy { SiteNotes.fromJson(readJson("notes.json")) }
    fun saveNotes() = writeJson("notes.json", notes.toJson())

    val reading: ReadingList by lazy { ReadingList.fromJson(readJson("reading.json")) }
    fun saveReading() = writeJson("reading.json", reading.toJson())

    val sync: SyncService by lazy { SyncService(this).also { it.start() } }

    /** Bitwarden: o mesmo cliente do computador. Chave de API e cópia do cofre cifradas pelo Keystore. */
    val vault: VaultService by lazy {
        val p = getSharedPreferences("vault", MODE_PRIVATE)
        val keystore = KeystoreBox("apollo-vault")
        VaultService(
            storage = object : VaultService.Storage {
                override var account: String?
                    get() = p.getString("account", null)
                    set(v) { p.edit().putString("account", v).apply() }
                override fun getSecret(name: String): String? =
                    if (name == "sync") filesDir.resolve("vault-sync").takeIf { it.exists() }?.readText() else p.getString("secret-$name", null)
                override fun setSecret(name: String, value: String?) {
                    if (name == "sync") {
                        val f = filesDir.resolve("vault-sync")
                        if (value == null) f.delete() else android.util.AtomicFile(f).let { a -> val o = a.startWrite(); o.write(value.toByteArray()); a.finishWrite(o) }
                    } else p.edit().putString("secret-$name", value).apply()
                }
            },
            box = object : VaultService.Box {
                override fun encrypt(plain: ByteArray) = keystore.encrypt(plain)
                override fun decrypt(raw: String) = keystore.decrypt(raw)
            },
            apiFor = { server, deviceId -> VaultApi(server, SyncCloud.realHttp, deviceId, "Apollo (Android)") },
            newDeviceId = { java.util.UUID.randomUUID().toString() },
        )
    }

    /** Extensão embutida que preenche os logins (src/android/vault-content.ts); null até carregar. */
    var vaultExtension: WebExtension? = null
        private set
    private val vaultExtensionReady = mutableListOf<(WebExtension) -> Unit>()
    fun withVaultExtension(f: (WebExtension) -> Unit) { vaultExtension?.let(f) ?: vaultExtensionReady.add(f) }

    /** Workspace excluído: some com os favoritos, o histórico e as permissões dele. */
    fun forgetWorkspace(id: String) {
        bookmarks.removeWorkspace(id); saveBookmarks()
        history.clearWorkspace(id); saveHistory()
        notes.removeWorkspace(id); saveNotes()
        reading.removeWorkspace(id); saveReading()
    }

    private var loadedSettings: Settings? = null
    val settings: Settings
        get() = loadedSettings ?: Settings.fromJson(prefs.getString("settings", null)).also { loadedSettings = it }

    fun updateSettings(next: Settings) {
        loadedSettings = next
        prefs.edit().putString("settings", next.toJson()).apply()
        applySettings(runtime.settings)
    }

    /** Sites liberados em HTTP a partir do Anônimo: só até o app fechar. */
    val tempHttpExceptions = mutableSetOf<String>()

    /** Antes de cada navegação: HTTP só para sites liberados (ver [Settings.allowsHttp]). */
    fun prepareLoad(url: String?) {
        val allowed = settings.allowsHttp(url) || Settings.host(url)?.let { it in tempHttpExceptions } == true
        val mode = if (allowed) GeckoRuntimeSettings.ALLOW_ALL else GeckoRuntimeSettings.HTTPS_ONLY
        if (runtime.settings.allowInsecureConnections != mode) runtime.settings.setAllowInsecureConnections(mode)
    }

    private fun applySettings(r: GeckoRuntimeSettings) {
        val s = settings
        r.contentBlocking.apply {
            setEnhancedTrackingProtectionLevel(if (s.trackers) ContentBlocking.EtpLevel.STRICT else ContentBlocking.EtpLevel.NONE)
            setAntiTracking(if (s.trackers) ContentBlocking.AntiTracking.STRICT else ContentBlocking.AntiTracking.NONE)
            setStrictSocialTrackingProtection(s.trackers)
            setCookieBehavior(when {
                s.thirdPartyCookies -> ContentBlocking.CookieBehavior.ACCEPT_FIRST_PARTY_AND_ISOLATE_OTHERS
                s.trackers -> ContentBlocking.CookieBehavior.ACCEPT_NON_TRACKERS
                else -> ContentBlocking.CookieBehavior.ACCEPT_ALL
            })
            setCookieBehaviorPrivateMode(ContentBlocking.CookieBehavior.ACCEPT_FIRST_PARTY_AND_ISOLATE_OTHERS)
            setQueryParameterStrippingEnabled(s.urlCleaning)
            setQueryParameterStrippingPrivateBrowsingEnabled(s.urlCleaning)
        }
        r.setFingerprintingProtection(s.fingerprinting)
        r.setFingerprintingProtectionPrivateBrowsing(true)
        r.setGlobalPrivacyControl(s.gpc)
        r.setAllowInsecureConnections(if (s.httpsOnly) GeckoRuntimeSettings.HTTPS_ONLY else GeckoRuntimeSettings.ALLOW_ALL)
        when (s.dnsMode) {
            Settings.DNS_OFF -> r.setTrustedRecursiveResolverMode(GeckoRuntimeSettings.TRR_MODE_OFF)
            else -> {
                r.setTrustedRecursiveResolverUri(s.dohServer)
                r.setTrustedRecursiveResolverMode(
                    if (s.dnsMode == Settings.DNS_AUTOMATIC) GeckoRuntimeSettings.TRR_MODE_FIRST else GeckoRuntimeSettings.TRR_MODE_ONLY,
                )
            }
        }
        r.setPreferredColorScheme(when (s.theme) {
            Settings.THEME_DARK -> GeckoRuntimeSettings.COLOR_SCHEME_DARK
            Settings.THEME_LIGHT -> GeckoRuntimeSettings.COLOR_SCHEME_LIGHT
            else -> GeckoRuntimeSettings.COLOR_SCHEME_SYSTEM
        })
    }

    /**
     * Bloqueador: o uBlock Origin, instalado do site de extensões da Mozilla na primeira vez
     * (sem rede, tenta de novo na próxima abertura). Só ele é aceito sem perguntar; vale
     * também nas abas anônimas.
     */
    private fun installBlocker(runtime: GeckoRuntime) {
        val ctl = runtime.webExtensionController
        ctl.setPromptDelegate(object : WebExtensionController.PromptDelegate {
            override fun onInstallPromptRequest(
                extension: WebExtension, permissions: Array<String>, origins: Array<String>, dataCollection: Array<String>,
            ): GeckoResult<WebExtension.PermissionPromptResponse> {
                val ok = extension.id == UBLOCK_ID
                return GeckoResult.fromValue(WebExtension.PermissionPromptResponse(ok, ok, false))
            }
        })
        ctl.list().accept({ list ->
            if (list.orEmpty().none { it.id == UBLOCK_ID }) {
                ctl.install(UBLOCK_URL).accept({ Log.i(TAG, "uBlock Origin instalado") }, { Log.w(TAG, "uBlock Origin: $it") })
            }
        }, { Log.w(TAG, "extensões: $it") })
    }

    private fun installVaultExtension(runtime: GeckoRuntime) {
        val ctl = runtime.webExtensionController
        ctl.ensureBuiltIn("resource://android/assets/vault/", "vault@apollo.local").accept({ ext ->
            if (ext == null) return@accept
            ctl.setAllowedInPrivateBrowsing(ext, true).accept({ ok ->
                val e = ok ?: ext
                vaultExtension = e
                vaultExtensionReady.toList().forEach { it(e) }; vaultExtensionReady.clear()
            }, { Log.w(TAG, "senhas (anônimo): $it") })
        }, { Log.w(TAG, "extensão de senhas: $it") })
    }

    companion object {
        private const val TAG = "Apollo"
        const val UBLOCK_ID = "uBlock0@raymondhill.net"
        const val UBLOCK_URL = "https://addons.mozilla.org/firefox/downloads/latest/ublock-origin/latest.xpi"
    }
}
