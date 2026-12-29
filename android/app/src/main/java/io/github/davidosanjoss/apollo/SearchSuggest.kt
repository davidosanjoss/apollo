package io.github.davidosanjoss.apollo

import org.json.JSONArray

/** Pesquisas sugeridas pelo Google, como no computador (src/main/search-suggest.ts). */
object SearchSuggest {
    const val API = "https://suggestqueries.google.com/complete/search?client=firefox&hl=pt-BR&ie=utf-8&oe=utf-8&q="
    const val MAX = 4

    /** Formato OpenSearch: ["texto", ["sugestão 1", …], …]. */
    fun parse(body: String, query: String): List<String> {
        val list = try { JSONArray(body).optJSONArray(1) } catch (e: Exception) { null } ?: return emptyList()
        val q = query.trim().lowercase()
        val out = mutableListOf<String>()
        for (i in 0 until list.length()) {
            val s = (list.opt(i) as? String)?.trim()?.take(200) ?: continue
            if (s.isEmpty() || s.lowercase() == q || s in out) continue
            out += s
            if (out.size >= MAX) break
        }
        return out
    }

    /** Endereço, caminho ou esquema não vão para o buscador. */
    fun worth(text: String): Boolean {
        val t = text.trim()
        return t.isNotEmpty() && t.length <= 200 && !Regex("^[a-z][a-z0-9+.-]*:", RegexOption.IGNORE_CASE).containsMatchIn(t) && !t.startsWith("/")
    }
}
