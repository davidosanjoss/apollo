package io.github.davidosanjoss.apollo

import org.json.JSONArray
import org.json.JSONObject

/** Histórico por workspace (nunca no Anônimo), como no computador (Store.recordVisit/searchHistory). */
data class Visit(val workspaceId: String, val url: String, val title: String, val visits: Int, val lastVisit: Long)

class History(items: Collection<Visit> = emptyList()) {
    private val map = LinkedHashMap<String, Visit>().apply { items.forEach { put(key(it.workspaceId, it.url), it) } }
    private fun key(ws: String, url: String) = "$ws\n$url"

    fun size() = map.size

    fun record(workspaceId: String, url: String, title: String, now: Long = System.currentTimeMillis()) {
        if (!WEB.containsMatchIn(url)) return
        val k = key(workspaceId, url)
        val old = map[k]
        map[k] = if (old == null) Visit(workspaceId, url, title, 1, now)
        else old.copy(visits = old.visits + 1, lastVisit = now, title = title.ifEmpty { old.title })
    }

    /** O título chega depois da navegação. */
    fun setTitle(workspaceId: String, url: String, title: String) {
        val k = key(workspaceId, url)
        map[k]?.let { if (title.isNotEmpty()) map[k] = it.copy(title = title) }
    }

    private fun words(query: String) = Suggest.fold(query).split(Regex("\\s+")).filter { it.isNotEmpty() }.take(8)
    private fun matches(v: Visit, words: List<String>): Boolean {
        val hay = Suggest.fold("${v.title} ${Suggest.bareUrl(v.url)}")
        return words.all { it in hay }
    }

    /** Para as sugestões: cada palavra no título ou no endereço; mais visitado e mais recente primeiro. */
    fun search(workspaceId: String, query: String, limit: Int = 8, now: Long = System.currentTimeMillis()): List<Visit> {
        val w = words(query)
        if (w.isEmpty()) return emptyList()
        return map.values.filter { it.workspaceId == workspaceId && matches(it, w) }
            .sortedByDescending { it.visits / (1.0 + (now - it.lastVisit) / 86_400_000.0) }
            .take(limit)
    }

    /** Tela de histórico: mais recentes primeiro (filtrado, se houver palavras). */
    fun recent(workspaceId: String, query: String = "", limit: Int = 300): List<Visit> {
        val w = words(query)
        return map.values.filter { it.workspaceId == workspaceId && (w.isEmpty() || matches(it, w)) }
            .sortedByDescending { it.lastVisit }.take(limit)
    }

    fun delete(workspaceId: String, url: String) { map.remove(key(workspaceId, url)) }
    fun clearWorkspace(workspaceId: String) { map.values.removeAll { it.workspaceId == workspaceId } }
    fun clear() = map.clear()

    /** Só os últimos `maxAgeDays` e, por workspace, os `maxPerWorkspace` mais recentes. */
    fun prune(maxAgeDays: Int = 90, maxPerWorkspace: Int = 5000, now: Long = System.currentTimeMillis()) {
        map.values.removeAll { it.lastVisit < now - maxAgeDays * 86_400_000L }
        map.values.groupBy { it.workspaceId }.values.forEach { list ->
            list.sortedByDescending { it.lastVisit }.drop(maxPerWorkspace).forEach { map.remove(key(it.workspaceId, it.url)) }
        }
    }

    fun toJson(): JSONObject = JSONObject().apply {
        put("v", 1)
        put("visits", JSONArray().apply {
            for (v in map.values) put(JSONArray(listOf(v.workspaceId, v.url, v.title, v.visits, v.lastVisit)))
        })
    }

    companion object {
        private val WEB = Regex("^https?://", RegexOption.IGNORE_CASE)

        fun fromJson(o: JSONObject?): History {
            val a = o?.optJSONArray("visits") ?: return History()
            return History((0 until a.length()).mapNotNull { i ->
                val r = a.optJSONArray(i) ?: return@mapNotNull null
                Visit(r.optString(0), r.optString(1), r.optString(2), r.optInt(3, 1), r.optLong(4))
            }.filter { it.workspaceId.isNotEmpty() && it.url.isNotEmpty() })
        }
    }
}
