package io.github.davidosanjoss.apollo

import java.io.File
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class SyncCryptoTest {
    private fun fixture(name: String) = generateSequence(File("").absoluteFile) { it.parentFile }
        .map { File(it, "tests/fixtures/$name") }.first { it.exists() }.readText()

    private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }

    @Test
    fun scryptConfereComARfc7914() {
        // Vetor 2 da RFC 7914 (N=1024, r=8, p=16).
        val k = SyncCrypto.scrypt("password".toByteArray(), "NaCl".toByteArray(), 1024, 8, 16, 64)
        assertEquals("fdbabe1c9d3472007856e7190d01e9fe7c6ad7cbc8237830e77376634b3731622eaf30d92e22a3886ff109279d9830dac727afb94a83ee6d8360cbdfa2cc0640", hex(k))
        // Vetor 1: senha e sal vazios.
        val k0 = SyncCrypto.scrypt(ByteArray(0), ByteArray(0), 16, 1, 1, 64)
        assertEquals("77d6576238657b203b19ca42c18a0497f16b4844e3074ae8dfdffa3fede21442fcd0069ded0948f8326a753a0fc81f17e8d3e0fb2e0d3628cf35e20c38d18906", hex(k0))
    }

    /** Arquivo cifrado pelo computador (src/main/sync/crypto.ts): o celular abre igual. */
    @Test
    fun abreOArquivoDoComputador() {
        val c = JSONObject(fixture("sync-crypto.json"))
        val salt = java.util.Base64.getDecoder().decode(c.getString("salt"))
        assertEquals(c.getString("key"), hex(SyncCrypto.deriveKey(c.getString("passphrase"), salt)))
        val opened = SyncMerge.parse(JSONObject(SyncCrypto.open(c.getString("envelope").toByteArray(), c.getString("passphrase"))))
        assertEquals(SyncMerge.parse(c.getJSONObject("value")), opened)
        assertThrows(SyncCrypto.WrongPassphrase::class.java) { SyncCrypto.open(c.getString("envelope").toByteArray(), "outra senha") }
    }

    @Test
    fun cifraEAbreComOMesmoSal() {
        val c = JSONObject(fixture("sync-crypto.json"))
        val original = c.getString("envelope").toByteArray()
        val sealed = SyncCrypto.seal("""{"v":1,"x":"ação"}""", c.getString("passphrase"), SyncCrypto.salt(original))
        assertEquals(c.getString("salt"), JSONObject(String(sealed)).getString("salt"))
        assertEquals("""{"v":1,"x":"ação"}""", SyncCrypto.open(sealed, c.getString("passphrase")))
    }
}
