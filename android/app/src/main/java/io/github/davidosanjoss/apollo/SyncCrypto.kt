package io.github.davidosanjoss.apollo

import java.io.ByteArrayOutputStream
import java.security.SecureRandom
import java.text.Normalizer
import java.util.Base64
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import org.json.JSONObject

/**
 * Cifra do arquivo sincronizado, igual à do computador (src/main/sync/crypto.ts):
 * scrypt (N=2^15, r=8, p=1) da senha em NFC → chave de 32 bytes; AES-256-GCM sobre o JSON
 * em gzip; envelope {"apollo-sync":1, salt, iv, tag, data} em base64.
 */
object SyncCrypto {
    class WrongPassphrase : Exception("A senha de sincronização não confere com a usada nos outros aparelhos.")

    private const val N = 1 shl 15
    private const val R = 8
    private const val P = 1
    private val random = SecureRandom()
    private var cache: Triple<String, String, ByteArray>? = null

    fun deriveKey(passphrase: String, salt: ByteArray): ByteArray {
        val s64 = Base64.getEncoder().encodeToString(salt)
        cache?.let { (s, p, k) -> if (s == s64 && p == passphrase) return k }
        val key = scrypt(Normalizer.normalize(passphrase, Normalizer.Form.NFC).toByteArray(Charsets.UTF_8), salt, N, R, P, 32)
        cache = Triple(s64, passphrase, key)
        return key
    }

    /** `salt` do arquivo que já está na nuvem, para os outros aparelhos continuarem abrindo. */
    fun seal(json: String, passphrase: String, salt: ByteArray = ByteArray(16).also { random.nextBytes(it) }): ByteArray {
        val key = deriveKey(passphrase, salt)
        val iv = ByteArray(12).also { random.nextBytes(it) }
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, iv))
        val out = c.doFinal(gzip(json.toByteArray(Charsets.UTF_8)))
        val data = out.copyOfRange(0, out.size - 16)
        val tag = out.copyOfRange(out.size - 16, out.size)
        val b = Base64.getEncoder()
        return JSONObject().apply {
            put("apollo-sync", 1); put("salt", b.encodeToString(salt)); put("iv", b.encodeToString(iv))
            put("tag", b.encodeToString(tag)); put("data", b.encodeToString(data))
        }.toString().toByteArray(Charsets.UTF_8)
    }

    private fun envelope(bytes: ByteArray): JSONObject {
        val env = JSONObject(String(bytes, Charsets.UTF_8))
        if (env.optInt("apollo-sync") != 1) throw IllegalStateException("arquivo de sincronização desconhecido")
        return env
    }

    fun salt(bytes: ByteArray): ByteArray = Base64.getDecoder().decode(envelope(bytes).getString("salt"))

    /** JSON decifrado. Senha errada (ou arquivo adulterado): [WrongPassphrase]. */
    fun open(bytes: ByteArray, passphrase: String): String {
        val env = envelope(bytes)
        val d = Base64.getDecoder()
        val key = deriveKey(passphrase, d.decode(env.getString("salt")))
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, d.decode(env.getString("iv"))))
        val plain = try { c.doFinal(d.decode(env.getString("data")) + d.decode(env.getString("tag"))) } catch (e: javax.crypto.AEADBadTagException) { throw WrongPassphrase() }
        return String(GZIPInputStream(plain.inputStream()).use { it.readBytes() }, Charsets.UTF_8)
    }

    private fun gzip(b: ByteArray): ByteArray = ByteArrayOutputStream().also { o -> GZIPOutputStream(o).use { it.write(b) } }.toByteArray()

    // ------------------------------------------------------------ scrypt (RFC 7914)

    fun scrypt(pass: ByteArray, salt: ByteArray, n: Int, r: Int, p: Int, dkLen: Int): ByteArray {
        require(n > 1 && n and (n - 1) == 0) { "N precisa ser potência de 2" }
        val b = pbkdf2(pass, salt, p * 128 * r)
        val x = IntArray(32 * r)
        val v = IntArray(32 * r * n)
        val y = IntArray(32 * r)
        for (i in 0 until p) {
            val off = i * 128 * r
            for (k in 0 until 32 * r) x[k] = le(b, off + k * 4)
            for (k in 0 until n) { System.arraycopy(x, 0, v, k * 32 * r, 32 * r); blockMix(x, y, r) }
            for (k in 0 until n) {
                val j = x[(2 * r - 1) * 16] and (n - 1)
                for (m in 0 until 32 * r) x[m] = x[m] xor v[j * 32 * r + m]
                blockMix(x, y, r)
            }
            for (k in 0 until 32 * r) putLe(b, off + k * 4, x[k])
        }
        return pbkdf2(pass, b, dkLen)
    }

    private fun le(b: ByteArray, o: Int) =
        (b[o].toInt() and 0xff) or ((b[o + 1].toInt() and 0xff) shl 8) or ((b[o + 2].toInt() and 0xff) shl 16) or ((b[o + 3].toInt() and 0xff) shl 24)

    private fun putLe(b: ByteArray, o: Int, v: Int) {
        b[o] = v.toByte(); b[o + 1] = (v ushr 8).toByte(); b[o + 2] = (v ushr 16).toByte(); b[o + 3] = (v ushr 24).toByte()
    }

    /** PBKDF2-HMAC-SHA256 com 1 iteração (o que o scrypt usa). */
    private fun pbkdf2(pass: ByteArray, salt: ByteArray, len: Int): ByteArray {
        val mac = Mac.getInstance("HmacSHA256").apply { init(if (pass.isEmpty()) EmptyKey else SecretKeySpec(pass, "HmacSHA256")) }
        val out = ByteArray(len)
        var i = 1
        var pos = 0
        while (pos < len) {
            mac.update(salt)
            mac.update(byteArrayOf((i ushr 24).toByte(), (i ushr 16).toByte(), (i ushr 8).toByte(), i.toByte()))
            val t = mac.doFinal()
            val n = minOf(t.size, len - pos)
            System.arraycopy(t, 0, out, pos, n)
            pos += n; i++
        }
        return out
    }

    /** Senha vazia: SecretKeySpec não aceita chave de 0 bytes. */
    private object EmptyKey : javax.crypto.SecretKey {
        private fun readResolve(): Any = EmptyKey
        override fun getAlgorithm() = "HmacSHA256"
        override fun getFormat() = "RAW"
        override fun getEncoded() = ByteArray(0)
    }

    private fun blockMix(b: IntArray, y: IntArray, r: Int) {
        val x = IntArray(16)
        System.arraycopy(b, (2 * r - 1) * 16, x, 0, 16)
        for (i in 0 until 2 * r) {
            for (k in 0 until 16) x[k] = x[k] xor b[i * 16 + k]
            salsa8(x)
            System.arraycopy(x, 0, y, i * 16, 16)
        }
        for (i in 0 until r) System.arraycopy(y, (2 * i) * 16, b, i * 16, 16)
        for (i in 0 until r) System.arraycopy(y, (2 * i + 1) * 16, b, (r + i) * 16, 16)
    }

    private fun salsa8(b: IntArray) {
        val x = b.copyOf()
        fun rot(a: Int, n: Int) = (a shl n) or (a ushr (32 - n))
        repeat(4) {
            x[4] = x[4] xor rot(x[0] + x[12], 7); x[8] = x[8] xor rot(x[4] + x[0], 9)
            x[12] = x[12] xor rot(x[8] + x[4], 13); x[0] = x[0] xor rot(x[12] + x[8], 18)
            x[9] = x[9] xor rot(x[5] + x[1], 7); x[13] = x[13] xor rot(x[9] + x[5], 9)
            x[1] = x[1] xor rot(x[13] + x[9], 13); x[5] = x[5] xor rot(x[1] + x[13], 18)
            x[14] = x[14] xor rot(x[10] + x[6], 7); x[2] = x[2] xor rot(x[14] + x[10], 9)
            x[6] = x[6] xor rot(x[2] + x[14], 13); x[10] = x[10] xor rot(x[6] + x[2], 18)
            x[3] = x[3] xor rot(x[15] + x[11], 7); x[7] = x[7] xor rot(x[3] + x[15], 9)
            x[11] = x[11] xor rot(x[7] + x[3], 13); x[15] = x[15] xor rot(x[11] + x[7], 18)
            x[1] = x[1] xor rot(x[0] + x[3], 7); x[2] = x[2] xor rot(x[1] + x[0], 9)
            x[3] = x[3] xor rot(x[2] + x[1], 13); x[0] = x[0] xor rot(x[3] + x[2], 18)
            x[6] = x[6] xor rot(x[5] + x[4], 7); x[7] = x[7] xor rot(x[6] + x[5], 9)
            x[4] = x[4] xor rot(x[7] + x[6], 13); x[5] = x[5] xor rot(x[4] + x[7], 18)
            x[11] = x[11] xor rot(x[10] + x[9], 7); x[8] = x[8] xor rot(x[11] + x[10], 9)
            x[9] = x[9] xor rot(x[8] + x[11], 13); x[10] = x[10] xor rot(x[9] + x[8], 18)
            x[12] = x[12] xor rot(x[15] + x[14], 7); x[13] = x[13] xor rot(x[12] + x[15], 9)
            x[14] = x[14] xor rot(x[13] + x[12], 13); x[15] = x[15] xor rot(x[14] + x[13], 18)
        }
        for (i in 0 until 16) b[i] += x[i]
    }
}
