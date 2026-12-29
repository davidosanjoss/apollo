package io.github.davidosanjoss.apollo

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.net.InetAddress
import java.net.ServerSocket
import java.net.SocketTimeoutException
import java.security.KeyStore
import java.util.Base64
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONObject

/**
 * Sincronização com os computadores: conectar (login no navegador do sistema, que volta para
 * 127.0.0.1 neste celular), guardar a conexão cifrada pelo Keystore do Android, e rodar o
 * ciclo do [SyncEngine] numa linha de execução própria.
 */
class SyncService(private val ctx: Context) {
    enum class Status { OFF, CONNECTING, SYNCING, OK, ERROR }

    private val prefs = ctx.getSharedPreferences("sync", Context.MODE_PRIVATE)
    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()
    private val http = SyncCloud.realHttp

    var status = Status.OFF; private set
    var error: String? = null; private set
    var lastSync: Long = 0; private set
    val provider: SyncCloud.Provider? get() = secrets?.creds?.provider

    private class Secrets(val creds: SyncCloud.Credentials, val passphrase: String)
    private var secrets: Secrets? = null

    /** A tela principal entrega o modelo quando está aberta (sem ela, não sincroniza). */
    @Volatile var local: SyncEngine.Local? = null
    private val listeners = mutableSetOf<() -> Unit>()
    fun listen(f: () -> Unit) { listeners += f }
    fun unlisten(f: () -> Unit) { listeners -= f }

    private val store = object : SyncEngine.Store {
        override var base: String?
            get() = ctx.filesDir.resolve("sync-base.json").takeIf { it.exists() }?.readText()
            set(v) { val f = ctx.filesDir.resolve("sync-base.json"); if (v == null) f.delete() else android.util.AtomicFile(f).let { a -> val o = a.startWrite(); o.write(v.toByteArray()); a.finishWrite(o) } }
        override var map: String?
            get() = prefs.getString("ws-map", null)
            set(v) { prefs.edit().putString("ws-map", v).apply() }
        override var last: Long
            get() = prefs.getLong("last", 0)
            set(v) { prefs.edit().putLong("last", v).apply(); lastSync = v }
    }

    private fun set(s: Status, err: String? = null) = main.post {
        status = s; error = err
        listeners.toList().forEach { it() }
    }

    fun start() {
        // Build de depuração: `files/sync-test-server` aponta para um servidor falso (testes no emulador).
        if (ctx.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0) {
            SyncCloud.testServer = ctx.filesDir.resolve("sync-test-server").takeIf { it.exists() }?.readText()?.trim()?.ifEmpty { null }
        }
        val raw = prefs.getString("secret", null) ?: return
        try {
            val j = JSONObject(String(Keys.decrypt(raw), Charsets.UTF_8))
            secrets = Secrets(SyncCloud.Credentials(SyncCloud.Provider.of(j.getString("provider"))!!, j.getString("clientId"),
                j.optString("clientSecret").ifEmpty { null }, j.getString("refreshToken")), j.getString("passphrase"))
            lastSync = store.last
            status = Status.OK
        } catch (e: Exception) {
            status = Status.ERROR; error = "Não foi possível ler a conexão salva. Conecte de novo."
        }
    }

    private fun saveSecrets() {
        val s = secrets ?: return
        val j = JSONObject().put("provider", s.creds.provider.id).put("clientId", s.creds.clientId)
            .put("clientSecret", s.creds.clientSecret ?: "").put("refreshToken", s.creds.refreshToken).put("passphrase", s.passphrase)
        prefs.edit().putString("secret", Keys.encrypt(j.toString().toByteArray(Charsets.UTF_8))).apply()
    }

    // ------------------------------------------------------------ conectar

    @Volatile private var login: ServerSocket? = null

    fun connect(provider: SyncCloud.Provider, clientId: String, clientSecret: String?, passphrase: String) {
        cancelConnect()
        set(Status.CONNECTING)
        val pkce = SyncCloud.pkce()
        val state = SyncCloud.state()
        val server = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).also { login = it }
        val redirect = SyncCloud.redirect(provider, server.localPort)
        val url = SyncCloud.authUrl(provider, clientId, redirect, state, pkce.challenge)
        Thread {
            try {
                server.soTimeout = 5 * 60_000
                val code = waitForCode(server, provider, state)
                val t = SyncCloud.exchangeCode(http, provider, clientId, clientSecret, code, pkce.verifier, redirect)
                val refresh = t.refresh ?: throw IllegalStateException("a nuvem não devolveu acesso permanente (refresh token)")
                secrets = Secrets(SyncCloud.Credentials(provider, clientId, clientSecret, refresh), passphrase)
                // Conta nova: começa do zero (base e vínculo de workspaces da conta anterior não valem).
                store.base = null; store.map = null
                saveSecrets()
                set(Status.OK)
                syncNow()
            } catch (e: Exception) {
                if (login === server || status == Status.CONNECTING) {
                    set(if (secrets != null) Status.OK else Status.OFF, if (e is SocketTimeoutException) "o login não foi concluído a tempo" else e.message)
                }
            } finally {
                runCatching { server.close() }
                if (login === server) login = null
            }
        }.start()
        // Navegador do sistema: o Google não aceita login dentro de um navegador embutido.
        ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    private fun waitForCode(server: ServerSocket, provider: SyncCloud.Provider, state: String): String {
        while (true) {
            server.accept().use { s ->
                val line = s.getInputStream().bufferedReader().readLine() ?: return@use
                val path = line.split(" ").getOrNull(1) ?: "/"
                val q = Uri.parse("http://127.0.0.1$path")
                if (q.path != "/callback") { s.getOutputStream().write("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray()); return@use }
                val code = q.getQueryParameter("code")
                val ok = q.getQueryParameter("state") == state && !code.isNullOrEmpty()
                val msg = if (ok) "Apollo conectado ao ${provider.label}. Pode voltar ao Apollo." else "Não deu certo. Volte ao Apollo e tente de novo."
                val body = "<!doctype html><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><title>Apollo</title><body style=\"font:18px system-ui;padding:32px\">$msg</body>".toByteArray()
                s.getOutputStream().write("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n".toByteArray() + body)
                if (ok) return code!!
                throw IllegalStateException(q.getQueryParameter("error_description") ?: q.getQueryParameter("error") ?: "login cancelado")
            }
        }
    }

    fun cancelConnect() {
        login?.let { runCatching { it.close() } }
        login = null
        if (status == Status.CONNECTING) set(if (secrets != null) Status.OK else Status.OFF)
    }

    /** Desconecta este celular (os dados na nuvem e aqui ficam). */
    fun disconnect() {
        cancelConnect()
        secrets = null
        val id = prefs.getString("device-id", null)
        prefs.edit().clear().putString("device-id", id).apply()
        store.base = null
        lastSync = 0
        set(Status.OFF)
    }

    // ------------------------------------------------------------ sincronizar

    @Volatile private var running = false
    @Volatile private var again = false

    /** Pedido no meio de um ciclo: roda mais uma vez depois. */
    fun syncNow() {
        if (secrets == null) return
        if (running) { again = true; return }
        running = true
        worker.execute {
            try {
                do { again = false; cycle() } while (again && secrets != null)
            } finally { running = false }
        }
    }

    /** Ao voltar para o app e de minuto em minuto: só se algo mudou aqui ou faz tempo. */
    fun maybeSync(everyMs: Long = 5 * 60_000) {
        val s = secrets ?: return
        if (running || status == Status.CONNECTING) return
        worker.execute {
            val l = local ?: return@execute
            val engine = SyncEngine(store, l)
            if (System.currentTimeMillis() - store.last > everyMs || runCatching { engine.changedHere() }.getOrDefault(true)) {
                if (secrets === s) syncNow()
            }
        }
    }

    /** Id fixo deste celular na lista de aparelhos; o nome é o do aparelho. */
    fun device(): SyncLocal.ThisDevice {
        val id = prefs.getString("device-id", null) ?: java.util.UUID.randomUUID().toString().also { prefs.edit().putString("device-id", it).apply() }
        val name = android.provider.Settings.Global.getString(ctx.contentResolver, android.provider.Settings.Global.DEVICE_NAME)
            ?.takeIf { it.isNotBlank() } ?: android.os.Build.MODEL
        return SyncLocal.ThisDevice(id, name)
    }

    /** Abas abertas nos outros aparelhos (da última sincronização). */
    fun otherDevices(): List<SyncLocal.Device> {
        if (secrets == null) return emptyList()
        val base = try { store.base?.let { SyncMerge.parse(JSONObject(it)) } } catch (e: Exception) { null }
        return SyncLocal.otherDevices(base, prefs.getString("device-id", null))
    }

    private fun cycle() {
        val s = secrets ?: return
        val l = local ?: return
        set(Status.SYNCING)
        try {
            val cloud = SyncCloud.Client(s.creds, http, { saveSecrets() })
            SyncEngine(store, l, device()).cycle(object : SyncEngine.CloudFile {
                override fun download() = cloud.download()
                override fun upload(data: ByteArray) = cloud.upload(data)
            }, s.passphrase)
            set(Status.OK)
        } catch (e: SyncCrypto.WrongPassphrase) {
            set(Status.ERROR, e.message)
        } catch (e: Exception) {
            set(Status.ERROR, "Falhou: ${e.message ?: e.javaClass.simpleName}")
        }
    }

    /** Roda no main e espera (o ciclo está numa linha de execução própria). */
    companion object {
        fun <T> onMainBlocking(block: () -> T): T {
            if (Looper.myLooper() == Looper.getMainLooper()) return block()
            var out: Result<T>? = null
            val done = CountDownLatch(1)
            Handler(Looper.getMainLooper()).post { out = runCatching(block); done.countDown() }
            done.await()
            return out!!.getOrThrow()
        }
    }

    /** Chave AES no Keystore do Android: a conexão (token e senha) nunca fica em texto puro. */
    private object Keys {
        private const val ALIAS = "apollo-sync"
        private fun key(): SecretKey {
            val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
            return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
                init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
            }.generateKey()
        }
        fun encrypt(plain: ByteArray): String {
            val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
            return Base64.getEncoder().encodeToString(c.iv + c.doFinal(plain))
        }
        fun decrypt(raw: String): ByteArray {
            val b = Base64.getDecoder().decode(raw)
            val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, b, 0, 12)) }
            return c.doFinal(b, 12, b.size - 12)
        }
    }
}
