package io.github.davidosanjoss.apollo

import org.json.JSONObject

/**
 * O que o celular sincroniza: workspaces (nome, cor, ordem) e favoritos. O resto do arquivo
 * (painéis, personalizações, preferências do computador, campos como ícone e hibernação) o
 * celular não usa: vai e volta como está na última versão sincronizada (`base`).
 *
 * `map`: workspace deste aparelho → workspace da nuvem, quando os ids diferem (o "Principal"
 * de cada aparelho vira o mesmo na primeira conexão). Sem entrada: o id é o mesmo.
 */
object SyncLocal {
    const val DEFAULT_HOME = "apollo://home"
    const val DEVICE_TABS_MAX = 100
    /** Aparelho que não sincroniza há mais que isso sai da lista (como no computador). */
    const val DEVICE_STALE_MS = 30L * 24 * 60 * 60_000

    /** Este aparelho na lista "abas de outros aparelhos". */
    data class ThisDevice(val id: String, val name: String)

    data class Device(val id: String, val name: String, val kind: String, val updatedAt: Long, val tabs: List<Pair<String, String>>)

    /** Os outros aparelhos da última sincronização, o mais recente primeiro. */
    @Suppress("UNCHECKED_CAST")
    fun otherDevices(base: SyncMerge.Data?, selfId: String?): List<Device> = base?.get("devices").orEmpty().mapNotNull { (id, v) ->
        if (id == selfId) return@mapNotNull null
        val r = v as? Map<String, Any?> ?: return@mapNotNull null
        val tabs = (r["tabs"] as? List<*>).orEmpty().mapNotNull { t -> (t as? Map<String, Any?>)?.let { (it["title"] as? String ?: "") to (it["url"] as? String ?: "") } }
        Device(id, r["name"] as? String ?: "Aparelho", r["kind"] as? String ?: "desktop", (r["updatedAt"] as? Number)?.toLong() ?: 0, tabs)
    }.sortedByDescending { it.updatedAt }

    fun parseMap(raw: String?): Map<String, String> = try {
        JSONObject(raw ?: "{}").let { o -> o.keys().asSequence().associateWith { o.getString(it) } }
    } catch (e: org.json.JSONException) { emptyMap() }

    fun mapToJson(map: Map<String, String>): String = JSONObject(map).toString()

    /** Primeira conexão a uma nuvem com dados: workspaces com o mesmo nome passam a ser o mesmo. */
    fun matchWorkspaces(model: BrowserModel, remote: SyncMerge.Data, map: Map<String, String>): Map<String, String> {
        val next = map.toMutableMap()
        val taken = next.values.toMutableSet()
        fun norm(s: String) = s.trim().lowercase()
        for (w in model.workspaces().filter { !it.temporary }) {
            if (next.containsKey(w.id) || remote["workspaces"].containsKey(w.id)) continue
            val match = remote["workspaces"].entries.firstOrNull { (id, r) -> id !in taken && norm((r as Map<*, *>)["name"] as? String ?: "") == norm(w.name) }
            if (match != null) { next[w.id] = match.key; taken += match.key }
        }
        return next
    }

    @Suppress("UNCHECKED_CAST")
    fun snapshot(model: BrowserModel, bookmarks: Bookmarks, base: SyncMerge.Data?, map: Map<String, String>,
                 device: ThisDevice? = null, now: Long = System.currentTimeMillis()): SyncMerge.Data {
        val d = SyncMerge.empty()
        val b = base?.copy()
        val kept = model.workspaces().filter { !it.temporary }
        kept.forEachIndexed { i, w ->
            val rid = map[w.id] ?: w.id
            val rec = (b?.get("workspaces")?.get(rid) as MutableMap<String, Any?>?) ?: linkedMapOf<String, Any?>(
                "home" to DEFAULT_HOME, "hibernateAfterMin" to 30, "hiddenHibernateMin" to 10,
            )
            rec["name"] = w.name; rec["color"] = w.color; rec["position"] = i
            d["workspaces"][rid] = rec
        }
        val keptIds = kept.map { it.id }.toSet()
        for (x in bookmarks.all()) {
            if (x.workspaceId !in keptIds) continue
            d["bookmarks"][x.id] = linkedMapOf<String, Any?>(
                "workspaceId" to (map[x.workspaceId] ?: x.workspaceId), "parentId" to x.parentId, "folder" to x.folder,
                "title" to x.title, "url" to x.url, "position" to x.position,
            )
        }
        if (b != null) for (col in listOf("panels", "customizations", "prefs")) d[col].putAll(b[col])
        if (device != null) {
            for ((id, v) in b?.get("devices").orEmpty()) {
                val at = ((v as? Map<String, Any?>)?.get("updatedAt") as? Number)?.toLong() ?: 0
                if (id != device.id && now - at < DEVICE_STALE_MS) d["devices"][id] = v
            }
            val tabs = kept.flatMap { model.tabsOf(it.id) }.filter { it.url.startsWith("http://") || it.url.startsWith("https://") }
                .take(DEVICE_TABS_MAX).map { linkedMapOf<String, Any?>("title" to it.title, "url" to it.url) }
            val before = b?.get("devices")?.get(device.id) as Map<String, Any?>?
            val unchanged = before != null && before["name"] == device.name && SyncMerge.same(before["tabs"], tabs)
            d["devices"][device.id] = linkedMapOf<String, Any?>("name" to device.name, "kind" to "android",
                "updatedAt" to (if (unchanged) (before!!["updatedAt"] as Number).toLong() else now), "tabs" to tabs)
        }
        return d
    }

    /** O que mexe na tela (fechar abas, apagar logins) fica com quem chama. */
    fun interface DeleteWorkspace { fun delete(localId: String) }

    @Suppress("UNCHECKED_CAST")
    fun apply(model: BrowserModel, bookmarks: Bookmarks, map: Map<String, String>, merged: SyncMerge.Data, ch: SyncMerge.Changes, deleteWorkspace: DeleteWorkspace) {
        val reverse = map.entries.associate { (l, r) -> r to l }
        fun local(id: String) = reverse[id] ?: id
        for (id in ch.upsert["workspaces"].orEmpty()) {
            val w = merged["workspaces"][id] as Map<String, Any?>
            model.putWorkspace(local(id), w["name"] as? String ?: "Workspace", w["color"] as? String ?: BrowserModel.COLORS[0])
        }
        model.orderWorkspaces(merged["workspaces"].entries.sortedBy { ((it.value as Map<*, *>)["position"] as Number).toInt() }.map { local(it.key) })
        for (id in ch.upsert["bookmarks"].orEmpty()) {
            val x = merged["bookmarks"][id] as Map<String, Any?>
            bookmarks.put(Bookmark(id, local(x["workspaceId"] as String), x["parentId"] as String?, x["folder"] == true,
                x["title"] as? String ?: "", x["url"] as? String ?: "", (x["position"] as Number).toInt()))
        }
        for (id in ch.remove["bookmarks"].orEmpty()) bookmarks.deleteRow(id)
        for (id in ch.remove["workspaces"].orEmpty()) deleteWorkspace.delete(local(id))
    }
}
