package io.github.davidosanjoss.apollo

import org.junit.Assert.assertEquals
import org.junit.Test

class DownloadNamesTest {
    private val ext = mapOf("application/pdf" to "pdf", "image/png" to "png")

    @Test
    fun nomeDoCabecalho() {
        assertEquals("nota fiscal.pdf", DownloadNames.of("attachment; filename=\"nota fiscal.pdf\"", "https://a.com/x", null))
        assertEquals("relatório 2026.pdf", DownloadNames.of("attachment; filename=\"r.pdf\"; filename*=UTF-8''relat%C3%B3rio%202026.pdf", "https://a.com/x", null))
        assertEquals("a.txt", DownloadNames.of("inline; filename=a.txt", "https://a.com/x", null))
    }

    @Test
    fun nomeDoEndereco() {
        assertEquals("foto 1.png", DownloadNames.of(null, "https://a.com/fotos/foto%201.png?w=100#x", null))
        assertEquals("download", DownloadNames.of(null, "https://a.com/", null))
        assertEquals("relatorio.pdf", DownloadNames.of(null, "https://a.com/relatorio", "application/pdf; charset=binary", ext::get))
    }

    @Test
    fun semPastasNemCaracteresProibidos() {
        assertEquals("_.._etc_passwd", DownloadNames.of("attachment; filename=\"/../etc/passwd\"", "https://a.com/x", null).let { DownloadNames.safe(it) })
        assertEquals("a_b_c.txt", DownloadNames.safe("a:b?c.txt"))
        assertEquals("download", DownloadNames.safe("..."))
        assertEquals("oi.txt", DownloadNames.safe("  oi.txt. "))
    }
}
