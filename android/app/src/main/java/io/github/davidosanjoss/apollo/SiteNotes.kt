package io.github.davidosanjoss.apollo

import org.json.JSONArray
import org.json.JSONObject

/** Notas por site, por workspace (como no computador): vale para todas as páginas do site. */
class SiteNotes(items: Collection<Note> = emptyList(), private val now: () -> Long = System::currentTimeMillis) {
    data class Note(val workspaceId: String, val site: String, val text: String, val updatedAt: Long)

    private val notes = items.associateBy { it.workspaceId to it.site }.toMutableMap()

    fun get(workspaceId: String, site: String?): Note? = site?.let { notes[workspaceId to it] }

    /** Texto vazio (ou só espaços) apaga a nota. */
    fun set(workspaceId: String, site: String, text: String) {
        if (text.isBlank()) { notes.remove(workspaceId to site); return }
        notes[workspaceId to site] = Note(workspaceId, site, text.take(MAX), now())
    }

    /** Mais recentes primeiro. */
    fun list(workspaceId: String): List<Note> = notes.values.filter { it.workspaceId == workspaceId }.sortedByDescending { it.updatedAt }

    fun removeWorkspace(workspaceId: String) { notes.keys.removeAll { it.first == workspaceId } }

    fun toJson(): JSONObject = JSONObject().put("v", 1).put("notes", JSONArray(notes.values.map {
        JSONArray().put(it.workspaceId).put(it.site).put(it.text).put(it.updatedAt)
    }))

    companion object {
        /** Limite de uma nota (caracteres), o mesmo do computador. */
        const val MAX = 20_000

        fun fromJson(o: JSONObject?): SiteNotes {
            val a = o?.optJSONArray("notes") ?: return SiteNotes()
            return SiteNotes((0 until a.length()).mapNotNull { i ->
                a.optJSONArray(i)?.let { Note(it.getString(0), it.getString(1), it.getString(2), it.getLong(3)) }
            })
        }
    }
}
