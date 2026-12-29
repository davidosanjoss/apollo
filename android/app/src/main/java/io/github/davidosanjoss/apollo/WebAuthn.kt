package io.github.davidosanjoss.apollo

import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.math.BigInteger
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.PKCS8EncodedKeySpec
import java.util.Base64

/**
 * Passkeys (WebAuthn) guardadas no Bitwarden: o Apollo faz o papel do autenticador, como no
 * computador (src/main/vault/webauthn.ts e passkeys.ts). Parte pura e testável: CBOR, dados
 * do autenticador, assinatura de login, atestado de criação, regras de domínio e o pedido
 * que vem da página.
 */
object WebAuthn {
    /** AAGUID do Bitwarden: o site vê a passkey como "do Bitwarden" (é onde ela fica). */
    private val BITWARDEN_AAGUID = hex("d548826e79b4db40a3d811116f7e8349")
    const val COSE_ES256 = -7

    private fun hex(s: String) = ByteArray(s.length / 2) { s.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
    private val random = SecureRandom()

    fun b64url(b: ByteArray): String = Base64.getUrlEncoder().withoutPadding().encodeToString(b)
    fun fromB64url(s: String): ByteArray = Base64.getUrlDecoder().decode(s.trimEnd('='))
    private fun sha256(b: ByteArray) = MessageDigest.getInstance("SHA-256").digest(b)

    // ------------------------------------------------------------ CBOR (só o necessário)

    private fun head(out: ByteArrayOutputStream, major: Int, n: Long) {
        val m = major shl 5
        when {
            n < 24 -> out.write(m or n.toInt())
            n < 0x100 -> { out.write(m or 24); out.write(n.toInt()) }
            n < 0x10000 -> { out.write(m or 25); out.write((n shr 8).toInt()); out.write(n.toInt() and 0xff) }
            else -> { out.write(m or 26); for (sh in intArrayOf(24, 16, 8, 0)) out.write((n shr sh).toInt() and 0xff) }
        }
    }

    /** Int, Long, String, ByteArray, List e Map (ordem de inserção). */
    fun cbor(v: Any): ByteArray = ByteArrayOutputStream().also { enc(it, v) }.toByteArray()

    private fun enc(out: ByteArrayOutputStream, v: Any) {
        when (v) {
            is Int -> enc(out, v.toLong())
            is Long -> if (v >= 0) head(out, 0, v) else head(out, 1, -1 - v)
            is String -> v.toByteArray(Charsets.UTF_8).let { head(out, 3, it.size.toLong()); out.write(it) }
            is ByteArray -> { head(out, 2, v.size.toLong()); out.write(v) }
            is List<*> -> { head(out, 4, v.size.toLong()); v.forEach { enc(out, it!!) } }
            is Map<*, *> -> { head(out, 5, v.size.toLong()); v.forEach { (k, x) -> enc(out, k!!); enc(out, x!!) } }
            else -> throw IllegalArgumentException("CBOR: tipo não suportado")
        }
    }

    // ------------------------------------------------------------ ids do Bitwarden

    /** Id como o Bitwarden guarda (GUID, ou "b64.<base64url>" quando importada) → bytes. */
    fun credentialIdBytes(stored: String): ByteArray {
        if (stored.startsWith("b64.")) return fromB64url(stored.substring(4))
        val h = stored.replace("-", "")
        require(Regex("^[0-9a-fA-F]{32}$").matches(h)) { "id de passkey inválido" }
        return hex(h.lowercase())
    }

    /** Bytes → como o Bitwarden guarda (16 bytes viram GUID). */
    fun credentialIdStored(raw: ByteArray): String {
        if (raw.size != 16) return "b64.${b64url(raw)}"
        val h = raw.joinToString("") { "%02x".format(it) }
        return "${h.substring(0, 8)}-${h.substring(8, 12)}-${h.substring(12, 16)}-${h.substring(16, 20)}-${h.substring(20)}"
    }

    private fun sameId(stored: String, raw: ByteArray) = try { credentialIdBytes(stored).contentEquals(raw) } catch (e: Exception) { false }

    // ------------------------------------------------------------ quem pode usar qual passkey

    /**
     * O site (origem) pode usar passkeys do rpId pedido? Só https (ou localhost); o rpId é o
     * próprio host ou um domínio acima dele, nunca acima do domínio registrável. Null = não.
     */
    fun effectiveRpId(origin: String, requested: String?): String? {
        val u = try { java.net.URI(origin) } catch (e: Exception) { return null }
        val host = u.host?.lowercase() ?: return null
        val local = host == "localhost" || host.endsWith(".localhost")
        if (u.scheme != "https" && !(u.scheme == "http" && local)) return null
        if (Regex("^[\\d.]+$").matches(host) || host.contains(':') || host.startsWith("[")) return null
        val rp = (requested ?: host).lowercase()
        if (rp != host && !host.endsWith(".$rp")) return null
        if (local) return rp
        val registrable = registrable(host) ?: return null
        if (rp != registrable && !rp.endsWith(".$registrable")) return null
        return rp
    }

    /**
     * Sufixos onde cada subdomínio é de um dono diferente (lista pública, parte "privada"):
     * x.github.io não pode usar passkey de github.io. O computador usa a lista inteira.
     */
    private val PRIVATE_SUFFIXES = setOf("github.io", "gitlab.io", "netlify.app", "vercel.app", "pages.dev", "workers.dev", "web.app",
        "firebaseapp.com", "herokuapp.com", "appspot.com", "blogspot.com", "azurewebsites.net", "cloudfront.net", "glitch.me",
        "onrender.com", "fly.dev", "ngrok.io", "ngrok-free.app", "translate.goog", "s3.amazonaws.com")

    /** Domínio registrável do host (com os sufixos privados), ou null se o host é um sufixo. */
    private fun registrable(host: String): String? {
        PRIVATE_SUFFIXES.firstOrNull { host.endsWith(".$it") }?.let { suf ->
            return host.removeSuffix(".$suf").substringAfterLast('.') + ".$suf"
        }
        if (host in PRIVATE_SUFFIXES || !host.contains('.')) return null
        val site = Sites.siteOf("https://$host") ?: return null
        return site.takeIf { it.contains('.') }
    }

    fun originOf(url: String): String? = try {
        val u = java.net.URI(url)
        if (u.scheme == null || u.host == null) null else "${u.scheme}://${u.host}${if (u.port != -1) ":${u.port}" else ""}"
    } catch (e: Exception) { null }

    // ------------------------------------------------------------ dados do autenticador

    private const val FLAG_UP = 0x01; private const val FLAG_UV = 0x04; private const val FLAG_BE = 0x08
    private const val FLAG_BS = 0x10; private const val FLAG_AT = 0x40

    fun authenticatorData(rpId: String, counter: Long, uv: Boolean, attested: ByteArray? = null): ByteArray {
        val flags = FLAG_UP or (if (uv) FLAG_UV else 0) or FLAG_BE or FLAG_BS or (if (attested != null) FLAG_AT else 0)
        val c = byteArrayOf((counter ushr 24).toByte(), (counter ushr 16).toByte(), (counter ushr 8).toByte(), counter.toByte())
        return sha256(rpId.toByteArray()) + byteArrayOf(flags.toByte()) + c + (attested ?: ByteArray(0))
    }

    /** Ordem dos campos como o Chromium (alguns servidores comparam o texto). */
    fun clientDataJSON(type: String, challenge: ByteArray, origin: String): ByteArray =
        "{\"type\":${JSONObject.quote(type)},\"challenge\":${JSONObject.quote(b64url(challenge))},\"origin\":${JSONObject.quote(origin)},\"crossOrigin\":false}".toByteArray()

    private fun coord(v: BigInteger): ByteArray {
        val b = v.toByteArray()
        return when {
            b.size == 32 -> b
            b.size > 32 -> b.copyOfRange(b.size - 32, b.size)
            else -> ByteArray(32 - b.size) + b
        }
    }

    fun coseKey(pub: ECPublicKey): ByteArray =
        cbor(linkedMapOf<Any, Any>(1 to 2, 3 to COSE_ES256, -1 to 1, -2 to coord(pub.w.affineX), -3 to coord(pub.w.affineY)))

    class Assertion(val credentialId: ByteArray, val clientDataJSON: ByteArray, val authenticatorData: ByteArray, val signature: ByteArray, val userHandle: ByteArray?)

    fun makeAssertion(privateKeyPkcs8: ByteArray, credentialId: ByteArray, userHandle: ByteArray?, rpId: String, origin: String,
                      challenge: ByteArray, counter: Long, uv: Boolean): Assertion {
        val cd = clientDataJSON("webauthn.get", challenge, origin)
        val ad = authenticatorData(rpId, counter, uv)
        val key = KeyFactory.getInstance("EC").generatePrivate(PKCS8EncodedKeySpec(privateKeyPkcs8))
        val sig = Signature.getInstance("SHA256withECDSA").apply { initSign(key); update(ad); update(sha256(cd)) }.sign()
        return Assertion(credentialId, cd, ad, sig, userHandle)
    }

    class Attestation(val credentialId: ByteArray, val clientDataJSON: ByteArray, val attestationObject: ByteArray,
                      val authenticatorData: ByteArray, val publicKeySpki: ByteArray, val privateKeyPkcs8: ByteArray)

    fun makeAttestation(rpId: String, origin: String, challenge: ByteArray, uv: Boolean): Attestation {
        val kp = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1"), random) }.generateKeyPair()
        val credentialId = ByteArray(16).also { random.nextBytes(it) } // como o Bitwarden: um GUID
        val attested = BITWARDEN_AAGUID + byteArrayOf(0, 16) + credentialId + coseKey(kp.public as ECPublicKey)
        val ad = authenticatorData(rpId, 0, uv, attested)
        val att = cbor(linkedMapOf<Any, Any>("fmt" to "none", "attStmt" to linkedMapOf<Any, Any>(), "authData" to ad))
        return Attestation(credentialId, clientDataJSON("webauthn.create", challenge, origin), att, ad, kp.public.encoded, kp.private.encoded)
    }

    fun acceptsEs256(algs: List<Int>) = algs.isEmpty() || COSE_ES256 in algs

    // ------------------------------------------------------------ pedido da página

    sealed class Request(val id: Long, val rpId: String?, val challenge: ByteArray)
    class Get(id: Long, rpId: String?, challenge: ByteArray, val allow: List<ByteArray>, val conditional: Boolean) : Request(id, rpId, challenge)
    class Create(id: Long, rpId: String?, challenge: ByteArray, val rpName: String?, val userId: ByteArray, val userName: String?,
                 val userDisplayName: String?, val algs: List<Int>, val exclude: List<ByteArray>, val residentKey: Boolean) : Request(id, rpId, challenge)

    private val B64URL = Regex("^[A-Za-z0-9_-]*$")
    private fun bytes(v: Any?, max: Int, min: Int = 0): ByteArray? {
        if (v !is String || v.length > (max * 4 + 2) / 3 + 4 || !B64URL.matches(v)) return null
        val b = try { fromB64url(v) } catch (e: Exception) { return null }
        return b.takeIf { it.size in min..max }
    }
    private fun text(o: JSONObject, k: String, max: Int = 256): Pair<Boolean, String?> {
        if (!o.has(k) || o.isNull(k)) return true to null
        val v = o.get(k)
        return if (v is String && v.length <= max) true to v else false to null
    }
    private fun idList(o: JSONObject, k: String): List<ByteArray>? {
        if (!o.has(k) || o.isNull(k)) return emptyList()
        val a = o.opt(k) as? JSONArray ?: return null
        if (a.length() > 64) return null
        return (0 until a.length()).map { bytes(a.opt(it), 1023, 1) ?: return null }
    }

    /** Texto do pedido (JSON do script da página) → pedido validado, ou null. A página manda o texto: tudo é conferido. */
    fun parseRequest(raw: String): Request? {
        if (raw.length > 64_000) return null
        val r = try { JSONObject(raw) } catch (e: Exception) { return null }
        val id = (r.opt("id") as? Number)?.toLong()?.takeIf { (r.opt("id") as Number).toDouble() == it.toDouble() } ?: return null
        val (rpOk, rpId) = text(r, "rpId", 253)
        if (!rpOk) return null
        val challenge = bytes(r.opt("challenge"), 1024, 16) ?: return null
        when (r.optString("kind")) {
            "get" -> {
                val allow = idList(r, "allow") ?: return null
                return Get(id, rpId, challenge, allow, r.optBoolean("conditional", false) && r.opt("conditional") == true)
            }
            "create" -> {
                val userId = bytes(r.opt("userId"), 64, 1) ?: return null
                val exclude = idList(r, "exclude") ?: return null
                val (a, userName) = text(r, "userName"); val (b, display) = text(r, "userDisplayName"); val (c, rpName) = text(r, "rpName")
                if (!a || !b || !c) return null
                val algsArr = r.opt("algs") as? JSONArray ?: return null
                if (algsArr.length() > 32) return null
                val algs = (0 until algsArr.length()).map { (algsArr.opt(it) as? Number)?.toInt() ?: return null }
                return Create(id, rpId, challenge, rpName, userId, userName, display, algs, exclude, r.opt("residentKey") != false)
            }
            else -> return null
        }
    }

    class Candidate(val itemId: String, val itemName: String, val passkey: VaultPasskey)

    /** Passkeys do cofre para o site; com lista do site, só as listadas; sem lista, só as detectáveis. */
    fun candidatesFor(logins: List<VaultLogin>, rpId: String, allow: List<ByteArray>): List<Candidate> = logins.flatMap { l ->
        l.passkeys.filter { p ->
            p.rpId == rpId && (if (allow.isNotEmpty()) allow.any { sameId(p.credentialId, it) } else p.discoverable)
        }.map { Candidate(l.id, l.name, it) }
    }

    fun alreadyRegistered(logins: List<VaultLogin>, rpId: String, exclude: List<ByteArray>) =
        exclude.isNotEmpty() && logins.any { l -> l.passkeys.any { p -> p.rpId == rpId && exclude.any { sameId(p.credentialId, it) } } }

    fun assertionResponse(a: Assertion): JSONObject = JSONObject().put("ok", JSONObject()
        .put("id", b64url(a.credentialId)).put("clientDataJSON", b64url(a.clientDataJSON))
        .put("authenticatorData", b64url(a.authenticatorData)).put("signature", b64url(a.signature))
        .put("userHandle", a.userHandle?.let { b64url(it) } ?: JSONObject.NULL))

    fun attestationResponse(a: Attestation, residentKey: Boolean): JSONObject = JSONObject().put("ok", JSONObject()
        .put("id", b64url(a.credentialId)).put("clientDataJSON", b64url(a.clientDataJSON))
        .put("attestationObject", b64url(a.attestationObject)).put("authenticatorData", b64url(a.authenticatorData))
        .put("publicKey", b64url(a.publicKeySpki)).put("publicKeyAlgorithm", COSE_ES256)
        .put("transports", JSONArray().put("hybrid").put("internal")).put("rk", residentKey))

    fun error(name: String, message: String): JSONObject = JSONObject().put("error", name).put("message", message)
    fun notAllowed(message: String = "A operação foi cancelada ou não é permitida.") = error("NotAllowedError", message)
}
