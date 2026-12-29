package io.github.davidosanjoss.apollo

import java.text.Normalizer

/**
 * Sugestões da barra de endereço, iguais às do computador (src/shared/suggest.ts; casos em
 * tests/fixtures/suggest-cases.json): site que completa a barra no topo, depois pesquisas
 * do buscador, depois histórico, favoritos e abas do workspace.
 */
object Suggest {
    enum class Kind(val json: String) { SEARCH("search"), HISTORY("history"), BOOKMARK("bookmark"), TAB("tab") }

    data class Item(val kind: Kind, val url: String, val title: String, val tabId: String? = null)
    data class Page(val url: String, val title: String, val id: String? = null)
    data class Inline(val text: String, val url: String)

    const val MAX_SUGGESTIONS = 10
    const val MAX_LOCAL = 6
    private val WEB = Regex("^https?://", RegexOption.IGNORE_CASE)
    private val MARKS = Regex("\\p{M}+")

    /** Minúsculas e sem acentos: "Configurações" ≈ "configuracoes". */
    fun fold(s: String): String = MARKS.replace(Normalizer.normalize(s, Normalizer.Form.NFD), "").lowercase()

    /** Endereço como se lê: sem esquema e sem "www." ("https://www.ufmg.br/x" → "ufmg.br/x"). */
    fun bareUrl(url: String): String {
        val u = url.replace(Regex("^https?://", RegexOption.IGNORE_CASE), "").replace(Regex("^www\\.", RegexOption.IGNORE_CASE), "")
        return decodeUri(u) ?: u
    }

    /** decodeURI do JavaScript: decodifica %XX em UTF-8, menos os reservados; malformado = null. */
    private fun decodeUri(s: String): String? {
        if ('%' !in s) return s
        val out = StringBuilder()
        var i = 0
        while (i < s.length) {
            if (s[i] != '%') { out.append(s[i]); i++; continue }
            val start = i
            val bytes = java.io.ByteArrayOutputStream()
            fun byteAt(j: Int): Int? = if (j + 2 < s.length + 0 && s[j] == '%') s.substring(j + 1, j + 3).toIntOrNull(16) else null
            val first = (if (i + 2 < s.length) byteAt(i) else null) ?: return null
            val n = when {
                first < 0x80 -> 1
                first and 0xE0 == 0xC0 -> 2
                first and 0xF0 == 0xE0 -> 3
                first and 0xF8 == 0xF0 -> 4
                else -> return null
            }
            for (k in 0 until n) {
                val b = (if (i + 2 < s.length) byteAt(i) else null) ?: return null
                if (k > 0 && b and 0xC0 != 0x80) return null
                bytes.write(b); i += 3
            }
            if (n == 1 && first.toChar() in ";/?:@&=+$,#") { out.append(s, start, i); continue }
            val decoder = Charsets.UTF_8.newDecoder()
            val text = try { decoder.decode(java.nio.ByteBuffer.wrap(bytes.toByteArray())).toString() } catch (e: Exception) { return null }
            out.append(text)
        }
        return out.toString()
    }

    private fun matches(words: List<String>, title: String, url: String): Boolean {
        val hay = fold("$title ${bareUrl(url)}")
        return words.all { it in hay }
    }

    /** Site cujo endereço começa com o que foi digitado (sem espaço). */
    private fun prefixOf(text: String, url: String): Boolean =
        !text.any { it.isWhitespace() } && bareUrl(url).lowercase().startsWith(text.lowercase())

    fun searchUrl(q: String) = Address.SEARCH_URL + Address.encodeUriComponent(q.trim())

    /** `history` já vem filtrado e ordenado (ver [History.search]). */
    fun build(
        text: String, history: List<Page>, bookmarks: List<Page>, tabs: List<Page>, searches: List<String> = emptyList(),
        limit: Int = MAX_SUGGESTIONS,
    ): List<Item> {
        val t = text.trim()
        val words = fold(t).split(Regex("\\s+")).filter { it.isNotEmpty() }
        if (words.isEmpty()) return emptyList()
        val all = (bookmarks.filter { WEB.containsMatchIn(it.url) }.map { Item(Kind.BOOKMARK, it.url, it.title) } +
            history.filter { WEB.containsMatchIn(it.url) }.map { Item(Kind.HISTORY, it.url, it.title) } +
            tabs.filter { WEB.containsMatchIn(it.url) }.map { Item(Kind.TAB, it.url, it.title, it.id) })
            .filter { it.kind == Kind.HISTORY || matches(words, it.title, it.url) }
        val prefixed = all.filter { prefixOf(t, it.url) }.sortedBy { bareUrl(it.url).length }
        val local = mutableListOf<Item>()
        val seen = mutableSetOf<String>()
        for (s in prefixed + all) {
            if (!seen.add(s.url.removeSuffix("/"))) continue
            local += s
            if (local.size >= minOf(MAX_LOCAL, limit)) break
        }
        val found = searches.map { Item(Kind.SEARCH, searchUrl(it), it) }
        val top = if (local.isNotEmpty() && prefixOf(t, local[0].url)) local.take(1) else emptyList()
        return (top + found + local.drop(top.size)).take(limit)
    }

    /** Completa até o fim do domínio ("you" → "youtube.com"); passado o domínio, o endereço inteiro. */
    fun inline(text: String, first: Item?): Inline? {
        if (first == null || first.kind == Kind.SEARCH || text.isEmpty() || text.any { it.isWhitespace() } || !prefixOf(text, first.url)) return null
        val bare = bareUrl(first.url)
        val u = try { java.net.URI(first.url) } catch (e: Exception) { return null }
        val rawHost = u.host ?: return null
        val hostPort = if (u.port >= 0) "$rawHost:${u.port}" else rawHost
        val host = hostPort.replace(Regex("^www\\.", RegexOption.IGNORE_CASE), "")
        val origin = "${u.scheme.lowercase()}://${hostPort.lowercase()}"
        if (text.length <= host.length) {
            if (text.length == host.length) return null
            return Inline(text + host.substring(text.length), "$origin/")
        }
        if (text.length >= bare.length) return null
        return Inline(text + bare.substring(text.length), first.url)
    }
}
