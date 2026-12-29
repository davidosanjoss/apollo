package io.github.davidosanjoss.apollo

import java.security.KeyFactory
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.spec.MGF1ParameterSpec
import java.security.spec.PKCS8EncodedKeySpec
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.OAEPParameterSpec
import javax.crypto.spec.PSource
import javax.crypto.spec.SecretKeySpec

/**
 * Criptografia do Bitwarden, igual à do computador (src/main/vault/crypto.ts):
 *   chave mestra  = PBKDF2-SHA256(senha, e-mail) ou Argon2id(senha, SHA256(e-mail))
 *   chave esticada = HKDF-Expand(chave mestra, "enc") ‖ HKDF-Expand(chave mestra, "mac")
 *   EncString "2.iv|dados|mac" = AES-256-CBC + HMAC-SHA256(iv‖dados)
 *   "4.dados" / "3.dados" = RSA-OAEP (SHA-1 / SHA-256), para chaves de organização
 * A senha mestra nunca sai do celular.
 */
object VaultCrypto {
    sealed class Kdf {
        data class Pbkdf2(val iterations: Int) : Kdf()
        data class Argon2id(val iterations: Int, val memoryMiB: Int, val parallelism: Int) : Kdf()
    }

    /** Chave simétrica: 32 bytes para cifrar + 32 para autenticar. */
    class SymKey(val enc: ByteArray, val mac: ByteArray?) {
        fun wipe() { enc.fill(0); mac?.fill(0) }
    }

    class Error(message: String) : Exception(message)

    private val random = SecureRandom()

    fun masterKey(password: String, email: String, kdf: Kdf): ByteArray {
        val salt = email.trim().lowercase().toByteArray(Charsets.UTF_8)
        val pass = password.toByteArray(Charsets.UTF_8)
        return when (kdf) {
            is Kdf.Pbkdf2 -> {
                if (kdf.iterations < 5000) throw Error("KDF fraco demais (PBKDF2 < 5000 iterações)")
                pbkdf2(pass, salt, kdf.iterations, 32)
            }
            is Kdf.Argon2id -> {
                if (kdf.iterations < 2 || kdf.memoryMiB < 15 || kdf.parallelism < 1) throw Error("parâmetros Argon2id fracos demais")
                Argon2.argon2id(pass, MessageDigest.getInstance("SHA-256").digest(salt), kdf.iterations, kdf.memoryMiB * 1024, kdf.parallelism, 32)
            }
        }.also { pass.fill(0) }
    }

    fun pbkdf2(pass: ByteArray, salt: ByteArray, iterations: Int, len: Int): ByteArray {
        val mac = Mac.getInstance("HmacSHA256").apply { init(SecretKeySpec(if (pass.isEmpty()) ByteArray(1) else pass, "HmacSHA256")) }
        require(pass.isNotEmpty()) { "senha vazia" }
        val out = ByteArray(len)
        var block = 1
        var pos = 0
        while (pos < len) {
            mac.update(salt)
            var u = mac.doFinal(byteArrayOf((block ushr 24).toByte(), (block ushr 16).toByte(), (block ushr 8).toByte(), block.toByte()))
            val t = u.copyOf()
            for (i in 1 until iterations) {
                u = mac.doFinal(u)
                for (k in t.indices) t[k] = (t[k].toInt() xor u[k].toInt()).toByte()
            }
            val n = minOf(t.size, len - pos)
            System.arraycopy(t, 0, out, pos, n)
            pos += n; block++
        }
        return out
    }

    /** HKDF-Expand (RFC 5869) sem a etapa Extract, como o Bitwarden usa. */
    fun hkdfExpand(prk: ByteArray, info: String, length: Int): ByteArray {
        val mac = Mac.getInstance("HmacSHA256").apply { init(SecretKeySpec(prk, "HmacSHA256")) }
        val out = ByteArray(length)
        var prev = ByteArray(0)
        var pos = 0
        var i = 1
        while (pos < length) {
            mac.update(prev); mac.update(info.toByteArray(Charsets.UTF_8)); mac.update(i.toByte())
            prev = mac.doFinal()
            val n = minOf(prev.size, length - pos)
            System.arraycopy(prev, 0, out, pos, n)
            pos += n; i++
        }
        return out
    }

    fun stretch(masterKey: ByteArray) = SymKey(hkdfExpand(masterKey, "enc", 32), hkdfExpand(masterKey, "mac", 32))

    /** Chave de 64 bytes (cifra ‖ MAC) ou 32 (antiga, sem MAC). */
    fun symKeyFrom(raw: ByteArray): SymKey = when (raw.size) {
        64 -> SymKey(raw.copyOfRange(0, 32), raw.copyOfRange(32, 64))
        32 -> SymKey(raw.copyOf(), null)
        else -> throw Error("chave com tamanho inesperado (${raw.size})")
    }

    private val b64 = Base64.getDecoder()
    private fun enc64(b: ByteArray) = Base64.getEncoder().encodeToString(b)

    private class EncString(val type: Int, val iv: ByteArray?, val data: ByteArray, val mac: ByteArray?)

    private fun parse(s: String): EncString {
        val dot = s.indexOf('.')
        if (dot < 1) throw Error("EncString sem tipo")
        val type = s.substring(0, dot).toIntOrNull() ?: throw Error("EncString sem tipo")
        val parts = s.substring(dot + 1).split('|').map { b64.decode(it) }
        return when {
            type == 0 && parts.size == 2 -> EncString(type, parts[0], parts[1], null)
            type == 2 && parts.size == 3 -> EncString(type, parts[0], parts[1], parts[2])
            (type == 3 || type == 4) && parts.size == 1 -> EncString(type, null, parts[0], null)
            (type == 5 || type == 6) && parts.size == 2 -> EncString(type, null, parts[0], parts[1])
            else -> throw Error("EncString inválida (tipo $type)")
        }
    }

    fun decrypt(s: String, key: SymKey): ByteArray {
        val e = parse(s)
        if (e.type == 2) {
            val mk = key.mac ?: throw Error("chave sem MAC para EncString autenticada")
            val mac = Mac.getInstance("HmacSHA256").apply { init(SecretKeySpec(mk, "HmacSHA256")); update(e.iv); update(e.data) }.doFinal()
            if (!MessageDigest.isEqual(mac, e.mac)) throw Error("MAC inválido (chave errada ou dado adulterado)")
        } else if (e.type != 0) throw Error("tipo de EncString não simétrico: ${e.type}")
        return try {
            Cipher.getInstance("AES/CBC/PKCS5Padding").apply { init(Cipher.DECRYPT_MODE, SecretKeySpec(key.enc, "AES"), IvParameterSpec(e.iv)) }.doFinal(e.data)
        } catch (x: Exception) { throw Error("falha ao decifrar") }
    }

    fun decryptString(s: String, key: SymKey) = String(decrypt(s, key), Charsets.UTF_8)

    fun encrypt(plain: ByteArray, key: SymKey): String {
        val mk = key.mac ?: throw Error("cifrar exige chave com MAC")
        val iv = ByteArray(16).also { random.nextBytes(it) }
        val data = Cipher.getInstance("AES/CBC/PKCS5Padding").apply { init(Cipher.ENCRYPT_MODE, SecretKeySpec(key.enc, "AES"), IvParameterSpec(iv)) }.doFinal(plain)
        val mac = Mac.getInstance("HmacSHA256").apply { init(SecretKeySpec(mk, "HmacSHA256")); update(iv); update(data) }.doFinal()
        return "2.${enc64(iv)}|${enc64(data)}|${enc64(mac)}"
    }

    fun encrypt(plain: String, key: SymKey) = encrypt(plain.toByteArray(Charsets.UTF_8), key)

    /** RSA-OAEP com a chave privada do usuário (PKCS#8): chaves de organização. */
    fun rsaDecrypt(s: String, privateKeyDer: ByteArray): ByteArray {
        val e = parse(s)
        val hash = when (e.type) { 3, 5 -> "SHA-256"; 4, 6 -> "SHA-1"; else -> throw Error("tipo de EncString não RSA: ${e.type}") }
        return try {
            val key = KeyFactory.getInstance("RSA").generatePrivate(PKCS8EncodedKeySpec(privateKeyDer))
            val mgf = if (hash == "SHA-256") MGF1ParameterSpec.SHA256 else MGF1ParameterSpec.SHA1
            Cipher.getInstance("RSA/ECB/OAEPPadding").apply {
                init(Cipher.DECRYPT_MODE, key, OAEPParameterSpec(hash, "MGF1", mgf, PSource.PSpecified.DEFAULT))
            }.doFinal(e.data)
        } catch (x: Exception) { throw Error("falha ao decifrar com RSA") }
    }

    fun randomBytes(n: Int) = ByteArray(n).also { random.nextBytes(it) }

    /** SHA-256 da URL em base64 ("uriChecksum": detecta URL adulterada). */
    fun uriChecksum(uri: String): String = enc64(MessageDigest.getInstance("SHA-256").digest(uri.toByteArray(Charsets.UTF_8)))
}
