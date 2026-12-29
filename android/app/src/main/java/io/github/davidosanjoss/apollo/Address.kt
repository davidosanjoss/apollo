package io.github.davidosanjoss.apollo

// Converte o que foi digitado na barra de endereço em URL (ou pesquisa). Mesma regra do
// computador (src/shared/url.ts); os casos de teste são os mesmos (tests/fixtures/address-cases.json).
object Address {
    const val SEARCH_URL = "https://www.google.com/search?q="

    // Esquemas reconhecidos sem "//" (about:blank, mailto:x). Qualquer outro "algo:" sem "//"
    // é texto: "localhost:3000", "example.com:8443" e "c++: dúvida" não são esquemas.
    private val BARE_SCHEMES = Regex("^(about|data|mailto|view-source|javascript|tel):", RegexOption.IGNORE_CASE)
    private val WITH_AUTHORITY = Regex("^[a-z][a-z0-9+.-]*://", RegexOption.IGNORE_CASE)
    private val IPV4 = Regex("^(\\d{1,3}\\.){3}\\d{1,3}(:\\d{1,5})?(/.*)?$")
    private val LOCALHOST = Regex("^localhost(:\\d{1,5})?(/.*)?$", RegexOption.IGNORE_CASE)
    private val DOMAIN = Regex("^[^\\s/:]+\\.[a-z]{2,}(:\\d{1,5})?(/.*)?$", RegexOption.IGNORE_CASE)
    private val SPACE = Regex("\\s")

    fun normalize(input: String): String? {
        val text = input.trim()
        if (text.isEmpty()) return null
        if (WITH_AUTHORITY.containsMatchIn(text) || BARE_SCHEMES.containsMatchIn(text)) return text
        if (SPACE.containsMatchIn(text)) return SEARCH_URL + encodeUriComponent(text)
        if (LOCALHOST.matches(text) || IPV4.matches(text)) return "http://$text"
        if (DOMAIN.matches(text)) return "https://$text"
        return SEARCH_URL + encodeUriComponent(text)
    }

    /** Igual ao encodeURIComponent do JavaScript (o URLEncoder do Java troca espaço por "+"). */
    fun encodeUriComponent(s: String): String {
        val out = StringBuilder()
        for (b in s.toByteArray(Charsets.UTF_8)) {
            val c = b.toInt() and 0xff
            val ch = c.toChar()
            if (c < 0x80 && (ch.isLetterOrDigit() || ch in "-_.!~*'()")) out.append(ch)
            else out.append('%').append("0123456789ABCDEF"[c shr 4]).append("0123456789ABCDEF"[c and 0xf])
        }
        return out.toString()
    }
}
