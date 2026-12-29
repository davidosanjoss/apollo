package io.github.davidosanjoss.apollo

import java.net.URLDecoder

/** Nome do arquivo baixado: do Content-Disposition, senão do endereço; seguro como no computador. */
object DownloadNames {
    /** Mesma regra do computador (src/main/download-names.ts): sem pastas nem caracteres proibidos. */
    fun safe(name: String): String {
        val clean = name.replace(Regex("[\\u0000-\\u001f<>:\"/\\\\|?*]"), "_")
            .replace(Regex("^[.\\s]+|[.\\s]+$"), "").take(200)
        return clean.ifEmpty { "download" }
    }

    /**
     * @param extensionFor extensão para um tipo MIME (no Android, MimeTypeMap), usada quando o
     * nome não tem extensão (ex.: "relatorio" com application/pdf → "relatorio.pdf").
     */
    fun of(contentDisposition: String?, url: String, mime: String?, extensionFor: (String) -> String? = { null }): String {
        val name = fromDisposition(contentDisposition) ?: fromUrl(url) ?: "download"
        val safe = safe(name)
        if (safe.contains('.') || mime.isNullOrBlank()) return safe
        val ext = extensionFor(mime.substringBefore(';').trim().lowercase()) ?: return safe
        return "$safe.$ext"
    }

    private fun fromDisposition(h: String?): String? {
        if (h.isNullOrBlank()) return null
        // filename*=UTF-8''nome%20com%20acento.pdf (RFC 5987) vale mais que filename=
        Regex("filename\\*\\s*=\\s*([^']*)'[^']*'([^;]+)", RegexOption.IGNORE_CASE).find(h)?.let { m ->
            val charset = m.groupValues[1].ifBlank { "UTF-8" }
            return try { URLDecoder.decode(m.groupValues[2].trim().replace("+", "%2B"), charset) } catch (e: Exception) { null }
        }
        Regex("filename\\s*=\\s*\"((?:[^\"\\\\]|\\\\.)*)\"", RegexOption.IGNORE_CASE).find(h)?.let { return it.groupValues[1].replace(Regex("\\\\(.)"), "$1") }
        Regex("filename\\s*=\\s*([^;]+)", RegexOption.IGNORE_CASE).find(h)?.let { return it.groupValues[1].trim() }
        return null
    }

    private fun fromUrl(url: String): String? {
        val path = url.substringBefore('#').substringBefore('?').substringAfter("://", "").substringAfter('/', "")
        val last = path.substringAfterLast('/')
        if (last.isBlank()) return null
        return try { URLDecoder.decode(last.replace("+", "%2B"), "UTF-8") } catch (e: Exception) { last }
    }
}
