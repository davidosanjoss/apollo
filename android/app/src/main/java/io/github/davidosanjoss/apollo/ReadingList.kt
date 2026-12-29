package io.github.davidosanjoss.apollo

import org.json.JSONArray
import org.json.JSONObject

/** Ler depois, por workspace (como no computador): não lidos primeiro; abrir pela lista marca como lido. */
class ReadingList(items: Collection<Item> = emptyList(), private val newId: () -> String = { java.util.UUID.randomUUID().toString() }, private val now: () -> Long = System::currentTimeMillis) {
    data class Item(val id: String, val workspaceId: String, val url: String, val title: String, val addedAt: Long, val readAt: Long?)

    private val items = items.toMutableList()

    fun list(workspaceId: String): List<Item> = items.filter { it.workspaceId == workspaceId }
        .sortedWith(compareBy<Item> { it.readAt != null }.thenByDescending { it.readAt ?: it.addedAt })

    fun byUrl(workspaceId: String, url: String): Item? = items.firstOrNull { it.workspaceId == workspaceId && it.url == url }

    /** Já está na lista: volta para "não lido" e para o topo. */
    fun add(workspaceId: String, url: String, title: String): Item {
        byUrl(workspaceId, url)?.let { old -> items.remove(old) }
        return Item(newId(), workspaceId, url, title.ifBlank { url }, now(), null).also { items += it }
    }

    fun mark(id: String, read: Boolean) {
        val i = items.indexOfFirst { it.id == id }
        if (i >= 0) items[i] = items[i].copy(readAt = if (read) now() else null)
    }

    fun remove(id: String) { items.removeAll { it.id == id } }
    fun clearRead(workspaceId: String) { items.removeAll { it.workspaceId == workspaceId && it.readAt != null } }
    fun removeWorkspace(workspaceId: String) { items.removeAll { it.workspaceId == workspaceId } }
    fun unread(workspaceId: String) = items.count { it.workspaceId == workspaceId && it.readAt == null }

    fun toJson(): JSONObject = JSONObject().put("v", 1).put("items", JSONArray(items.map {
        JSONObject().put("id", it.id).put("workspaceId", it.workspaceId).put("url", it.url).put("title", it.title)
            .put("addedAt", it.addedAt).put("readAt", it.readAt ?: JSONObject.NULL)
    }))

    companion object {
        fun fromJson(o: JSONObject?): ReadingList {
            val a = o?.optJSONArray("items") ?: return ReadingList()
            return ReadingList((0 until a.length()).mapNotNull { i ->
                a.optJSONObject(i)?.let {
                    Item(it.getString("id"), it.getString("workspaceId"), it.getString("url"), it.optString("title"),
                        it.getLong("addedAt"), if (it.isNull("readAt")) null else it.getLong("readAt"))
                }
            })
        }
    }
}
