package io.github.davidosanjoss.apollo

import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import org.json.JSONObject

/**
 * Nuvem da sincronização, igual à do computador (src/main/sync/cloud.ts): Google Drive
 * (pasta oculta do app) ou OneDrive (pasta do app), o mesmo arquivo apollo-sync.json.
 * Login OAuth 2.0 com PKCE e retorno para 127.0.0.1 (o navegador do sistema volta para o
 * app). O Apollo só enxerga essa pasta, nunca os arquivos do usuário.
 */
object SyncCloud {
    enum class Provider(val id: String, val label: String) {
        GOOGLE("google", "Google Drive"), ONEDRIVE("onedrive", "OneDrive");
        companion object { fun of(id: String?) = entries.firstOrNull { it.id == id } }
    }

    const val FILE = "apollo-sync.json"

    data class Endpoints(val auth: String, val token: String, val api: String)

    /** Testes (só no build de depuração): um servidor falso no lugar do Google/Microsoft. */
    @Volatile var testServer: String? = null

    fun endpoints(p: Provider) = testServer?.let { Endpoints("$it/${p.id}/authorize", "$it/${p.id}/token", "$it/${p.id}") } ?: when (p) {
        Provider.GOOGLE -> Endpoints("https://accounts.google.com/o/oauth2/v2/auth", "https://oauth2.googleapis.com/token", "https://www.googleapis.com")
        Provider.ONEDRIVE -> Endpoints("https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
            "https://login.microsoftonline.com/common/oauth2/v2.0/token", "https://graph.microsoft.com")
    }
    private fun scope(p: Provider) = when (p) {
        Provider.GOOGLE -> "https://www.googleapis.com/auth/drive.appdata"
        Provider.ONEDRIVE -> "Files.ReadWrite.AppFolder offline_access"
    }

    data class Credentials(val provider: Provider, val clientId: String, val clientSecret: String?, var refreshToken: String)

    // ------------------------------------------------------------ HTTP (trocável nos testes)

    class Response(val status: Int, val body: ByteArray) {
        val ok get() = status in 200..299
        fun json(): JSONObject = try { JSONObject(String(body, Charsets.UTF_8)) } catch (e: org.json.JSONException) { JSONObject() }
    }

    fun interface Http { fun send(method: String, url: String, headers: Map<String, String>, body: ByteArray?): Response }

    /** HttpURLConnection não faz PATCH: o Google aceita POST com X-HTTP-Method-Override. */
    val realHttp = Http { method, url, headers, body ->
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 20_000; c.readTimeout = 30_000
        c.instanceFollowRedirects = true
        if (method == "PATCH") { c.requestMethod = "POST"; c.setRequestProperty("X-HTTP-Method-Override", "PATCH") } else c.requestMethod = method
        for ((k, v) in headers) c.setRequestProperty(k, v)
        if (body != null) { c.doOutput = true; c.outputStream.use { it.write(body) } }
        val status = c.responseCode
        val bytes = (if (status >= 400) c.errorStream else c.inputStream)?.use { it.readBytes() } ?: ByteArray(0)
        c.disconnect()
        Response(status, bytes)
    }

    // ------------------------------------------------------------ OAuth (PKCE)

    private val random = SecureRandom()
    private fun b64url(b: ByteArray) = Base64.getUrlEncoder().withoutPadding().encodeToString(b)
    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")
    private fun form(p: Map<String, String>) = p.entries.joinToString("&") { "${enc(it.key)}=${enc(it.value)}" }

    data class Pkce(val verifier: String, val challenge: String)
    fun pkce(): Pkce {
        val v = b64url(ByteArray(32).also { random.nextBytes(it) })
        return Pkce(v, b64url(MessageDigest.getInstance("SHA-256").digest(v.toByteArray())))
    }
    fun state(): String = ByteArray(16).also { random.nextBytes(it) }.joinToString("") { "%02x".format(it) }

    fun authUrl(p: Provider, clientId: String, redirect: String, state: String, challenge: String): String {
        val q = linkedMapOf("client_id" to clientId, "redirect_uri" to redirect, "response_type" to "code", "scope" to scope(p),
            "state" to state, "code_challenge" to challenge, "code_challenge_method" to "S256")
        if (p == Provider.GOOGLE) { q["access_type"] = "offline"; q["prompt"] = "consent" } else q["prompt"] = "select_account"
        return "${endpoints(p).auth}?${form(q)}"
    }

    /** Microsoft aceita "localhost" registrado para qualquer porta; Google, o 127.0.0.1. */
    fun redirect(p: Provider, port: Int) = "http://${if (p == Provider.ONEDRIVE) "localhost" else "127.0.0.1"}:$port/callback"

    class Token(val access: String, val refresh: String?, val expiresIn: Long)

    private fun tokenRequest(http: Http, p: Provider, params: Map<String, String>): Token {
        val res = http.send("POST", endpoints(p).token, mapOf("content-type" to "application/x-www-form-urlencoded"), form(params).toByteArray())
        val j = res.json()
        val access = j.optString("access_token")
        if (!res.ok || access.isEmpty()) {
            val why = j.optString("error_description").ifEmpty { j.optString("error") }.ifEmpty { "HTTP ${res.status}" }
            throw IllegalStateException("login recusado ($why)")
        }
        return Token(access, j.optString("refresh_token").ifEmpty { null }, j.optLong("expires_in", 3600))
    }

    fun exchangeCode(http: Http, p: Provider, clientId: String, clientSecret: String?, code: String, verifier: String, redirect: String): Token =
        tokenRequest(http, p, buildMap {
            put("grant_type", "authorization_code"); put("code", code); put("redirect_uri", redirect)
            put("client_id", clientId); put("code_verifier", verifier)
            if (!clientSecret.isNullOrEmpty()) put("client_secret", clientSecret)
        })

    // ------------------------------------------------------------ arquivo na nuvem

    class Client(private val creds: Credentials, private val http: Http, private val onRefreshToken: (String) -> Unit = {}, private val now: () -> Long = System::currentTimeMillis) {
        private var access: String? = null
        private var until = 0L

        private fun token(): String {
            access?.let { if (now() < until) return it }
            val c = creds
            val t = tokenRequest(http, c.provider, buildMap {
                put("grant_type", "refresh_token"); put("refresh_token", c.refreshToken); put("client_id", c.clientId)
                if (!c.clientSecret.isNullOrEmpty()) put("client_secret", c.clientSecret)
                if (c.provider == Provider.ONEDRIVE) put("scope", scope(Provider.ONEDRIVE))
            })
            if (t.refresh != null && t.refresh != c.refreshToken) { c.refreshToken = t.refresh; onRefreshToken(t.refresh) }
            access = t.access
            until = now() + maxOf(60, t.expiresIn - 120) * 1000
            return t.access
        }

        private fun call(method: String, url: String, headers: Map<String, String> = emptyMap(), body: ByteArray? = null): Response {
            val res = http.send(method, url, headers + ("authorization" to "Bearer ${token()}"), body)
            if (res.status == 401) access = null // venceu antes do previsto: tenta de novo na próxima
            return res
        }

        private fun googleFileId(): String? {
            val q = enc("name='$FILE'")
            val res = call("GET", "${endpoints(Provider.GOOGLE).api}/drive/v3/files?spaces=appDataFolder&q=$q&fields=files(id)")
            if (!res.ok) throw IllegalStateException("Google Drive: HTTP ${res.status}")
            return res.json().optJSONArray("files")?.optJSONObject(0)?.optString("id")?.ifEmpty { null }
        }

        private val oneDriveFile get() = "${endpoints(Provider.ONEDRIVE).api}/v1.0/me/drive/special/approot:/$FILE:/content"

        /** Conteúdo do arquivo, ou null se ainda não existe. */
        fun download(): ByteArray? {
            if (creds.provider == Provider.GOOGLE) {
                val id = googleFileId() ?: return null
                val res = call("GET", "${endpoints(Provider.GOOGLE).api}/drive/v3/files/${enc(id)}?alt=media")
                if (!res.ok) throw IllegalStateException("Google Drive: HTTP ${res.status}")
                return res.body
            }
            val res = call("GET", oneDriveFile)
            if (res.status == 404) return null
            if (!res.ok) throw IllegalStateException("OneDrive: HTTP ${res.status}")
            return res.body
        }

        fun upload(data: ByteArray) {
            if (creds.provider == Provider.GOOGLE) {
                val api = endpoints(Provider.GOOGLE).api
                val id = googleFileId()
                val res = if (id != null) {
                    call("PATCH", "$api/upload/drive/v3/files/${enc(id)}?uploadType=media", mapOf("content-type" to "application/json"), data)
                } else {
                    val boundary = "apollo${state().take(16)}"
                    val meta = JSONObject().put("name", FILE).put("parents", org.json.JSONArray(listOf("appDataFolder"))).toString()
                    val body = "--$boundary\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n$meta\r\n--$boundary\r\ncontent-type: application/json\r\n\r\n".toByteArray() +
                        data + "\r\n--$boundary--".toByteArray()
                    call("POST", "$api/upload/drive/v3/files?uploadType=multipart", mapOf("content-type" to "multipart/related; boundary=$boundary"), body)
                }
                if (!res.ok) throw IllegalStateException("Google Drive: HTTP ${res.status}")
                return
            }
            val res = call("PUT", oneDriveFile, mapOf("content-type" to "application/octet-stream"), data)
            if (!res.ok) throw IllegalStateException("OneDrive: HTTP ${res.status}")
        }
    }
}
