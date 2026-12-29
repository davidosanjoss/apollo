package io.github.davidosanjoss.apollo

import io.github.davidosanjoss.apollo.VaultCrypto.SymKey
import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom

/** Campo do JSON do Bitwarden ignorando maiúsculas (ele responde ora PascalCase, ora camelCase). */
fun JSONObject?.field(name: String): Any? {
    if (this == null) return null
    if (has(name)) return opt(name).takeIf { it != JSONObject.NULL }
    val k = keys().asSequence().firstOrNull { it.equals(name, ignoreCase = true) } ?: return null
    return opt(k).takeIf { it != JSONObject.NULL }
}

data class VaultUri(val uri: String, val match: Int?)

data class VaultLogin(
    val id: String,
    val name: String,
    val username: String?,
    val uris: List<VaultUri>,
    val hasTotp: Boolean,
    val organizationId: String?,
    val passkeys: List<VaultPasskey> = emptyList(),
)

/** Passkey guardada num login (só o que dá para mostrar; a chave privada fica cifrada). */
data class VaultPasskey(
    /** Como o Bitwarden guarda: GUID, ou "b64.<base64url>". */
    val credentialId: String,
    val rpId: String,
    val userName: String?,
    val userDisplayName: String?,
    val discoverable: Boolean,
    val counter: Long,
)

/** Passkey nova, decifrada (cifrada com a chave do item ao gravar). */
class NewPasskey(
    val credentialId: String,
    /** PKCS#8 da chave privada. */
    val privateKey: ByteArray,
    val rpId: String,
    val rpName: String?,
    val userHandle: ByteArray?,
    val userName: String?,
    val userDisplayName: String?,
    val discoverable: Boolean,
)

data class NewLogin(val name: String, val username: String?, val password: String, val uri: String, val totp: String? = null)

/**
 * Cofre desbloqueado em memória, como no computador (src/main/vault/vault.ts): só nome,
 * usuário e endereços são decifrados para listar; senha e código são decifrados na hora.
 * Aqui só logins, com as passkeys deles (cartões e identidades ficam no computador por enquanto).
 */
class UnlockedVault private constructor(
    private val userId: String?,
    private val keys: MutableList<SymKey>,
    private val secrets: MutableMap<String, Stored>,
    val logins: List<VaultLogin>,
    /** Itens que não deu para abrir: não derrubam o resto. */
    val skipped: Int,
) {
    private class Stored(val key: SymKey, val password: String?, val totp: String?, val fido2: JSONArray, val raw: JSONObject)

    /** Chave privada (PKCS#8) e id do usuário de uma passkey, decifrados na hora do uso. */
    fun passkeySecret(itemId: String, credentialId: String): Pair<ByteArray, ByteArray?>? {
        val s = secrets[itemId] ?: return null
        fun dec(v: Any?) = (v as? String)?.takeIf { it.isNotEmpty() }?.let { VaultCrypto.decryptString(it, s.key) }
        for (i in 0 until s.fido2.length()) {
            val f = s.fido2.optJSONObject(i) ?: continue
            if (dec(f.field("credentialId")) != credentialId) continue
            val keyValue = dec(f.field("keyValue")) ?: return null
            return WebAuthn.fromB64url(keyValue) to dec(f.field("userHandle"))?.let { WebAuthn.fromB64url(it) }
        }
        return null
    }

    /** Passkey nova cifrada com a chave do item (formato de login.fido2Credentials). */
    private fun encryptPasskey(p: NewPasskey, key: SymKey, nowIso: String): JSONObject {
        fun enc(v: String?): Any = if (v.isNullOrEmpty()) JSONObject.NULL else VaultCrypto.encrypt(v, key)
        return JSONObject()
            .put("credentialId", VaultCrypto.encrypt(p.credentialId, key)).put("keyType", VaultCrypto.encrypt("public-key", key))
            .put("keyAlgorithm", VaultCrypto.encrypt("ECDSA", key)).put("keyCurve", VaultCrypto.encrypt("P-256", key))
            .put("keyValue", VaultCrypto.encrypt(WebAuthn.b64url(p.privateKey), key)).put("rpId", VaultCrypto.encrypt(p.rpId, key))
            .put("userHandle", p.userHandle?.let { VaultCrypto.encrypt(WebAuthn.b64url(it), key) } ?: JSONObject.NULL)
            .put("userName", enc(p.userName)).put("counter", VaultCrypto.encrypt("0", key)).put("rpName", enc(p.rpName))
            .put("userDisplayName", enc(p.userDisplayName)).put("discoverable", VaultCrypto.encrypt(p.discoverable.toString(), key))
            .put("creationDate", nowIso)
    }

    /** Corpo para criar um login só com a passkey (POST /ciphers). */
    fun newPasskeyLoginRequest(name: String, uri: String, passkey: NewPasskey, nowIso: String): JSONObject {
        val body = newLoginRequest(NewLogin(name, passkey.userName, "", uri))
        val raw = VaultCrypto.decrypt(body.getString("key"), keys[0])
        val key = VaultCrypto.symKeyFrom(raw)
        try {
            body.getJSONObject("login").put("fido2Credentials", JSONArray().put(encryptPasskey(passkey, key, nowIso)))
        } finally { key.wipe(); raw.fill(0) }
        return body
    }

    /** Corpo para pôr a passkey num login existente (PUT): como no Bitwarden, substitui a que ele tiver. */
    fun passkeyUpdateRequest(itemId: String, passkey: NewPasskey, nowIso: String): JSONObject? {
        val s = secrets[itemId] ?: return null
        val body = keptFields(s)
        body.put("login", loginWithout(s, "fido2Credentials").put("fido2Credentials", JSONArray().put(encryptPasskey(passkey, s.key, nowIso))))
        return body
    }

    /** Contador de uso de uma passkey (só as que contam: contador 0 fica 0, como no Bitwarden). */
    fun passkeyCounterRequest(itemId: String, credentialId: String, counter: Long): JSONObject? {
        val s = secrets[itemId] ?: return null
        val body = keptFields(s)
        val list = JSONArray()
        for (i in 0 until s.fido2.length()) {
            val f = JSONObject(s.fido2.getJSONObject(i).toString())
            val id = (f.field("credentialId") as? String)?.let { VaultCrypto.decryptString(it, s.key) }
            if (id == credentialId) { f.keys().asSequence().toList().filter { it.equals("counter", true) }.forEach { f.remove(it) }; f.put("counter", VaultCrypto.encrypt(counter.toString(), s.key)) }
            list.put(f)
        }
        body.put("login", loginWithout(s, "fido2Credentials").put("fido2Credentials", list))
        return body
    }

    /** O item como veio do servidor (sem decifrar), pronto para trocar um campo. */
    private fun keptFields(s: Stored): JSONObject {
        val body = JSONObject()
        for (k in KEEP_ON_UPDATE) s.raw.field(k)?.let { body.put(k, it) } ?: run { if (s.raw.keys().asSequence().any { it.equals(k, true) }) body.put(k, JSONObject.NULL) }
        body.put("passwordHistory", s.raw.field("passwordHistory") ?: JSONObject.NULL)
        body.put("lastKnownRevisionDate", s.raw.field("revisionDate") ?: JSONObject.NULL)
        body.put("encryptedFor", userId ?: JSONObject.NULL)
        return body
    }

    private fun loginWithout(s: Stored, name: String): JSONObject {
        val login = JSONObject((s.raw.field("login") as? JSONObject)?.toString() ?: "{}")
        login.keys().asSequence().toList().filter { it.equals(name, true) }.forEach { login.remove(it) }
        return login
    }

    fun password(id: String): String? = secrets[id]?.let { s -> s.password?.let { VaultCrypto.decryptString(it, s.key) } }
    fun totpSecret(id: String): String? = secrets[id]?.let { s -> s.totp?.let { VaultCrypto.decryptString(it, s.key) } }

    /** Corpo para criar um login (POST /ciphers): cada item com a própria chave, cifrada com a do usuário. */
    fun newLoginRequest(login: NewLogin): JSONObject {
        val raw = VaultCrypto.randomBytes(64)
        val key = VaultCrypto.symKeyFrom(raw)
        try {
            fun enc(v: String?): Any = if (v.isNullOrEmpty()) JSONObject.NULL else VaultCrypto.encrypt(v, key)
            return JSONObject()
                .put("type", 1).put("organizationId", JSONObject.NULL).put("folderId", JSONObject.NULL)
                .put("favorite", false).put("reprompt", 0).put("notes", JSONObject.NULL).put("fields", JSONObject.NULL)
                .put("encryptedFor", userId ?: JSONObject.NULL)
                .put("key", VaultCrypto.encrypt(raw, keys[0]))
                .put("name", VaultCrypto.encrypt(login.name, key))
                .put("login", JSONObject()
                    .put("username", enc(login.username)).put("password", enc(login.password)).put("totp", enc(login.totp))
                    .put("uris", JSONArray().put(JSONObject()
                        .put("uri", VaultCrypto.encrypt(login.uri, key))
                        .put("uriChecksum", VaultCrypto.encrypt(VaultCrypto.uriChecksum(login.uri), key))
                        .put("match", JSONObject.NULL))))
        } finally {
            key.wipe(); raw.fill(0)
        }
    }

    /**
     * Corpo para trocar SÓ a senha (PUT /ciphers/{id}): o resto vai como veio do servidor,
     * sem ser decifrado; a senha antiga (cifrada) vai para o histórico.
     */
    fun passwordUpdateRequest(id: String, newPassword: String, nowIso: String): JSONObject? {
        val s = secrets[id] ?: return null
        val body = keptFields(s)
        val login = loginWithout(s, "password")
        login.put("password", VaultCrypto.encrypt(newPassword, s.key)).put("passwordRevisionDate", nowIso)
        body.put("login", login)
        val history = JSONArray()
        if (s.password != null) history.put(JSONObject().put("password", s.password).put("lastUsedDate", nowIso))
        (s.raw.field("passwordHistory") as? JSONArray)?.let { old -> for (i in 0 until old.length()) history.put(old.get(i)) }
        body.put("passwordHistory", JSONArray().also { for (i in 0 until minOf(history.length(), PASSWORD_HISTORY_MAX)) it.put(history.get(i)) })
        return body
    }

    fun lock() {
        keys.forEach { it.wipe() }
        keys.clear(); secrets.clear()
    }

    companion object {
        private const val PASSWORD_HISTORY_MAX = 5
        private val KEEP_ON_UPDATE = listOf("type", "organizationId", "folderId", "favorite", "reprompt", "key", "name", "notes", "fields",
            "secureNote", "card", "identity", "sshKey")

        /** Abre o cofre: chave mestra → chave do usuário → (chave privada → organizações) → itens. */
        fun open(sync: JSONObject, masterKey: ByteArray, protectedUserKey: String? = null): UnlockedVault {
            val profile = sync.field("profile") as? JSONObject
            val encUserKey = protectedUserKey ?: profile.field("key") as? String ?: throw VaultCrypto.Error("cofre sem chave do usuário")
            val stretched = VaultCrypto.stretch(masterKey)
            val userKey = try { VaultCrypto.symKeyFrom(VaultCrypto.decrypt(encUserKey, stretched)) }
                catch (e: Exception) { throw VaultCrypto.Error("senha mestra incorreta") }
                finally { stretched.wipe() }

            val keys = mutableListOf(userKey)
            val orgKeys = mutableMapOf<String, SymKey>()
            val encPrivate = profile.field("privateKey") as? String
            val orgs = profile.field("organizations") as? JSONArray
            if (encPrivate != null && orgs != null && orgs.length() > 0) {
                val der = VaultCrypto.decrypt(encPrivate, userKey)
                try {
                    for (i in 0 until orgs.length()) {
                        val org = orgs.optJSONObject(i) ?: continue
                        val id = org.field("id") as? String ?: continue
                        val k = org.field("key") as? String ?: continue
                        try { VaultCrypto.symKeyFrom(VaultCrypto.rsaDecrypt(k, der)).also { orgKeys[id] = it; keys += it } }
                        catch (e: Exception) { /* organização ilegível: os itens dela são pulados */ }
                    }
                } finally { der.fill(0) }
            }

            val secrets = mutableMapOf<String, Stored>()
            val logins = mutableListOf<VaultLogin>()
            var skipped = 0
            val ciphers = sync.field("ciphers") as? JSONArray ?: JSONArray()
            for (i in 0 until ciphers.length()) {
                val c = ciphers.optJSONObject(i) ?: continue
                if (c.field("deletedDate") != null) continue
                if ((c.field("type") as? Number)?.toInt() != 1) continue
                try {
                    val orgId = c.field("organizationId") as? String
                    val owner = if (orgId != null) orgKeys[orgId] ?: throw VaultCrypto.Error("organização sem chave") else userKey
                    val ownKey = c.field("key") as? String
                    val key = if (ownKey != null) VaultCrypto.symKeyFrom(VaultCrypto.decrypt(ownKey, owner)).also { keys += it } else owner
                    fun dec(v: Any?) = (v as? String)?.takeIf { it.isNotEmpty() }?.let { VaultCrypto.decryptString(it, key) }
                    val login = c.field("login") as? JSONObject
                    val id = c.field("id") as String
                    val uris = mutableListOf<VaultUri>()
                    (login.field("uris") as? JSONArray)?.let { arr ->
                        for (k in 0 until arr.length()) {
                            val u = arr.optJSONObject(k) ?: continue
                            val uri = dec(u.field("uri")) ?: continue
                            // Como os clientes oficiais: com checksum, a URL só vale se ele bater.
                            val sum = dec(u.field("uriChecksum"))
                            if (sum != null && sum != VaultCrypto.uriChecksum(uri)) continue
                            uris += VaultUri(uri, (u.field("match") as? Number)?.toInt())
                        }
                    }
                    val fido2 = login.field("fido2Credentials") as? JSONArray ?: JSONArray()
                    val passkeys = (0 until fido2.length()).mapNotNull { i ->
                        try {
                            val f = fido2.optJSONObject(i) ?: return@mapNotNull null
                            val credentialId = dec(f.field("credentialId")) ?: return@mapNotNull null
                            val rpId = dec(f.field("rpId")) ?: return@mapNotNull null
                            VaultPasskey(credentialId, rpId, dec(f.field("userName")), dec(f.field("userDisplayName")),
                                dec(f.field("discoverable")) == "true", dec(f.field("counter"))?.toLongOrNull() ?: 0)
                        } catch (e: Exception) { null } // passkey ilegível: o resto do item continua
                    }
                    logins += VaultLogin(id, dec(c.field("name")) ?: "", dec(login.field("username")), uris,
                        login.field("totp") != null, orgId, passkeys)
                    secrets[id] = Stored(key, login.field("password") as? String, login.field("totp") as? String, fido2, c)
                } catch (e: Exception) {
                    skipped++
                }
            }
            return UnlockedVault((profile.field("id") as? String), keys, secrets, logins, skipped)
        }
    }
}

/** Quais logins servem para a página: regras de correspondência do Bitwarden (src/main/vault/match.ts). */
object VaultMatch {
    const val DOMAIN = 0; const val HOST = 1; const val STARTS_WITH = 2; const val EXACT = 3; const val REGEX = 4; const val NEVER = 5

    private fun parse(url: String): java.net.URI? = try {
        val withScheme = if (Regex("^[a-z][a-z0-9+.-]*://", RegexOption.IGNORE_CASE).containsMatchIn(url)) url else "https://$url"
        java.net.URI(withScheme).takeIf { it.host != null }
    } catch (e: Exception) { null }

    private fun hostPort(u: java.net.URI) = u.host.lowercase() + if (u.port != -1) ":${u.port}" else ""

    fun uriMatches(saved: VaultUri, pageUrl: String, defaultMatch: Int = DOMAIN): Boolean {
        val page = parse(pageUrl) ?: return false
        if (page.scheme?.lowercase() !in setOf("http", "https")) return false
        when (saved.match ?: defaultMatch) {
            NEVER -> return false
            REGEX -> return saved.uri.length <= 500 && try { Regex(saved.uri, RegexOption.IGNORE_CASE).containsMatchIn(pageUrl) } catch (e: Exception) { false }
            EXACT -> return saved.uri == pageUrl
            STARTS_WITH -> return pageUrl.startsWith(saved.uri)
        }
        val uri = parse(saved.uri) ?: return false
        // Login salvo em https nunca é oferecido numa página http.
        if (uri.scheme.equals("https", true) && page.scheme.equals("http", true)) return false
        if ((saved.match ?: defaultMatch) == HOST) return hostPort(uri) == hostPort(page)
        return Sites.siteOf("https://${uri.host}") == Sites.siteOf("https://${page.host}")
    }

    private val collator = java.text.Collator.getInstance(java.util.Locale.forLanguageTag("pt-BR"))

    fun loginsFor(logins: List<VaultLogin>, pageUrl: String, defaultMatch: Int = DOMAIN): List<VaultLogin> =
        logins.filter { l -> l.uris.any { uriMatches(it, pageUrl, defaultMatch) } }
            .sortedWith { a, b -> collator.compare(a.name, b.name).takeIf { it != 0 } ?: collator.compare(a.username ?: "", b.username ?: "") }
}

/** Depois de um login enviado: salvar, atualizar ou nada (src/main/vault/save.ts). */
object VaultSave {
    sealed class Decision { object Save : Decision(); data class Update(val itemId: String) : Decision() }

    fun decide(logins: List<VaultLogin>, passwordOf: (String) -> String?, url: String, username: String?, password: String): Decision? {
        val forSite = VaultMatch.loginsFor(logins, url)
        val sameUser = forSite.filter { (it.username ?: "").lowercase() == (username ?: "").lowercase() }
        if (sameUser.any { passwordOf(it.id) == password }) return null
        if (sameUser.isNotEmpty()) return Decision.Update(sameUser[0].id)
        if (username == null && forSite.size == 1) return if (passwordOf(forSite[0].id) == password) null else Decision.Update(forSite[0].id)
        return Decision.Save
    }

    /** Nome do item novo: o host sem "www.". */
    fun itemName(url: String) = (try { java.net.URI(url).host } catch (e: Exception) { null } ?: url).removePrefix("www.")
}

/** Gerador de senhas (src/main/vault/generator.ts): um de cada classe, o resto embaralhado, sem viés. */
object PasswordGenerator {
    private val SETS = listOf("ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz", "0123456789", "!@#$%^&*-_=+?.,:;")
    private val AMBIGUOUS = Regex("[0O1lI]")
    private val random = SecureRandom()

    fun generate(length: Int = 20): String {
        val pools = SETS.map { it.replace(AMBIGUOUS, "") }
        val all = pools.joinToString("")
        val chars = pools.map { it[random.nextInt(it.length)] }.toMutableList()
        while (chars.size < length.coerceIn(8, 128)) chars += all[random.nextInt(all.length)]
        for (i in chars.size - 1 downTo 1) { val j = random.nextInt(i + 1); val t = chars[i]; chars[i] = chars[j]; chars[j] = t }
        return chars.joinToString("")
    }
}

/** Códigos de verificação (TOTP, RFC 6238), como no computador (src/main/vault/totp.ts). */
object Totp {
    data class Params(val secret: ByteArray, val digits: Int, val period: Int, val algorithm: String)

    private const val B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

    fun base32(input: String): ByteArray {
        var bits = 0; var value = 0
        val out = java.io.ByteArrayOutputStream()
        for (ch in input.uppercase().replace(Regex("[\\s=-]"), "")) {
            val idx = B32.indexOf(ch)
            require(idx >= 0) { "segredo TOTP inválido" }
            value = (value shl 5) or idx; bits += 5
            if (bits >= 8) { out.write((value ushr (bits - 8)) and 0xff); bits -= 8 }
        }
        return out.toByteArray()
    }

    fun parse(value: String): Params {
        val v = value.trim()
        if (v.startsWith("otpauth://", true)) {
            val u = java.net.URI(v)
            require(u.host.equals("totp", true)) { "só TOTP é suportado" }
            val q = (u.rawQuery ?: "").split('&').filter { it.contains('=') }.associate {
                java.net.URLDecoder.decode(it.substringBefore('='), "UTF-8").lowercase() to java.net.URLDecoder.decode(it.substringAfter('='), "UTF-8")
            }
            val algo = (q["algorithm"] ?: "SHA1").lowercase()
            val digits = q["digits"]?.toIntOrNull() ?: 6
            val period = q["period"]?.toIntOrNull() ?: 30
            require(algo in setOf("sha1", "sha256", "sha512") && digits in 6..10 && period in 1..300) { "parâmetros TOTP inválidos" }
            return Params(base32(q["secret"] ?: ""), digits, period, algo)
        }
        require(!v.startsWith("steam://", true)) { "códigos Steam não são suportados" }
        return Params(base32(v), 6, 30, "sha1")
    }

    fun code(p: Params, nowMs: Long = System.currentTimeMillis()): Pair<String, Int> {
        val counter = nowMs / 1000 / p.period
        val msg = ByteArray(8) { (counter ushr (56 - 8 * it)).toByte() }
        val alg = "Hmac" + p.algorithm.uppercase()
        val h = javax.crypto.Mac.getInstance(alg).apply { init(javax.crypto.spec.SecretKeySpec(p.secret, alg)) }.doFinal(msg)
        val off = h[h.size - 1].toInt() and 0x0f
        val bin = ((h[off].toInt() and 0x7f) shl 24) or ((h[off + 1].toInt() and 0xff) shl 16) or ((h[off + 2].toInt() and 0xff) shl 8) or (h[off + 3].toInt() and 0xff)
        var mod = 1L; repeat(p.digits) { mod *= 10 }
        val code = (bin % mod).toString().padStart(p.digits, '0')
        return code to (p.period - ((nowMs / 1000) % p.period).toInt())
    }
}
