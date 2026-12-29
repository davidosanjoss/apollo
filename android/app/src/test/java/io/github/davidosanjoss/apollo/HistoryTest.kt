package io.github.davidosanjoss.apollo

import org.junit.Assert.assertEquals
import org.junit.Test

class HistoryTest {
    private val day = 86_400_000L

    @Test
    fun registraSoWebEContaVisitas() {
        val h = History()
        h.record("w", "https://a.com/", "A", 1)
        h.record("w", "https://a.com/", "", 2) // título vazio não apaga o anterior
        h.record("w", "about:blank", "", 3)
        h.record("w", "data:text/html,x", "", 3)
        assertEquals(1, h.size())
        val v = h.recent("w").single()
        assertEquals(2, v.visits); assertEquals("A", v.title); assertEquals(2L, v.lastVisit)
    }

    @Test
    fun buscaPorPalavrasSemAcentoEFrecencia() {
        val h = History()
        val now = 100 * day
        h.record("w", "https://wiki.org/Calculo", "Cálculo – Wiki", now - 30 * day)
        repeat(5) { h.record("w", "https://moodle.ufmg.br/calculo", "Cálculo I", now - day) }
        h.record("outro", "https://calculo.com/", "Cálculo", now)
        assertEquals(listOf("https://moodle.ufmg.br/calculo", "https://wiki.org/Calculo"), h.search("w", "calculo", now = now).map { it.url })
        assertEquals(listOf("https://moodle.ufmg.br/calculo"), h.search("w", "ufmg calc", now = now).map { it.url })
        assertEquals(emptyList<Visit>(), h.search("w", "  ", now = now))
    }

    @Test
    fun podaApagaEIdaEVolta() {
        val h = History()
        val now = 200 * day
        h.record("w", "https://velho.com/", "", now - 100 * day)
        for (i in 0 until 5) h.record("w", "https://s$i.com/", "", now - i)
        h.prune(maxAgeDays = 90, maxPerWorkspace = 3, now = now)
        assertEquals(listOf("https://s0.com/", "https://s1.com/", "https://s2.com/"), h.recent("w").map { it.url })
        val copy = History.fromJson(h.toJson())
        assertEquals(h.recent("w"), copy.recent("w"))
        h.delete("w", "https://s0.com/")
        h.clearWorkspace("x")
        assertEquals(2, h.size())
    }
}
