package io.github.davidosanjoss.apollo

import org.mozilla.geckoview.WebRequestError

/**
 * Páginas de erro em português (o GeckoView não traz as dele). No erro de "só HTTPS",
 * o botão "Abrir mesmo assim" vai para [ALLOW_HTTP] com uma senha de uso único, que só o
 * app conhece: um site qualquer não consegue liberar HTTP para outro.
 */
object ErrorPages {
    const val ALLOW_HTTP = "apollo://permitir-http"

    data class Text(val title: String, val body: String)

    fun text(code: Int, url: String): Text {
        val host = Settings.host(url) ?: url
        return when (code) {
            WebRequestError.ERROR_HTTPS_ONLY -> Text("Este site não tem conexão segura",
                "$host não abre em HTTPS. O que você enviar ou receber dele pode ser lido ou alterado no caminho.")
            WebRequestError.ERROR_UNKNOWN_HOST -> Text("Site não encontrado", "Não foi possível achar $host. Confira o endereço ou a conexão.")
            WebRequestError.ERROR_OFFLINE -> Text("Sem internet", "O celular está sem conexão.")
            WebRequestError.ERROR_CONNECTION_REFUSED -> Text("O site recusou a conexão", "$host não respondeu. Pode estar fora do ar.")
            WebRequestError.ERROR_NET_TIMEOUT -> Text("O site demorou demais", "$host não respondeu a tempo.")
            WebRequestError.ERROR_NET_INTERRUPT, WebRequestError.ERROR_NET_RESET -> Text("A conexão caiu", "A conexão com $host foi interrompida.")
            WebRequestError.ERROR_SECURITY_SSL, WebRequestError.ERROR_SECURITY_BAD_CERT, WebRequestError.ERROR_BAD_HSTS_CERT ->
                Text("Conexão não segura", "O certificado de $host não é válido. Por segurança, a página não foi aberta.")
            WebRequestError.ERROR_REDIRECT_LOOP -> Text("Redirecionamento sem fim", "$host ficou mandando de um endereço para outro.")
            WebRequestError.ERROR_MALFORMED_URI, WebRequestError.ERROR_UNKNOWN_PROTOCOL -> Text("Endereço inválido", "Não dá para abrir este endereço.")
            WebRequestError.ERROR_SAFEBROWSING_MALWARE_URI, WebRequestError.ERROR_SAFEBROWSING_UNWANTED_URI,
            WebRequestError.ERROR_SAFEBROWSING_HARMFUL_URI, WebRequestError.ERROR_SAFEBROWSING_PHISHING_URI ->
                Text("Site perigoso", "$host foi denunciado como perigoso (golpe ou programa malicioso).")
            WebRequestError.ERROR_LOCAL_NETWORK_ACCESS_DENIED -> Text("Acesso à rede local bloqueado", "A página tentou acessar aparelhos da sua rede.")
            else -> Text("Não foi possível abrir a página", "Erro $code ao abrir $host.")
        }
    }

    fun html(code: Int, url: String, allowToken: String?, dark: Boolean): String {
        val t = text(code, url)
        val (bg, fg, sub) = if (dark) Triple("#1c1b22", "#e8e8ec", "#a8a8b3") else Triple("#ffffff", "#1c1b22", "#5b5b66")
        val retry = """<a class="b" href="${attr(url)}">Tentar de novo</a>"""
        val allow = allowToken?.let {
            val target = "$ALLOW_HTTP?t=$it&u=" + java.net.URLEncoder.encode(url, "UTF-8")
            """<a class="b s" href="${attr(target)}">Abrir mesmo assim</a>"""
        } ?: ""
        return """<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(t.title)}</title>
<style>body{font:16px/1.5 sans-serif;background:$bg;color:$fg;margin:0;padding:48px 24px}
h1{font-size:22px;margin:0 0 12px}p{color:$sub;margin:0 0 28px;word-break:break-word}
.b{display:inline-block;padding:10px 18px;border-radius:20px;background:#7c5cff;color:#fff;text-decoration:none;margin:0 8px 8px 0}
.s{background:transparent;color:$sub;border:1px solid $sub}</style></head>
<body><h1>${esc(t.title)}</h1><p>${esc(t.body)}</p>$retry$allow</body></html>"""
    }

    fun dataUri(html: String): String =
        "data:text/html;charset=utf-8;base64," + java.util.Base64.getEncoder().encodeToString(html.toByteArray(Charsets.UTF_8))

    /** "apollo://permitir-http?t=…&u=…" → (senha, endereço). */
    fun parseAllow(uri: String): Pair<String, String>? {
        if (!uri.startsWith("$ALLOW_HTTP?")) return null
        val q = uri.substringAfter('?').split('&').associate { it.substringBefore('=') to java.net.URLDecoder.decode(it.substringAfter('=', ""), "UTF-8") }
        val t = q["t"] ?: return null
        val u = q["u"]?.takeIf { it.startsWith("http://") } ?: return null
        return t to u
    }

    private fun esc(s: String) = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;")
    private fun attr(s: String) = esc(s).replace("'", "&#39;")
}
