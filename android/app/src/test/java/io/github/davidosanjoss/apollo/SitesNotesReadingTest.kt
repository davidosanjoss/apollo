package io.github.davidosanjoss.apollo

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SitesNotesReadingTest {
    @Test
    fun siteEODominioRegistravel() {
        assertEquals("office.com", Sites.siteOf("https://outlook.office.com/mail/"))
        assertEquals("b.gov.br", Sites.siteOf("https://a.b.gov.br/x"))
        assertEquals("ufpe.br", Sites.siteOf("https://sig.ufpe.br/"))
        assertEquals("bbc.co.uk", Sites.siteOf("https://www.bbc.co.uk/news"))
        assertEquals("example.com", Sites.siteOf("http://example.com"))
        assertEquals("localhost", Sites.siteOf("http://localhost:3000/"))
        assertEquals("192.168.0.1", Sites.siteOf("http://192.168.0.1/admin"))
        assertNull(Sites.siteOf("about:blank"))
        assertNull(Sites.siteOf("data:text/html,x"))
    }

    @Test
    fun notasPorSiteEWorkspace() {
        var t = 0L
        val n = SiteNotes { ++t }
        n.set("w1", "ufpe.br", "matrícula até sexta")
        n.set("w2", "ufpe.br", "outra")
        n.set("w1", "gov.br", "cpf")
        assertEquals("matrícula até sexta", n.get("w1", "ufpe.br")!!.text)
        assertEquals(listOf("gov.br", "ufpe.br"), n.list("w1").map { it.site }) // mais recente primeiro
        n.set("w1", "gov.br", "   ")
        assertNull(n.get("w1", "gov.br"))
        assertEquals(SiteNotes.MAX, SiteNotes().also { it.set("w", "s", "x".repeat(SiteNotes.MAX + 10)) }.get("w", "s")!!.text.length)
        val back = SiteNotes.fromJson(n.toJson())
        assertEquals(n.list("w1"), back.list("w1"))
        back.removeWorkspace("w1")
        assertEquals(emptyList<SiteNotes.Note>(), back.list("w1"))
        assertEquals(1, back.list("w2").size)
    }

    @Test
    fun lerDepois() {
        var t = 0L; var id = 0
        val r = ReadingList(newId = { "r${++id}" }, now = { ++t })
        val a = r.add("w", "https://a.com/", "A")
        val b = r.add("w", "https://b.com/", "")
        assertEquals("https://b.com/", b.title) // sem título: o endereço
        assertEquals(listOf("r2", "r1"), r.list("w").map { it.id })
        r.mark(b.id, true)
        assertEquals(listOf("r1", "r2"), r.list("w").map { it.id }) // lidos no fim
        assertEquals(1, r.unread("w"))
        r.add("w", "https://b.com/", "B de novo") // de novo: não lido e no topo, sem duplicar
        assertEquals(listOf("B de novo", "A"), r.list("w").map { it.title })
        val back = ReadingList.fromJson(r.toJson())
        assertEquals(r.list("w"), back.list("w"))
        back.mark(a.id, true); back.clearRead("w")
        assertEquals(listOf("B de novo"), back.list("w").map { it.title })
    }
}
