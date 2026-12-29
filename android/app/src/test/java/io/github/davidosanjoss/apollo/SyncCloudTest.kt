package io.github.davidosanjoss.apollo

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SyncCloudTest {
    private class Fake : SyncCloud.Http {
        val calls = mutableListOf<String>()
        var file: ByteArray? = null
        var refreshes = 0
        override fun send(method: String, url: String, headers: Map<String, String>, body: ByteArray?): SyncCloud.Response {
            calls += "$method ${url.substringBefore('?')}"
            if (url.endsWith("/token")) {
                refreshes++
                assertTrue(String(body!!).contains("grant_type=refresh_token"))
                return SyncCloud.Response(200, """{"access_token":"at","expires_in":3600,"refresh_token":"novo"}""".toByteArray())
            }
            assertEquals("Bearer at", headers["authorization"])
            return when {
                method == "GET" && url.contains("/drive/v3/files?") ->
                    SyncCloud.Response(200, (if (file == null) """{"files":[]}""" else """{"files":[{"id":"f1"}]}""").toByteArray())
                method == "GET" && url.contains("/files/f1?alt=media") -> SyncCloud.Response(200, file!!)
                method == "POST" && url.contains("uploadType=multipart") -> {
                    val s = String(body!!)
                    assertTrue(s.contains(""""parents":["appDataFolder"]""") && s.contains(""""name":"apollo-sync.json""""))
                    file = s.substringAfter("content-type: application/json\r\n\r\n").substringBefore("\r\n--").toByteArray()
                    SyncCloud.Response(200, "{}".toByteArray())
                }
                method == "PATCH" && url.contains("/upload/drive/v3/files/f1") -> { file = body; SyncCloud.Response(200, "{}".toByteArray()) }
                else -> SyncCloud.Response(404, ByteArray(0))
            }
        }
    }

    @Test
    fun googleDriveCriaDepoisAtualizaOMesmoArquivo() {
        val http = Fake()
        var saved: String? = null
        val c = SyncCloud.Client(SyncCloud.Credentials(SyncCloud.Provider.GOOGLE, "cid", null, "velho"), http, { saved = it })
        assertNull(c.download())
        c.upload("""{"a":1}""".toByteArray())
        assertEquals("""{"a":1}""", String(c.download()!!))
        c.upload("""{"a":2}""".toByteArray())
        assertEquals("""{"a":2}""", String(http.file!!))
        assertEquals(1, http.refreshes) // token reaproveitado
        assertEquals("novo", saved) // a nuvem trocou o refresh token: guardar
        assertTrue(http.calls.contains("PATCH https://www.googleapis.com/upload/drive/v3/files/f1"))
    }

    @Test
    fun enderecoDeLoginComPkce() {
        val p = SyncCloud.pkce()
        val u = SyncCloud.authUrl(SyncCloud.Provider.ONEDRIVE, "cid", SyncCloud.redirect(SyncCloud.Provider.ONEDRIVE, 4321), "st", p.challenge)
        assertTrue(u.startsWith("https://login.microsoftonline.com/common/oauth2/v2.0/authorize?"))
        assertTrue(u.contains("redirect_uri=http%3A%2F%2Flocalhost%3A4321%2Fcallback"))
        assertTrue(u.contains("code_challenge_method=S256") && u.contains("scope=Files.ReadWrite.AppFolder+offline_access"))
        assertEquals("http://127.0.0.1:9/callback", SyncCloud.redirect(SyncCloud.Provider.GOOGLE, 9))
        assertEquals(43, p.verifier.length)
    }
}
