package io.github.davidosanjoss.apollo

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.mozilla.geckoview.WebRequestError

class ErrorPagesTest {
    @Test
    fun httpsOnlyTemBotaoQueVoltaParaOApp() {
        val html = ErrorPages.html(WebRequestError.ERROR_HTTPS_ONLY, "http://roteador.lan/a?b=1&c=2", "tok123", dark = false)
        assertTrue(html.contains("Abrir mesmo assim"))
        val href = Regex("href=\"(apollo://[^\"]+)\"").find(html)!!.groupValues[1].replace("&amp;", "&")
        assertEquals("tok123" to "http://roteador.lan/a?b=1&c=2", ErrorPages.parseAllow(href))
    }

    @Test
    fun outrosErrosNaoLiberamHttp() {
        val html = ErrorPages.html(WebRequestError.ERROR_UNKNOWN_HOST, "https://x.invalid/", null, dark = true)
        assertFalse(html.contains("apollo://"))
        assertTrue(html.contains("Site não encontrado"))
    }

    @Test
    fun escapaOEnderecoDaPagina() {
        val html = ErrorPages.html(WebRequestError.ERROR_UNKNOWN, "https://x.com/\"><script>alert(1)</script>", null, dark = false)
        assertFalse(html.contains("<script>"))
    }

    @Test
    fun soAceitaLiberarEnderecoHttp() {
        assertNull(ErrorPages.parseAllow("apollo://permitir-http?t=a&u=javascript%3Aalert(1)"))
        assertNull(ErrorPages.parseAllow("apollo://outra-coisa?t=a&u=http%3A%2F%2Fx"))
        assertNull(ErrorPages.parseAllow("apollo://permitir-http?u=http%3A%2F%2Fx"))
    }
}
