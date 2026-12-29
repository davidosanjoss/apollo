package io.github.davidosanjoss.apollo

/**
 * Argon2id (RFC 9106, versão 0x13), para a chave mestra do Bitwarden. O Android não tem
 * Argon2 pronto; esta versão segue a referência e é testada com o vetor da RFC e com
 * valores gerados pelo computador (hash-wasm).
 */
object Argon2 {
    private const val BLOCK = 128 // palavras de 64 bits (1 KiB)
    private val ROWS = Array(8) { row -> IntArray(16) { row * 16 + it } }
    private val COLS = Array(8) { col -> IntArray(16) { (it / 2) * 16 + col * 2 + (it % 2) } }
    private val scratch = ThreadLocal.withInitial { LongArray(BLOCK) }

    fun argon2id(
        password: ByteArray, salt: ByteArray, iterations: Int, memoryKiB: Int, parallelism: Int, length: Int,
        secret: ByteArray = ByteArray(0), ad: ByteArray = ByteArray(0),
    ): ByteArray {
        require(parallelism >= 1 && iterations >= 1 && memoryKiB >= 8 * parallelism && length >= 4)
        val h0 = Blake2b(64).apply {
            for (v in intArrayOf(parallelism, length, memoryKiB, iterations, 0x13, 2)) le32(v)
            le32(password.size); update(password)
            le32(salt.size); update(salt)
            le32(secret.size); update(secret)
            le32(ad.size); update(ad)
        }.digest()

        val lanes = parallelism
        val mPrime = 4 * lanes * (memoryKiB / (4 * lanes))
        val laneLen = mPrime / lanes
        val segLen = laneLen / 4
        val mem = LongArray(mPrime * BLOCK)

        for (l in 0 until lanes) for (i in 0..1) {
            val b = hashLong(h0 + le(i) + le(l), 1024)
            load(mem, (l * laneLen + i) * BLOCK, b)
        }

        val address = LongArray(BLOCK)
        val input = LongArray(BLOCK)
        val zero = LongArray(BLOCK)
        val tmp = LongArray(BLOCK)
        for (pass in 0 until iterations) for (slice in 0 until 4) for (lane in 0 until lanes) {
            val independent = pass == 0 && slice < 2 // argon2id: metade do primeiro passe como Argon2i
            if (independent) {
                input.fill(0)
                input[0] = pass.toLong(); input[1] = lane.toLong(); input[2] = slice.toLong()
                input[3] = mPrime.toLong(); input[4] = iterations.toLong(); input[5] = 2
            }
            val start = if (pass == 0 && slice == 0) 2 else 0
            if (independent && start == 2) nextAddresses(address, input, zero, tmp)
            for (index in start until segLen) {
                val cur = lane * laneLen + slice * segLen + index
                val prev = if (cur % laneLen == 0) cur + laneLen - 1 else cur - 1
                val rand = if (independent) {
                    if (index % BLOCK == 0) nextAddresses(address, input, zero, tmp)
                    address[index % BLOCK]
                } else mem[prev * BLOCK]
                val j1 = rand and 0xffffffffL
                val j2 = rand ushr 32
                val refLane = if (pass == 0 && slice == 0) lane else (j2 % lanes).toInt()
                val same = refLane == lane
                val area: Long = if (pass == 0) {
                    if (slice == 0) (index - 1).toLong()
                    else if (same) (slice * segLen + index - 1).toLong()
                    else (slice * segLen + if (index == 0) -1 else 0).toLong()
                } else {
                    if (same) (laneLen - segLen + index - 1).toLong()
                    else (laneLen - segLen + if (index == 0) -1 else 0).toLong()
                }
                var rel = (j1 * j1) ushr 32
                rel = area - 1 - ((area * rel) ushr 32)
                val startPos = if (pass == 0 || slice == 3) 0 else (slice + 1) * segLen
                val refIndex = ((startPos + rel) % laneLen).toInt()
                val ref = refLane * laneLen + refIndex
                compress(mem, prev * BLOCK, mem, ref * BLOCK, mem, cur * BLOCK, xorInto = pass > 0, tmp)
            }
        }

        val last = LongArray(BLOCK)
        for (l in 0 until lanes) {
            val o = (l * laneLen + laneLen - 1) * BLOCK
            for (k in 0 until BLOCK) last[k] = last[k] xor mem[o + k]
        }
        mem.fill(0)
        return hashLong(store(last), length)
    }

    private fun nextAddresses(address: LongArray, input: LongArray, zero: LongArray, tmp: LongArray) {
        input[6]++
        compress(zero, 0, input, 0, address, 0, xorInto = false, tmp)
        compress(zero, 0, address, 0, address, 0, xorInto = false, tmp)
    }

    /** G(X, Y): R = X⊕Y, permutação por linhas e colunas, saída Z⊕R (⊕ o bloco antigo nos passes seguintes). */
    private fun compress(x: LongArray, xo: Int, y: LongArray, yo: Int, out: LongArray, oo: Int, xorInto: Boolean, r: LongArray) {
        val z = scratch.get()
        for (k in 0 until BLOCK) { r[k] = x[xo + k] xor y[yo + k]; z[k] = r[k] }
        for (idx in ROWS) permute(z, idx)
        for (idx in COLS) permute(z, idx)
        for (k in 0 until BLOCK) {
            val v = z[k] xor r[k]
            out[oo + k] = if (xorInto) out[oo + k] xor v else v
        }
    }

    private fun permute(v: LongArray, i: IntArray) {
        fun gb(a: Int, b: Int, c: Int, d: Int) {
            v[i[a]] = fBlaMka(v[i[a]], v[i[b]]); v[i[d]] = (v[i[d]] xor v[i[a]]).rotateRight(32)
            v[i[c]] = fBlaMka(v[i[c]], v[i[d]]); v[i[b]] = (v[i[b]] xor v[i[c]]).rotateRight(24)
            v[i[a]] = fBlaMka(v[i[a]], v[i[b]]); v[i[d]] = (v[i[d]] xor v[i[a]]).rotateRight(16)
            v[i[c]] = fBlaMka(v[i[c]], v[i[d]]); v[i[b]] = (v[i[b]] xor v[i[c]]).rotateRight(63)
        }
        gb(0, 4, 8, 12); gb(1, 5, 9, 13); gb(2, 6, 10, 14); gb(3, 7, 11, 15)
        gb(0, 5, 10, 15); gb(1, 6, 11, 12); gb(2, 7, 8, 13); gb(3, 4, 9, 14)
    }

    private fun fBlaMka(a: Long, b: Long) = a + b + 2 * ((a and 0xffffffffL) * (b and 0xffffffffL))

    /** H' (hash de tamanho variável). */
    private fun hashLong(x: ByteArray, t: Int): ByteArray {
        val prefix = le(t) + x
        if (t <= 64) return Blake2b(t).apply { update(prefix) }.digest()
        val out = ByteArray(t)
        val r = (t + 31) / 32 - 2
        var v = Blake2b(64).apply { update(prefix) }.digest()
        System.arraycopy(v, 0, out, 0, 32)
        for (i in 1 until r) {
            v = Blake2b(64).apply { update(v) }.digest()
            System.arraycopy(v, 0, out, i * 32, 32)
        }
        val tail = Blake2b(t - 32 * r).apply { update(v) }.digest()
        System.arraycopy(tail, 0, out, r * 32, tail.size)
        return out
    }

    private fun le(v: Int) = byteArrayOf(v.toByte(), (v ushr 8).toByte(), (v ushr 16).toByte(), (v ushr 24).toByte())

    private fun load(mem: LongArray, o: Int, b: ByteArray) {
        for (k in 0 until BLOCK) {
            var w = 0L
            for (j in 7 downTo 0) w = (w shl 8) or (b[k * 8 + j].toLong() and 0xff)
            mem[o + k] = w
        }
    }

    private fun store(words: LongArray): ByteArray {
        val b = ByteArray(words.size * 8)
        for (k in words.indices) for (j in 0 until 8) b[k * 8 + j] = (words[k] ushr (8 * j)).toByte()
        return b
    }

    /** BLAKE2b sem chave (RFC 7693). */
    class Blake2b(private val outLen: Int) {
        private val h = IV.copyOf().also { it[0] = it[0] xor (0x01010000L or outLen.toLong()) }
        private val buf = ByteArray(128)
        private var n = 0
        private var count = 0L

        fun le32(v: Int) = update(byteArrayOf(v.toByte(), (v ushr 8).toByte(), (v ushr 16).toByte(), (v ushr 24).toByte()))

        fun update(data: ByteArray) {
            for (byte in data) {
                if (n == 128) { count += 128; block(false); n = 0 }
                buf[n++] = byte
            }
        }

        fun digest(): ByteArray {
            count += n
            for (k in n until 128) buf[k] = 0
            block(true)
            val out = ByteArray(outLen)
            for (k in 0 until outLen) out[k] = (h[k / 8] ushr (8 * (k % 8))).toByte()
            return out
        }

        private fun block(last: Boolean) {
            val m = LongArray(16) { k -> var w = 0L; for (j in 7 downTo 0) w = (w shl 8) or (buf[k * 8 + j].toLong() and 0xff); w }
            val v = LongArray(16)
            for (k in 0 until 8) { v[k] = h[k]; v[k + 8] = IV[k] }
            v[12] = v[12] xor count
            if (last) v[14] = v[14].inv()
            for (round in 0 until 12) {
                val s = SIGMA[round % 10]
                fun g(a: Int, b: Int, c: Int, d: Int, x: Long, y: Long) {
                    v[a] = v[a] + v[b] + x; v[d] = (v[d] xor v[a]).rotateRight(32)
                    v[c] = v[c] + v[d]; v[b] = (v[b] xor v[c]).rotateRight(24)
                    v[a] = v[a] + v[b] + y; v[d] = (v[d] xor v[a]).rotateRight(16)
                    v[c] = v[c] + v[d]; v[b] = (v[b] xor v[c]).rotateRight(63)
                }
                g(0, 4, 8, 12, m[s[0]], m[s[1]]); g(1, 5, 9, 13, m[s[2]], m[s[3]])
                g(2, 6, 10, 14, m[s[4]], m[s[5]]); g(3, 7, 11, 15, m[s[6]], m[s[7]])
                g(0, 5, 10, 15, m[s[8]], m[s[9]]); g(1, 6, 11, 12, m[s[10]], m[s[11]])
                g(2, 7, 8, 13, m[s[12]], m[s[13]]); g(3, 4, 9, 14, m[s[14]], m[s[15]])
            }
            for (k in 0 until 8) h[k] = h[k] xor v[k] xor v[k + 8]
        }

        private companion object {
            val IV = longArrayOf(
                0x6a09e667f3bcc908L, -0x4498517a7b3558c5L, 0x3c6ef372fe94f82bL, -0x5ab00ac5a0e2c90fL,
                0x510e527fade682d1L, -0x64fa9773d4c193e1L, 0x1f83d9abfb41bd6bL, 0x5be0cd19137e2179L,
            )
            val SIGMA = arrayOf(
                intArrayOf(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15),
                intArrayOf(14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3),
                intArrayOf(11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4),
                intArrayOf(7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8),
                intArrayOf(9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13),
                intArrayOf(2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9),
                intArrayOf(12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11),
                intArrayOf(13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10),
                intArrayOf(6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5),
                intArrayOf(10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0),
            )
        }
    }
}
