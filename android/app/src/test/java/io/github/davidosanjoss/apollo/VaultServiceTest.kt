package io.github.davidosanjoss.apollo

import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/** Serviço do cofre contra um servidor Bitwarden falso que serve a conta de tests/fixtures/vault-cases.json. */
class VaultServiceTest {
    private val d = JSONObject(generateSequence(File("").absoluteFile) { it.parentFile }
        .map { File(it, "tests/fixtures/vault-cases.json") }.first { it.exists() }.readText())
    private val password = d.getJSONObject("masterKey").getString("password")

    private inner class Server : SyncCloud.Http {
        var online = true
        var sync = JSONObject(d.getJSONObject("sync").toString())
        val requests = mutableListOf<String>()
        override fun send(method: String, url: String, headers: Map<String, String>, body: ByteArray?): SyncCloud.Response {
            if (!online) throw java.io.IOException("offline")
            requests += "$method $url"
            assertEquals(VaultApi.CLIENT_VERSION, headers["bitwarden-client-version"])
            fun ok(j: JSONObject) = SyncCloud.Response(200, j.toString().toByteArray())
            return when {
                url.endsWith("/identity/connect/token") -> {
                    val form = String(body!!)
                    if (!form.contains("client_secret=segredo")) SyncCloud.Response(400, """{"error":"invalid_client"}""".toByteArray())
                    else ok(JSONObject().put("access_token", "tok").put("Kdf", 0).put("KdfIterations", 5000))
                }
                url.contains("/api/sync") -> { assertEquals("Bearer tok", headers["authorization"]); ok(sync) }
                method == "POST" && url.endsWith("/api/ciphers") -> {
                    sync.getJSONArray("Ciphers").put(JSONObject(String(body!!)).put("id", "novo")); ok(JSONObject())
                }
                method == "PUT" -> {
                    val id = url.substringAfterLast('/')
                    val arr = sync.getJSONArray("Ciphers")
                    val next = JSONArray()
                    for (i in 0 until arr.length()) next.put(if (arr.getJSONObject(i).getString("id") == id) JSONObject(String(body!!)).put("id", id) else arr.get(i))
                    sync.put("Ciphers", next); ok(JSONObject())
                }
                else -> SyncCloud.Response(404, ByteArray(0))
            }
        }
    }

    private class MemStorage : VaultService.Storage {
        override var account: String? = null
        val secrets = mutableMapOf<String, String>()
        override fun getSecret(name: String) = secrets[name]
        override fun setSecret(name: String, value: String?) { if (value == null) secrets.remove(name) else secrets[name] = value }
    }

    /** No aparelho é o Keystore; aqui, só marca o que foi cifrado. */
    private object FakeBox : VaultService.Box {
        override fun encrypt(plain: ByteArray) = "box:" + java.util.Base64.getEncoder().encodeToString(plain)
        override fun decrypt(raw: String) = java.util.Base64.getDecoder().decode(raw.removePrefix("box:"))
    }

    private var clock = 1_000_000L
    private val server = Server()
    private val storage = MemStorage()
    private fun service() = VaultService(storage, FakeBox, { s, id -> VaultApi(s, server, id, "Apollo (teste)") }, { "aparelho-1" }, { clock })

    @Test
    fun conectaBloqueiaEDesbloqueiaSemInternet() {
        val s = service()
        s.connect("https://cofre.exemplo", "user.abc", "segredo", password)
        assertEquals(VaultService.Status.UNLOCKED, s.status)
        assertEquals(d.getJSONArray("logins").length(), s.vault!!.logins.size)
        assertFalse(storage.account!!.contains("segredo"))
        assertTrue(storage.secrets.values.all { it.startsWith("box:") })

        s.lock()
        assertEquals(VaultService.Status.LOCKED, s.status)
        // App reaberto e sem internet: a cópia cifrada basta.
        server.online = false
        val again = service()
        assertEquals(VaultService.Status.LOCKED, again.status)
        assertThrows(VaultCrypto.Error::class.java) { again.unlock("errada") }
        again.unlock(password)
        assertEquals("senha-wiki", again.vault!!.password("a"))
    }

    @Test
    fun chaveOuSenhaErradaNaoSalvaNada() {
        val s = service()
        val e = assertThrows(BitwardenError::class.java) { s.connect("https://cofre.exemplo", "user.abc", "outro", password) }
        assertEquals("invalid-credentials", e.code)
        assertThrows(VaultCrypto.Error::class.java) { s.connect("https://cofre.exemplo", "user.abc", "segredo", "errada") }
        assertNull(storage.account); assertTrue(storage.secrets.isEmpty())
        assertEquals(VaultService.Status.DISCONNECTED, s.status)
        assertThrows(BitwardenError::class.java) { s.connect("http://cofre.exemplo", "user.abc", "segredo", password) }
    }

    @Test
    fun salvaETrocaSenhaNoServidor() {
        val s = service()
        s.connect("https://cofre.exemplo", "user.abc", "segredo", password)
        s.saveLogin(NewLogin("novo.com", "eu", "s3nha", "https://novo.com/"))
        assertEquals("s3nha", s.vault!!.password("novo"))
        s.updatePassword("a", "trocada")
        assertEquals("trocada", s.vault!!.password("a"))
        assertTrue(server.requests.contains("PUT https://cofre.exemplo/api/ciphers/a"))
    }

    @Test
    fun bloqueiaDepoisDeParadoEDesconectaApaga() {
        val s = service()
        s.connect("https://cofre.exemplo", "user.abc", "segredo", password)
        s.setLockAfter(5)
        clock += 4 * 60_000; assertFalse(s.checkIdle())
        s.touch()
        clock += 4 * 60_000; assertFalse(s.checkIdle())
        clock += 2 * 60_000; assertTrue(s.checkIdle())
        assertEquals(VaultService.Status.LOCKED, s.status)
        s.setLockAfter(7) // fora das opções: ignorado
        assertEquals(5, s.account!!.lockAfterMin)
        s.disconnect()
        assertEquals(VaultService.Status.DISCONNECTED, s.status)
        assertNull(storage.account); assertTrue(storage.secrets.isEmpty())
    }
}
