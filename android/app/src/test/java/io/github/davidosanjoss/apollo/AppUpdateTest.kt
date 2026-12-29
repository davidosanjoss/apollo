package io.github.davidosanjoss.apollo

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress

class AppUpdateTest {
    private val sha = "a".repeat(64)
    private fun release(tag: String = "v1.4.0", name: String = "apollo-1.4.0-android-arm64.apk",
                        url: String = "https://github.com/davidosanjoss/apollo/releases/download/v1.4.0/$name", digest: String? = "sha256:$sha") =
        JSONObject().put("tag_name", tag).put("html_url", "https://github.com/davidosanjoss/apollo/releases/tag/$tag")
            .put("body", "### Mudado\n- **Ícone novo**: um sol `nascendo`.\n\n### Adicionado\n- [Abas](https://x) de outros aparelhos.")
            .put("assets", JSONArray().put(JSONObject().put("name", "apollo-1.4.0.AppImage"))
                .put(JSONObject().put("name", name).put("browser_download_url", url).apply { if (digest != null) put("digest", digest) }))

    @Test
    fun versoes() {
        assertTrue(AppUpdate.compareVersions("1.10.0", "1.9.3") > 0)
        assertEquals(0, AppUpdate.compareVersions("v1.4.0", "1.4.0"))
        assertTrue(AppUpdate.compareVersions("1.3.0", "1.4.0") < 0)
        assertEquals("arm64", AppUpdate.abiName(arrayOf("arm64-v8a", "armeabi-v7a")))
        assertNull(AppUpdate.abiName(arrayOf("x86_64")))
    }

    @Test
    fun ofereceSoOApkCertoDoRepositorioOficial() {
        val a = AppUpdate.parse(release(), "1.3.0", "arm64")!!
        assertEquals("1.4.0", a.version)
        assertEquals(sha, a.sha256)
        assertEquals("Mudado\n• Ícone novo: um sol nascendo.\n\nAdicionado\n• Abas de outros aparelhos.", a.notes)
        assertNull(AppUpdate.parse(release(), "1.4.0", "arm64"))           // mesma versão
        assertNull(AppUpdate.parse(release(), "1.3.0", null))              // aparelho sem APK
        assertNull(AppUpdate.parse(release(digest = null), "1.3.0", "arm64"))   // sem hash publicado
        assertNull(AppUpdate.parse(release(url = "https://evil.example/apollo.apk"), "1.3.0", "arm64"))
        assertNull(AppUpdate.parse(release(name = "apollo-1.4.0-android-x86_64.apk"), "1.3.0", "arm64"))
        assertNull(AppUpdate.parse(release().put("prerelease", true), "1.3.0", "arm64"))
        assertNull(AppUpdate.parse(release(tag = "nightly"), "1.3.0", "arm64"))
    }

    // Regressão: o cabeçalho Accept era posto depois de a conexão abrir e toda verificação falhava
    // ("Cannot set request property after connection is made").
    @Test
    fun consultaAApiComOsCabecalhosCertos() {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        var accept: String? = null; var agent: String? = null
        server.createContext("/") { ex ->
            accept = ex.requestHeaders.getFirst("Accept"); agent = ex.requestHeaders.getFirst("User-Agent")
            val body = """{"tag_name":"v1.4.0"}""".toByteArray()
            ex.sendResponseHeaders(200, body.size.toLong()); ex.responseBody.use { it.write(body) }
        }
        server.start()
        try {
            assertEquals("""{"tag_name":"v1.4.0"}""", AppUpdate.get("http://127.0.0.1:${server.address.port}/releases/latest"))
            assertEquals("application/vnd.github+json", accept)
            assertEquals("Apollo", agent)
        } finally { server.stop(0) }
    }
}
