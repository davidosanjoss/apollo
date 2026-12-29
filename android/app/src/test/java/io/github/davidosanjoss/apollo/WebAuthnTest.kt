package io.github.davidosanjoss.apollo

import java.io.File
import java.security.KeyFactory
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Passkeys do Bitwarden no celular, contra o que o computador cria (tests/fixtures/vault-cases.json). */
class WebAuthnTest {
    private val d = JSONObject(generateSequence(File("").absoluteFile) { it.parentFile }
        .map { File(it, "tests/fixtures/vault-cases.json") }.first { it.exists() }.readText())
    private fun vault() = d.getJSONObject("masterKey").let { m ->
        UnlockedVault.open(d.getJSONObject("sync"), VaultCrypto.masterKey(m.getString("password"), m.getString("email"), VaultCrypto.Kdf.Pbkdf2(5000)))
    }
    private val challenge = ByteArray(32) { it.toByte() }

    private fun verifies(spki: ByteArray, a: WebAuthn.Assertion): Boolean {
        val key = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(spki))
        val hash = java.security.MessageDigest.getInstance("SHA-256").digest(a.clientDataJSON)
        return Signature.getInstance("SHA256withECDSA").apply { initVerify(key); update(a.authenticatorData); update(hash) }.verify(a.signature)
    }

    @Test
    fun entraComPasskeyCriadaNoComputador() {
        val v = vault()
        val c = WebAuthn.candidatesFor(v.logins, "github.com", emptyList()).single()
        assertEquals("ana", c.passkey.userName)
        assertTrue(WebAuthn.candidatesFor(v.logins, "gitlab.com", emptyList()).isEmpty())
        // Com lista do site: só as listadas.
        assertTrue(WebAuthn.candidatesFor(v.logins, "github.com", listOf(ByteArray(16))).isEmpty())
        assertEquals(1, WebAuthn.candidatesFor(v.logins, "github.com", listOf(WebAuthn.credentialIdBytes(c.passkey.credentialId))).size)

        val (key, handle) = v.passkeySecret(c.itemId, c.passkey.credentialId)!!
        assertEquals(d.getJSONObject("passkey").getString("userHandle"), WebAuthn.b64url(handle!!))
        val a = WebAuthn.makeAssertion(key, WebAuthn.credentialIdBytes(c.passkey.credentialId), handle, "github.com", "https://github.com", challenge, 0, true)
        assertTrue(verifies(Base64.getDecoder().decode(d.getJSONObject("passkey").getString("publicKeySpki")), a))
        val cd = JSONObject(String(a.clientDataJSON))
        assertEquals("webauthn.get", cd.getString("type")); assertEquals("https://github.com", cd.getString("origin"))
        assertEquals(WebAuthn.b64url(challenge), cd.getString("challenge"))
        assertEquals(0x1D, a.authenticatorData[32].toInt()) // presente, verificado, sincronizável
    }

    @Test
    fun passkeyCriadaNoCelularVoltaDoCofreEFunciona() {
        val v = vault()
        val att = WebAuthn.makeAttestation("exemplo.com", "https://exemplo.com", challenge, true)
        val ad = att.authenticatorData
        assertEquals(0x5D, ad[32].toInt()) // + dados da chave nova
        assertArrayEquals(att.credentialId, ad.copyOfRange(55, 71))
        val pk = NewPasskey(WebAuthn.credentialIdStored(att.credentialId), att.privateKeyPkcs8, "exemplo.com", "Exemplo",
            "u1".toByteArray(), "eu", "Eu", true)
        val created = v.newPasskeyLoginRequest("exemplo.com", "https://exemplo.com", pk, "2026-12-29T00:00:00Z").put("id", "novo").put("type", 1)
        val sync = JSONObject(d.getJSONObject("sync").toString())
        sync.getJSONArray("Ciphers").put(created)
        val m = d.getJSONObject("masterKey")
        val again = UnlockedVault.open(sync, VaultCrypto.masterKey(m.getString("password"), m.getString("email"), VaultCrypto.Kdf.Pbkdf2(5000)))
        val c = WebAuthn.candidatesFor(again.logins, "exemplo.com", emptyList()).single()
        val (key, handle) = again.passkeySecret(c.itemId, c.passkey.credentialId)!!
        assertArrayEquals("u1".toByteArray(), handle)
        val a = WebAuthn.makeAssertion(key, att.credentialId, handle, "exemplo.com", "https://exemplo.com", challenge, 0, true)
        assertTrue(verifies(att.publicKeySpki, a))
        assertTrue(WebAuthn.alreadyRegistered(again.logins, "exemplo.com", listOf(att.credentialId)))
        assertFalse(WebAuthn.alreadyRegistered(again.logins, "outro.com", listOf(att.credentialId)))

        // Pôr numa conta existente troca só a passkey; o contador sobe sem mexer no resto.
        val upd = again.passkeyUpdateRequest("a", pk, "2026-12-29T00:00:00Z")!!
        assertEquals(1, upd.getJSONObject("login").getJSONArray("fido2Credentials").length())
        assertEquals(sync.getJSONArray("Ciphers").getJSONObject(0).getJSONObject("login").getString("password"), upd.getJSONObject("login").getString("password"))
        assertNotNull(again.passkeyCounterRequest("novo", c.passkey.credentialId, 5))
    }

    @Test
    fun dominiosComoNoComputador() {
        val cases = d.getJSONArray("rpIds")
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val rp = c.opt("rpId").takeIf { it != JSONObject.NULL } as String?
            assertEquals("${c.getString("origin")} $rp", c.opt("expected").takeIf { it != JSONObject.NULL }, WebAuthn.effectiveRpId(c.getString("origin"), rp))
        }
    }

    @Test
    fun pedidoDaPaginaEConferido() {
        val ch = WebAuthn.b64url(challenge)
        val get = WebAuthn.parseRequest("""{"id":3,"kind":"get","rpId":"github.com","challenge":"$ch","allow":[],"conditional":true}""") as WebAuthn.Get
        assertEquals(3, get.id); assertTrue(get.conditional)
        val create = WebAuthn.parseRequest(JSONObject().put("id", 4).put("kind", "create").put("rpId", "github.com").put("rpName", "GitHub")
            .put("userId", WebAuthn.b64url("u".toByteArray())).put("userName", "ana").put("challenge", ch).put("algs", JSONArray().put(-7).put(-257))
            .put("exclude", JSONArray()).put("residentKey", true).toString()) as WebAuthn.Create
        assertEquals(listOf(-7, -257), create.algs)
        // Desafio curto, id não inteiro, tipo desconhecido, lixo: recusados.
        assertNull(WebAuthn.parseRequest("""{"id":1,"kind":"get","challenge":"AAAA"}"""))
        assertNull(WebAuthn.parseRequest("""{"id":1.5,"kind":"get","challenge":"$ch"}"""))
        assertNull(WebAuthn.parseRequest("""{"id":1,"kind":"x","challenge":"$ch"}"""))
        assertNull(WebAuthn.parseRequest("""{"id":1,"kind":"get","challenge":"$ch","allow":["a+b"]}"""))
        assertNull(WebAuthn.parseRequest("não é json"))
        assertTrue(WebAuthn.acceptsEs256(emptyList())); assertFalse(WebAuthn.acceptsEs256(listOf(-257)))
        assertEquals("6443537b-15fe-8a8a-d122-44895075f4f5", WebAuthn.credentialIdStored(WebAuthn.credentialIdBytes("6443537b-15fe-8a8a-d122-44895075f4f5")))
    }
}
