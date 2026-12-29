package io.github.davidosanjoss.apollo

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SettingsTest {
    @Test
    fun padroesIguaisAoComputador() {
        val s = Settings()
        assertTrue(s.trackers && s.thirdPartyCookies && s.urlCleaning && s.httpsOnly && s.fingerprinting && s.gpc)
        assertEquals(Settings.DNS_SECURE, s.dnsMode)
        assertEquals(Settings.PUBLIC_DOH, s.dohServer)
    }

    @Test
    fun idaEVoltaEArquivoEstragado() {
        val s = Settings(trackers = false, dnsMode = Settings.DNS_OFF, dohUrl = "https://x.example/dns-query", theme = Settings.THEME_DARK, httpExceptions = setOf("roteador.lan"))
        assertEquals(s, Settings.fromJson(s.toJson()))
        assertEquals(Settings(), Settings.fromJson("lixo"))
        assertEquals(Settings(), Settings.fromJson("""{"dnsMode":"qualquer","theme":"roxo","dohUrl":"http://inseguro"}"""))
    }

    @Test
    fun enderecoDoh() {
        assertTrue(Settings.validDohUrl("https://abc.cloudflare-gateway.com/dns-query"))
        assertFalse(Settings.validDohUrl("http://abc.example/dns-query"))
        assertFalse(Settings.validDohUrl("https://user:pw@abc.example/"))
        assertFalse(Settings.validDohUrl("https://" + "a".repeat(510)))
        assertFalse(Settings.validDohUrl("não é endereço"))
        assertEquals(Settings.PUBLIC_DOH, Settings(dohUrl = "ftp://x").dohServer)
    }

    @Test
    fun excecoesDeHttp() {
        val s = Settings(httpExceptions = setOf("roteador.lan"))
        assertTrue(s.allowsHttp("http://roteador.lan/admin"))
        assertTrue(s.allowsHttp("http://www.Roteador.lan/"))
        assertFalse(s.allowsHttp("http://outro.lan/"))
        assertTrue(Settings(httpsOnly = false).allowsHttp("http://outro.lan/"))
        assertEquals("roteador.lan", Settings.host("http://www.roteador.lan:8080/x"))
    }
}
