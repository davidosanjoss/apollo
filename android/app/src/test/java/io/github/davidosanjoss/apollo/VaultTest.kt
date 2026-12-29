package io.github.davidosanjoss.apollo

import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/** Bitwarden no celular contra os casos gerados pelo código do computador (tests/fixtures/vault-cases.json). */
class VaultTest {
    private val d = JSONObject(generateSequence(File("").absoluteFile) { it.parentFile }
        .map { File(it, "tests/fixtures/vault-cases.json") }.first { it.exists() }.readText())

    private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }
    private fun bytes(n: Int, v: Int) = ByteArray(n) { v.toByte() }
    private fun masterKey() = d.getJSONObject("masterKey").let { m ->
        VaultCrypto.masterKey(m.getString("password"), m.getString("email"), VaultCrypto.Kdf.Pbkdf2(5000))
    }

    @Test
    fun argon2idDaRfc9106() {
        val tag = Argon2.argon2id(bytes(32, 1), bytes(16, 2), 3, 32, 4, 32, secret = bytes(8, 3), ad = bytes(12, 4))
        assertEquals("0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659", hex(tag))
    }

    @Test
    fun chaveMestraIgualAoComputador() {
        val a = d.getJSONObject("argon2")
        assertEquals(a.getString("hex"), hex(Argon2.argon2id(a.getString("password").toByteArray(), a.getString("salt").toByteArray(),
            a.getInt("iterations"), a.getInt("memoryKiB"), a.getInt("parallelism"), a.getInt("length"))))
        val m = d.getJSONObject("masterKey")
        val k = m.getJSONObject("argon2id").getJSONObject("kdf")
        assertEquals(m.getJSONObject("argon2id").getString("hex"),
            hex(VaultCrypto.masterKey(m.getString("password"), m.getString("email"), VaultCrypto.Kdf.Argon2id(k.getInt("iterations"), k.getInt("memory"), k.getInt("parallelism")))))
        assertEquals(m.getJSONObject("pbkdf2").getString("hex"), hex(masterKey()))
        assertThrows(VaultCrypto.Error::class.java) { VaultCrypto.masterKey("x", "y", VaultCrypto.Kdf.Pbkdf2(1000)) }
    }

    @Test
    fun abreOCofreComoOComputador() {
        val v = UnlockedVault.open(d.getJSONObject("sync"), masterKey())
        val expected = d.getJSONArray("logins")
        assertEquals(expected.length(), v.logins.size)
        assertEquals(d.getInt("skipped"), v.skipped)
        for (i in 0 until expected.length()) {
            val e = expected.getJSONObject(i)
            val l = v.logins[i]
            assertEquals(e.getString("id"), l.id)
            assertEquals(e.getString("name"), l.name)
            assertEquals(e.optString("username"), l.username)
            assertEquals(e.getBoolean("hasTotp"), l.hasTotp)
            assertEquals(e.opt("organizationId").takeIf { it != JSONObject.NULL }, l.organizationId)
            assertEquals(e.getJSONArray("uris").length(), l.uris.size) // URL com checksum errado fica de fora
            assertEquals(e.opt("password").takeIf { it != JSONObject.NULL }, v.password(l.id))
            val pks = e.getJSONArray("passkeys")
            assertEquals(pks.length(), l.passkeys.size)
            for (k in 0 until pks.length()) pks.getJSONObject(k).let { pk ->
                assertEquals(VaultPasskey(pk.getString("credentialId"), pk.getString("rpId"), pk.optString("userName"), pk.optString("userDisplayName"),
                    pk.getBoolean("discoverable"), pk.getLong("counter")), l.passkeys[k])
            }
        }
        assertEquals("JBSWY3DPEHPK3PXP", v.totpSecret("a"))
    }

    @Test
    fun senhaMestraErradaNaoAbre() {
        val m = d.getJSONObject("masterKey")
        val wrong = VaultCrypto.masterKey("outra", m.getString("email"), VaultCrypto.Kdf.Pbkdf2(5000))
        val e = assertThrows(VaultCrypto.Error::class.java) { UnlockedVault.open(d.getJSONObject("sync"), wrong) }
        assertEquals("senha mestra incorreta", e.message)
    }

    @Test
    fun loginsDoSiteESalvarComoOComputador() {
        val v = UnlockedVault.open(d.getJSONObject("sync"), masterKey())
        val matches = d.getJSONArray("matches")
        for (i in 0 until matches.length()) {
            val m = matches.getJSONObject(i)
            val ids = m.getJSONArray("ids").let { a -> (0 until a.length()).map { a.getString(it) } }
            assertEquals(m.getString("url"), ids, VaultMatch.loginsFor(v.logins, m.getString("url")).map { it.id })
        }
        val saves = d.getJSONArray("saves")
        for (i in 0 until saves.length()) {
            val s = saves.getJSONObject(i)
            val got = VaultSave.decide(v.logins, { v.password(it) }, s.getString("url"), s.opt("username").takeIf { it != JSONObject.NULL } as String?, s.getString("password"))
            val want = s.opt("decision").takeIf { it != JSONObject.NULL } as JSONObject?
            when (want?.getString("mode")) {
                null -> assertNull(got)
                "save" -> assertEquals(VaultSave.Decision.Save, got)
                else -> assertEquals(VaultSave.Decision.Update(want.getString("itemId")), got)
            }
        }
    }

    @Test
    fun codigoDeVerificacaoIgualAoComputador() {
        val t = d.getJSONObject("totp")
        assertEquals(t.getString("code"), Totp.code(Totp.parse(t.getString("secret")), t.getLong("now")).first)
        assertEquals(t.getString("code2"), Totp.code(Totp.parse(t.getString("otpauth")), t.getLong("now")).first)
    }

    @Test
    fun loginNovoEAtualizacaoAbremDeNovo() {
        val sync = d.getJSONObject("sync")
        val v = UnlockedVault.open(sync, masterKey())
        val created = v.newLoginRequest(NewLogin("novo.com", "eu", "s3nha", "https://novo.com/entrar")).put("id", "novo")
        val updated = v.passwordUpdateRequest("a", "trocada", "2026-12-29T00:00:00Z")!!.put("id", "a")
        // Nada além da senha muda: nota e nome seguem cifrados como vieram.
        val original = sync.getJSONArray("Ciphers").getJSONObject(0)
        assertEquals(original.getString("notes"), updated.getString("notes"))
        assertEquals(original.getJSONObject("login").getString("password"), updated.getJSONArray("passwordHistory").getJSONObject(0).getString("password"))
        val ciphers = JSONArray().put(updated).put(created)
        val again = UnlockedVault.open(JSONObject(sync.toString()).put("Ciphers", ciphers), masterKey())
        assertEquals("trocada", again.password("a"))
        assertEquals("ana@exemplo.com", again.logins.first { it.id == "a" }.username)
        val n = again.logins.first { it.id == "novo" }
        assertEquals("eu", n.username); assertEquals("s3nha", again.password("novo"))
        assertEquals(listOf(VaultUri("https://novo.com/entrar", null)), n.uris)
    }

    @Test
    fun geradorTemUmDeCadaESemAmbiguos() {
        repeat(50) {
            val p = PasswordGenerator.generate()
            assertEquals(20, p.length)
            assertTrue(p.any { it.isUpperCase() } && p.any { it.isLowerCase() } && p.any { it.isDigit() } && p.any { !it.isLetterOrDigit() })
            assertTrue(p.none { it in "0O1lI" })
        }
        assertNotEquals(PasswordGenerator.generate(), PasswordGenerator.generate())
    }
}
