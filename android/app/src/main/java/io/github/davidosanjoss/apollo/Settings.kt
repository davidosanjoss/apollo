package io.github.davidosanjoss.apollo

import org.json.JSONArray
import org.json.JSONObject

/**
 * Configurações do app, com os mesmos padrões do computador: tudo de privacidade ligado e
 * DNS criptografado (Cloudflare, ou o endereço DoH que a pessoa colar, como o do Gateway;
 * esse endereço é pessoal e só fica no aparelho).
 */
data class Settings(
    /** Proteção estrita contra rastreadores (lista da Mozilla, além do uBlock Origin). */
    val trackers: Boolean = true,
    /** Cookies de terceiros isolados por site (Total Cookie Protection). */
    val thirdPartyCookies: Boolean = true,
    /** Tira parâmetros de rastreio dos endereços (utm_*, fbclid…). */
    val urlCleaning: Boolean = true,
    /** Só HTTPS; sites liberados em [httpExceptions] abrem em HTTP. */
    val httpsOnly: Boolean = true,
    /** Dificulta a identificação do aparelho pela "impressão digital" do navegador. */
    val fingerprinting: Boolean = true,
    /** Global Privacy Control: pede aos sites para não vender nem compartilhar dados. */
    val gpc: Boolean = true,
    /** Guarda o histórico (nunca no Anônimo). */
    val history: Boolean = true,
    /** Sugestões de pesquisa do Google na barra (só o texto digitado sai do aparelho). */
    val searchSuggest: Boolean = true,
    val dnsMode: String = DNS_SECURE,
    val dohUrl: String? = null,
    val theme: String = THEME_SYSTEM,
    val httpExceptions: Set<String> = emptySet(),
) {
    /** Servidor DoH em uso: o da pessoa, se válido; senão o público da Cloudflare. */
    val dohServer: String get() = dohUrl?.takeIf { validDohUrl(it) } ?: PUBLIC_DOH

    /** Um endereço precisa do modo "permite HTTP" do motor? */
    fun allowsHttp(url: String?): Boolean = !httpsOnly || host(url)?.let { it in httpExceptions } == true

    fun toJson(): String = JSONObject().apply {
        put("v", 1)
        put("trackers", trackers); put("thirdPartyCookies", thirdPartyCookies); put("urlCleaning", urlCleaning)
        put("httpsOnly", httpsOnly); put("fingerprinting", fingerprinting); put("gpc", gpc)
        put("history", history); put("searchSuggest", searchSuggest)
        put("dnsMode", dnsMode); put("dohUrl", dohUrl ?: JSONObject.NULL); put("theme", theme)
        put("httpExceptions", JSONArray(httpExceptions.sorted()))
    }.toString()

    companion object {
        const val DNS_SECURE = "secure"
        const val DNS_AUTOMATIC = "automatic"
        const val DNS_OFF = "off"
        const val THEME_SYSTEM = "system"
        const val THEME_LIGHT = "light"
        const val THEME_DARK = "dark"
        const val PUBLIC_DOH = "https://cloudflare-dns.com/dns-query"

        /** Mesma regra do computador: https, com servidor, sem usuário/senha, até 512 caracteres. */
        fun validDohUrl(v: String?): Boolean {
            if (v == null || v.length > 512) return false
            return try {
                val u = java.net.URI(v)
                u.scheme.equals("https", true) && !u.host.isNullOrEmpty() && u.rawUserInfo == null
            } catch (e: Exception) { false }
        }

        fun host(url: String?): String? = try {
            java.net.URI(url ?: return null).host?.lowercase()?.removePrefix("www.")
        } catch (e: Exception) { null }

        /** Arquivo estragado ou de versão desconhecida: valores ausentes ficam no padrão. */
        fun fromJson(json: String?): Settings {
            val o = try { JSONObject(json ?: return Settings()) } catch (e: Exception) { return Settings() }
            val d = Settings()
            fun b(k: String, def: Boolean) = if (o.has(k)) o.optBoolean(k, def) else def
            fun s(k: String, def: String, ok: Set<String>) = o.optString(k, def).takeIf { it in ok } ?: def
            val ex = o.optJSONArray("httpExceptions")
            return Settings(
                trackers = b("trackers", d.trackers),
                thirdPartyCookies = b("thirdPartyCookies", d.thirdPartyCookies),
                urlCleaning = b("urlCleaning", d.urlCleaning),
                httpsOnly = b("httpsOnly", d.httpsOnly),
                fingerprinting = b("fingerprinting", d.fingerprinting),
                gpc = b("gpc", d.gpc),
                history = b("history", d.history),
                searchSuggest = b("searchSuggest", d.searchSuggest),
                dnsMode = s("dnsMode", d.dnsMode, setOf(DNS_SECURE, DNS_AUTOMATIC, DNS_OFF)),
                dohUrl = o.optString("dohUrl", "").takeIf { validDohUrl(it) },
                theme = s("theme", d.theme, setOf(THEME_SYSTEM, THEME_LIGHT, THEME_DARK)),
                httpExceptions = if (ex == null) emptySet() else (0 until ex.length()).map { ex.optString(it) }.filter { it.isNotEmpty() }.toSet(),
            )
        }
    }
}
