package io.github.davidosanjoss.apollo

import org.json.JSONObject

/**
 * Favoritos com pastas, por workspace. O registro é o mesmo da sincronização do computador
 * (SyncBookmark em src/main/sync/merge.ts), para a etapa 5 só levar e trazer.
 */
data class Bookmark(
    val id: String,
    val workspaceId: String,
    val parentId: String?,
    val folder: Boolean,
    val title: String,
    val url: String,
    val position: Int,
)

class Bookmarks(items: Collection<Bookmark> = emptyList(), private val newId: () -> String = { java.util.UUID.randomUUID().toString() }) {
    private val byId = LinkedHashMap<String, Bookmark>().apply { items.forEach { put(it.id, it) } }

    fun all(): List<Bookmark> = byId.values.toList()
    fun get(id: String?): Bookmark? = id?.let { byId[it] }

    fun children(workspaceId: String, parentId: String?): List<Bookmark> =
        byId.values.filter { it.workspaceId == workspaceId && it.parentId == parentId }.sortedWith(compareBy({ it.position }, { it.title }))

    /** Favoritos (não pastas) do workspace, para as sugestões. */
    fun links(workspaceId: String): List<Bookmark> = byId.values.filter { it.workspaceId == workspaceId && !it.folder }

    private fun key(url: String) = url.removeSuffix("/")
    fun find(workspaceId: String, url: String): Bookmark? = links(workspaceId).firstOrNull { key(it.url) == key(url) }

    fun add(workspaceId: String, title: String, url: String, parentId: String? = null): Bookmark =
        insert(Bookmark(newId(), workspaceId, validParent(workspaceId, parentId), false, title.trim().ifEmpty { url }, url, 0))

    fun addFolder(workspaceId: String, title: String, parentId: String? = null): Bookmark =
        insert(Bookmark(newId(), workspaceId, validParent(workspaceId, parentId), true, title.trim().ifEmpty { "Nova pasta" }, "", 0))

    private fun validParent(workspaceId: String, parentId: String?) =
        parentId?.takeIf { byId[it]?.let { p -> p.folder && p.workspaceId == workspaceId } == true }

    private fun insert(b: Bookmark): Bookmark {
        val placed = b.copy(position = children(b.workspaceId, b.parentId).size)
        byId[placed.id] = placed
        return placed
    }

    fun edit(id: String, title: String, url: String? = null) {
        val b = byId[id] ?: return
        byId[id] = b.copy(title = title.trim().ifEmpty { b.title }, url = if (b.folder) "" else (url?.trim()?.ifEmpty { null } ?: b.url))
    }

    /** Pastas para onde dá para mover (nunca a própria nem as de dentro dela). */
    fun folderTargets(id: String): List<Bookmark> {
        val b = byId[id] ?: return emptyList()
        return byId.values.filter { it.folder && it.workspaceId == b.workspaceId && it.id != id && !isInside(it.id, id) }
            .sortedBy { path(it.id).joinToString("/") { p -> p.title } }
    }

    private fun isInside(id: String, ancestor: String): Boolean {
        var cur = byId[id]?.parentId
        var guard = 0
        while (cur != null && guard++ < 1000) { if (cur == ancestor) return true; cur = byId[cur]?.parentId }
        return false
    }

    fun move(id: String, parentId: String?) {
        val b = byId[id] ?: return
        if (parentId == b.parentId) return
        if (parentId != null && (parentId == id || isInside(parentId, id) || validParent(b.workspaceId, parentId) == null)) return
        byId.remove(id)
        renumber(b.workspaceId, b.parentId)
        insert(b.copy(parentId = parentId))
    }

    /** Pasta: some com tudo o que tem dentro. */
    fun remove(id: String) {
        val b = byId[id] ?: return
        val gone = byId.values.filter { it.id == id || isInside(it.id, id) }.map { it.id }
        gone.forEach { byId.remove(it) }
        renumber(b.workspaceId, b.parentId)
    }

    /** Sincronização: grava o registro como veio (id, pasta e posição já resolvidos na mesclagem). */
    fun put(b: Bookmark) { byId[b.id] = b }
    fun deleteRow(id: String) { byId.remove(id) }

    fun removeWorkspace(workspaceId: String) { byId.values.removeAll { it.workspaceId == workspaceId } }

    private fun renumber(workspaceId: String, parentId: String?) {
        children(workspaceId, parentId).forEachIndexed { i, c -> byId[c.id] = c.copy(position = i) }
    }

    /** Pastas do topo até a pasta `id` (inclusive). */
    fun path(id: String?): List<Bookmark> {
        val out = mutableListOf<Bookmark>()
        var cur = get(id)
        while (cur != null && out.size < 1000) { out.add(0, cur); cur = get(cur.parentId) }
        return out
    }

    fun toJson(): JSONObject = JSONObject().apply {
        put("v", 1)
        put("bookmarks", JSONObject().apply {
            for (b in byId.values) put(b.id, JSONObject().apply {
                put("workspaceId", b.workspaceId); put("parentId", b.parentId ?: JSONObject.NULL); put("folder", b.folder)
                put("title", b.title); put("url", b.url); put("position", b.position)
            })
        })
    }

    companion object {
        fun fromJson(o: JSONObject?): Bookmarks {
            val map = o?.optJSONObject("bookmarks") ?: return Bookmarks()
            val list = map.keys().asSequence().mapNotNull { id ->
                val b = map.optJSONObject(id) ?: return@mapNotNull null
                Bookmark(id, b.optString("workspaceId"), if (b.isNull("parentId")) null else b.optString("parentId"),
                    b.optBoolean("folder"), b.optString("title"), b.optString("url"), b.optInt("position"))
            }.filter { it.workspaceId.isNotEmpty() }.toList()
            // Pai sumido (arquivo estragado): vai para o topo.
            val ids = list.map { it.id }.toSet()
            return Bookmarks(list.map { if (it.parentId != null && it.parentId !in ids) it.copy(parentId = null) else it })
        }
    }
}
