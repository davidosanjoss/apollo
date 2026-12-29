package io.github.davidosanjoss.apollo

import org.json.JSONArray
import org.json.JSONObject

/**
 * Dados sincronizados e a mesclagem em três vias, iguais às do computador
 * (src/main/sync/merge.ts). Cada coleção é um mapa id → registro (JSON simples); campos que o
 * celular não conhece passam intactos. Casos em tests/fixtures/sync-merge-cases.json.
 */
object SyncMerge {
    val COLLECTIONS = listOf("workspaces", "bookmarks", "panels", "customizations", "prefs", "devices")

    /** coleção → id → registro (Map<String, Any?> ou, em prefs, String). */
    class Data(val c: Map<String, MutableMap<String, Any?>> = COLLECTIONS.associateWith { linkedMapOf() }) {
        operator fun get(col: String): MutableMap<String, Any?> = c.getValue(col)
        fun copy(): Data = Data(COLLECTIONS.associateWith { col -> LinkedHashMap(get(col).mapValues { deepCopy(it.value) }) })
        fun toJson(): JSONObject = JSONObject().put("v", 1).also { o -> for (col in COLLECTIONS) o.put(col, toJsonValue(get(col))) }
        override fun equals(other: Any?) = other is Data && COLLECTIONS.all { same(get(it), other[it]) }
        override fun hashCode() = 0
        override fun toString() = toJson().toString()
    }

    fun empty() = Data()

    /** Valida o que veio da nuvem: formato inesperado = erro, nunca aplicar lixo. */
    fun parse(json: JSONObject): Data {
        if (json.optInt("v") != 1) throw IllegalStateException("formato de sincronização desconhecido")
        val d = Data()
        for (col in COLLECTIONS) {
            // "devices" veio depois (1.4): arquivo de versão anterior não tem.
            if (col == "devices" && !json.has(col)) continue
            val o = json.optJSONObject(col) ?: throw IllegalStateException("coleção inválida: $col")
            for (k in o.keys()) d[col][k] = fromJson(o.get(k))
        }
        return dropOrphans(d)
    }

    @Suppress("UNCHECKED_CAST")
    fun fromJson(v: Any?): Any? = when (v) {
        null, JSONObject.NULL -> null
        is JSONObject -> linkedMapOf<String, Any?>().also { m -> for (k in v.keys()) m[k] = fromJson(v.get(k)) }
        is JSONArray -> (0 until v.length()).map { fromJson(v.get(it)) }
        else -> v
    }

    @Suppress("UNCHECKED_CAST")
    fun toJsonValue(v: Any?): Any = when (v) {
        null -> JSONObject.NULL
        is Map<*, *> -> JSONObject().also { o -> for ((k, x) in v) o.put(k as String, toJsonValue(x)) }
        is List<*> -> JSONArray(v.map { toJsonValue(it) })
        else -> v
    }

    @Suppress("UNCHECKED_CAST")
    private fun deepCopy(v: Any?): Any? = when (v) {
        is Map<*, *> -> LinkedHashMap((v as Map<String, Any?>).mapValues { deepCopy(it.value) })
        is List<*> -> v.map { deepCopy(it) }
        else -> v
    }

    /** Igualdade estrutural; números comparados pelo valor (30 == 30.0, como no JS). */
    fun same(a: Any?, b: Any?): Boolean = when {
        a === b -> true
        a == null || b == null -> false
        a is Number && b is Number -> a.toDouble() == b.toDouble()
        a is Map<*, *> && b is Map<*, *> -> a.size == b.size && a.keys.all { b.containsKey(it) && same(a[it], b[it]) }
        a is List<*> && b is List<*> -> a.size == b.size && a.indices.all { same(a[it], b[it]) }
        else -> a == b
    }

    private val ABSENT = Any()

    private fun merge3Map(base: Map<String, Any?>, local: Map<String, Any?>, remote: Map<String, Any?>, preferLocal: Boolean): MutableMap<String, Any?> {
        val out = linkedMapOf<String, Any?>()
        for (id in LinkedHashSet(base.keys + local.keys + remote.keys)) {
            val b = if (base.containsKey(id)) base[id] else ABSENT
            val l = if (local.containsKey(id)) local[id] else ABSENT
            val r = if (remote.containsKey(id)) remote[id] else ABSENT
            fun eq(x: Any?, y: Any?) = if (x === ABSENT || y === ABSENT) x === y else same(x, y)
            val v = when {
                eq(l, r) -> l
                eq(l, b) -> r // só o outro lado mudou (ou apagou, ou criou)
                eq(r, b) -> l // só este aparelho mudou
                l === ABSENT || r === ABSENT -> if (l !== ABSENT) l else r // apagado de um lado e editado do outro: fica a edição
                else -> if (preferLocal) l else r // os dois mudaram
            }
            if (v !== ABSENT) out[id] = v
        }
        return out
    }

    /** preferLocal=false na primeira conexão deste aparelho (a nuvem já tem os dados "de verdade"). */
    fun merge3(base: Data, local: Data, remote: Data, preferLocal: Boolean = true): Data {
        val out = Data(COLLECTIONS.associateWith { merge3Map(base[it], local[it], remote[it], preferLocal) })
        return normalizePositions(dropOrphans(out.copy()))
    }

    @Suppress("UNCHECKED_CAST")
    private fun rec(v: Any?) = v as MutableMap<String, Any?>
    private fun pos(v: Any?) = (rec(v)["position"] as? Number)?.toDouble() ?: 0.0

    /** Posições 0..n em cada nível; empate desempatado pelo id (todos chegam à mesma ordem). */
    fun normalizePositions(d: Data): Data {
        fun renumber(items: List<Map.Entry<String, Any?>>) =
            items.sortedWith(compareBy<Map.Entry<String, Any?>> { pos(it.value) }.thenBy { it.key })
                .forEachIndexed { i, e -> rec(e.value)["position"] = i }
        renumber(d["workspaces"].entries.toList())
        d["bookmarks"].entries.groupBy { "${rec(it.value)["workspaceId"]}|${rec(it.value)["parentId"] ?: ""}" }.values.forEach { renumber(it) }
        renumber(d["panels"].entries.toList())
        return d
    }

    /** Favoritos/painéis de workspace que não existe mais, e favoritos em pasta que sumiu, saem. */
    fun dropOrphans(d: Data): Data {
        d["bookmarks"].entries.removeAll { !d["workspaces"].containsKey(rec(it.value)["workspaceId"]) }
        d["panels"].entries.removeAll { !d["workspaces"].containsKey(rec(it.value)["workspaceId"]) }
        do {
            val gone = d["bookmarks"].filter { (_, v) ->
                val parent = rec(v)["parentId"] as String?
                parent != null && (d["bookmarks"][parent]?.let { rec(it)["folder"] != true } ?: true)
            }.keys
            gone.forEach { d["bookmarks"].remove(it) }
        } while (gone.isNotEmpty())
        return d
    }

    data class Changes(val upsert: Map<String, List<String>>, val remove: Map<String, List<String>>) {
        val any get() = upsert.isNotEmpty() || remove.isNotEmpty()
    }

    /** O que aplicar em `from` para chegar a `to` (ids por coleção). */
    fun diff(from: Data, to: Data): Changes {
        val up = linkedMapOf<String, List<String>>()
        val rm = linkedMapOf<String, List<String>>()
        for (col in COLLECTIONS) {
            val f = from[col]; val t = to[col]
            t.keys.filter { !f.containsKey(it) || !same(f[it], t[it]) }.takeIf { it.isNotEmpty() }?.let { up[col] = it }
            f.keys.filter { !t.containsKey(it) }.takeIf { it.isNotEmpty() }?.let { rm[col] = it }
        }
        return Changes(up, rm)
    }
}
