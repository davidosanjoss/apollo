package io.github.davidosanjoss.apollo

import org.json.JSONObject
import java.net.URLEncoder

/** Erro do Bitwarden com mensagem para mostrar (igual ao computador: src/main/vault/api.ts). */
class BitwardenError(val code: String, message: String) : Exception(message)

/** Cliente HTTP do Bitwarden (bitwarden.com, bitwarden.eu ou servidor próprio/Vaultwarden). */
class VaultApi(server: String, private val http: SyncCloud.Http, private val deviceId: String, private val deviceName: String) {
    private val api: String
    private val identity: String

    init {
        val (a, i) = urls(server)
        api = a; identity = i
    }

    class Token(val access: String, val key: String?, val kdf: VaultCrypto.Kdf?)

    companion object {
        /** Mesma versão do computador: o bitwarden.com recusa pedidos sem versão do cliente. */
        const val CLIENT_VERSION = "2026.10.1"
        private const val DEVICE_TYPE = 0 // Android

        fun urls(server: String): Pair<String, String> = when (server) {
            "us" -> "https://api.bitwarden.com" to "https://identity.bitwarden.com"
            "eu" -> "https://api.bitwarden.eu" to "https://identity.bitwarden.eu"
            else -> {
                val u = try { java.net.URI(server.trim()) } catch (e: Exception) { throw BitwardenError("server", "Endereço do servidor inválido") }
                val local = u.host in setOf("localhost", "127.0.0.1", "[::1]")
                if (u.host == null || (u.scheme != "https" && !(u.scheme == "http" && local))) throw BitwardenError("server", "O servidor precisa usar https://")
                val root = server.trim().trimEnd('/')
                "$root/api" to "$root/identity"
            }
        }

        fun validServer(s: String) = try { urls(s); true } catch (e: BitwardenError) { false }

        fun kdfFrom(o: JSONObject): VaultCrypto.Kdf? {
            val type = (o.field("Kdf") as? Number)?.toInt()
            val it = (o.field("KdfIterations") as? Number)?.toInt() ?: return null
            return when (type) {
                0 -> VaultCrypto.Kdf.Pbkdf2(it)
                1 -> VaultCrypto.Kdf.Argon2id(it, (o.field("KdfMemory") as? Number)?.toInt() ?: 64, (o.field("KdfParallelism") as? Number)?.toInt() ?: 4)
                else -> null
            }
        }

        /** Traduz erros do servidor para algo que dá para mostrar. */
        fun error(status: Int, body: JSONObject): BitwardenError {
            if (status == 401) return BitwardenError("unauthorized", "sessão expirada")
            val desc = listOf(body.field("error_description"), (body.field("ErrorModel") as? JSONObject).field("Message"), body.field("message"))
                .firstOrNull { it is String && it.isNotBlank() } as String? ?: ""
            if (body.field("TwoFactorProviders2") != null || body.field("TwoFactorProviders") != null)
                return BitwardenError("two-factor", "a conta exige login em duas etapas: use a chave de API")
            if (status == 400 && Regex("invalid_client|invalid_grant|username or password|invalid", RegexOption.IGNORE_CASE).containsMatchIn("${body.field("error") ?: ""} $desc"))
                return BitwardenError("invalid-credentials", "Chave de API inválida")
            return BitwardenError("server", "erro do servidor (HTTP $status${if (desc.isNotEmpty()) ": $desc" else ""})")
        }
    }

    private fun request(method: String, url: String, headers: Map<String, String>, body: ByteArray?): JSONObject {
        val all = headers + mapOf("bitwarden-client-name" to "mobile", "bitwarden-client-version" to CLIENT_VERSION, "device-type" to "$DEVICE_TYPE")
        val res = try { http.send(method, url, all, body) } catch (e: java.io.IOException) {
            throw BitwardenError("network", "sem conexão com o servidor").apply { initCause(e) }
        }
        val json = res.json()
        if (res.ok) return json
        throw error(res.status, json)
    }

    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

    /** Chave de API pessoal (como `bw login --apikey`): sem captcha nem verificação de aparelho. */
    fun loginApiKey(clientId: String, clientSecret: String): Token {
        val form = mapOf("grant_type" to "client_credentials", "scope" to "api", "client_id" to clientId, "client_secret" to clientSecret,
            "deviceType" to "$DEVICE_TYPE", "deviceIdentifier" to deviceId, "deviceName" to deviceName)
        val body = request("POST", "$identity/connect/token", mapOf("content-type" to "application/x-www-form-urlencoded", "accept" to "application/json"),
            form.entries.joinToString("&") { "${enc(it.key)}=${enc(it.value)}" }.toByteArray())
        val access = body.field("access_token") as? String ?: throw BitwardenError("unexpected", "resposta de login sem token")
        return Token(access, body.field("Key") as? String, kdfFrom(body))
    }

    fun sync(token: String) = request("GET", "$api/sync?excludeDomains=true", mapOf("authorization" to "Bearer $token"), null)

    fun createCipher(token: String, body: JSONObject) =
        request("POST", "$api/ciphers", mapOf("authorization" to "Bearer $token", "content-type" to "application/json"), body.toString().toByteArray())

    fun updateCipher(token: String, id: String, body: JSONObject) =
        request("PUT", "$api/ciphers/${enc(id)}", mapOf("authorization" to "Bearer $token", "content-type" to "application/json"), body.toString().toByteArray())
}

/**
 * Cofre do Bitwarden no celular, como no computador (src/main/vault/service.ts):
 * conectar com chave de API + senha mestra, desbloquear pela cópia local (sem internet),
 * sincronizar, salvar/atualizar logins, bloquear depois de um tempo parado.
 * A conta (sem segredos) fica em claro; a chave de API e a cópia do cofre ficam cifradas
 * pelo Keystore. A senha mestra nunca é guardada.
 */
class VaultService(
    private val storage: Storage,
    private val box: Box,
    private val apiFor: (server: String, deviceId: String) -> VaultApi,
    private val newDeviceId: () -> String,
    private val now: () -> Long = System::currentTimeMillis,
) {
    interface Storage {
        var account: String?
        fun getSecret(name: String): String?
        fun setSecret(name: String, value: String?)
    }

    interface Box {
        fun encrypt(plain: ByteArray): String
        fun decrypt(raw: String): ByteArray
    }

    enum class Status { DISCONNECTED, LOCKED, UNLOCKED }

    data class Account(val server: String, val clientId: String, val email: String, val kdf: VaultCrypto.Kdf, val deviceId: String,
                       val lockAfterMin: Int, val lastSync: Long?) {
        fun toJson(): String = JSONObject().put("server", server).put("clientId", clientId).put("email", email).put("deviceId", deviceId)
            .put("lockAfterMin", lockAfterMin).put("lastSync", lastSync ?: JSONObject.NULL).put("kdf", when (kdf) {
                is VaultCrypto.Kdf.Pbkdf2 -> JSONObject().put("type", 0).put("iterations", kdf.iterations)
                is VaultCrypto.Kdf.Argon2id -> JSONObject().put("type", 1).put("iterations", kdf.iterations).put("memory", kdf.memoryMiB).put("parallelism", kdf.parallelism)
            }).toString()

        companion object {
            fun of(json: String): Account {
                val j = JSONObject(json)
                val k = j.getJSONObject("kdf")
                val kdf = if (k.getInt("type") == 1) VaultCrypto.Kdf.Argon2id(k.getInt("iterations"), k.getInt("memory"), k.getInt("parallelism"))
                    else VaultCrypto.Kdf.Pbkdf2(k.getInt("iterations"))
                return Account(j.getString("server"), j.getString("clientId"), j.getString("email"), kdf, j.getString("deviceId"),
                    j.optInt("lockAfterMin", DEFAULT_LOCK_MIN), if (j.isNull("lastSync")) null else j.getLong("lastSync"))
            }
        }
    }

    companion object {
        val LOCK_OPTIONS_MIN = listOf(1, 5, 15, 30, 60, 240)
        const val DEFAULT_LOCK_MIN = 15
    }

    var account: Account? = storage.account?.let { try { Account.of(it) } catch (e: Exception) { storage.account = null; null } }
        private set
    var vault: UnlockedVault? = null
        private set
    private var masterKey: ByteArray? = null
    private var lastActivity = now()

    val status get() = when { vault != null -> Status.UNLOCKED; account != null -> Status.LOCKED; else -> Status.DISCONNECTED }

    /** Primeira conexão. Erros (chave errada, senha mestra errada) não salvam nada. */
    @Synchronized
    fun connect(server: String, clientId: String, clientSecret: String, password: String) {
        val deviceId = account?.deviceId ?: newDeviceId()
        val api = apiFor(server, deviceId)
        val token = api.loginApiKey(clientId.trim(), clientSecret.trim())
        val sync = api.sync(token.access)
        val email = (sync.field("profile") as? JSONObject).field("email") as? String
        val kdf = token.kdf
        if (email.isNullOrEmpty() || kdf == null) throw BitwardenError("unexpected", "o servidor não informou e-mail/KDF da conta")
        val mk = VaultCrypto.masterKey(password, email, kdf)
        val v = try { UnlockedVault.open(sync, mk, token.key) } catch (e: Exception) { mk.fill(0); throw e }
        replace(v, mk)
        account = Account(server, clientId.trim(), email, kdf, deviceId, account?.lockAfterMin ?: DEFAULT_LOCK_MIN, now())
        storage.account = account!!.toJson()
        storage.setSecret("clientSecret", box.encrypt(clientSecret.trim().toByteArray()))
        saveSync(sync)
    }

    /** Desbloqueio pela cópia local (funciona sem internet); depois, sincronize com [sync]. */
    @Synchronized
    fun unlock(password: String) {
        val a = account ?: throw BitwardenError("unexpected", "nenhuma conta conectada")
        val mk = VaultCrypto.masterKey(password, a.email, a.kdf)
        try {
            val cached = readSync()
            val sync = cached ?: fetchSync()
            replace(UnlockedVault.open(sync, mk), mk)
            if (cached == null) saveSync(sync)
        } catch (e: Exception) { if (masterKey !== mk) mk.fill(0); throw e }
    }

    /** Busca o cofre de novo (se desbloqueado). */
    @Synchronized
    fun sync() {
        val mk = masterKey ?: return
        val s = fetchSync()
        replace(UnlockedVault.open(s, mk), mk)
        saveSync(s)
    }

    @Synchronized
    fun saveLogin(login: NewLogin) = write { api, token, v -> api.createCipher(token, v.newLoginRequest(login)) }

    @Synchronized
    fun updatePassword(id: String, password: String) = write { api, token, v ->
        val iso = java.time.Instant.ofEpochMilli(now()).toString()
        api.updateCipher(token, id, v.passwordUpdateRequest(id, password, iso) ?: throw BitwardenError("unexpected", "login não encontrado no cofre"))
    }

    private fun iso() = java.time.Instant.ofEpochMilli(now()).toString()

    /** Login novo só com a passkey (criada agora pelo site). */
    @Synchronized
    fun savePasskeyNew(name: String, uri: String, passkey: NewPasskey) = write { api, token, v -> api.createCipher(token, v.newPasskeyLoginRequest(name, uri, passkey, iso())) }

    /** Põe a passkey num login existente (substitui a que ele tiver, como o Bitwarden). */
    @Synchronized
    fun savePasskeyTo(id: String, passkey: NewPasskey) = write { api, token, v ->
        api.updateCipher(token, id, v.passkeyUpdateRequest(id, passkey, iso()) ?: throw BitwardenError("unexpected", "login não encontrado no cofre"))
    }

    @Synchronized
    fun updatePasskeyCounter(id: String, credentialId: String, counter: Long) = write { api, token, v ->
        api.updateCipher(token, id, v.passkeyCounterRequest(id, credentialId, counter) ?: throw BitwardenError("unexpected", "login não encontrado no cofre"))
    }

    private fun write(fn: (VaultApi, String, UnlockedVault) -> Unit) {
        val v = vault; val mk = masterKey
        if (v == null || mk == null) throw BitwardenError("unexpected", "desbloqueie o cofre para salvar")
        val (api, token) = login()
        fn(api, token, v)
        val s = api.sync(token)
        replace(UnlockedVault.open(s, mk), mk)
        saveSync(s)
    }

    @Synchronized
    fun lock() {
        vault?.lock(); vault = null
        masterKey?.fill(0); masterKey = null
    }

    /** Esquece a conta neste celular (chave de API, cópia local, tudo). */
    @Synchronized
    fun disconnect() {
        lock()
        account = null
        storage.account = null
        storage.setSecret("clientSecret", null)
        storage.setSecret("sync", null)
    }

    fun setLockAfter(minutes: Int) {
        val a = account ?: return
        if (minutes !in LOCK_OPTIONS_MIN) return
        account = a.copy(lockAfterMin = minutes)
        storage.account = account!!.toJson()
    }

    /** Toque na tela, digitação: adia o bloqueio. */
    fun touch() { lastActivity = now() }

    /** Bloqueia se ficou parado mais que o combinado. Devolve true se bloqueou agora. */
    fun checkIdle(): Boolean {
        val a = account ?: return false
        if (vault == null || now() - lastActivity < a.lockAfterMin * 60_000L) return false
        lock(); return true
    }

    private fun replace(v: UnlockedVault, mk: ByteArray) {
        if (vault !== v) vault?.lock()
        if (masterKey != null && masterKey !== mk) masterKey!!.fill(0)
        vault = v; masterKey = mk
        lastActivity = now()
    }

    private fun login(): Pair<VaultApi, String> {
        val a = account ?: throw BitwardenError("unexpected", "nenhuma conta conectada")
        val secret = storage.getSecret("clientSecret")?.let { try { String(box.decrypt(it)) } catch (e: Exception) { null } }
            ?: throw BitwardenError("unexpected", "chave de API não salva neste celular: conecte de novo")
        val api = apiFor(a.server, a.deviceId)
        val token = api.loginApiKey(a.clientId, secret)
        account = a.copy(lastSync = now(), kdf = token.kdf ?: a.kdf)
        storage.account = account!!.toJson()
        return api to token.access
    }

    private fun fetchSync(): JSONObject { val (api, token) = login(); return api.sync(token) }

    private fun saveSync(s: JSONObject) = storage.setSecret("sync", box.encrypt(s.toString().toByteArray()))

    private fun readSync(): JSONObject? = storage.getSecret("sync")?.let { try { JSONObject(String(box.decrypt(it))) } catch (e: Exception) { null } }
}
