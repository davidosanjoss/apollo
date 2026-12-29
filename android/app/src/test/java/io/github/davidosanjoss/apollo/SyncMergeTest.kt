package io.github.davidosanjoss.apollo

import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

class SyncMergeTest {
    /** Os mesmos casos do computador (gerados pelo src/main/sync/merge.ts). */
    @Test
    fun casosCompartilhadosComOComputador() {
        val file = generateSequence(File("").absoluteFile) { it.parentFile }
            .map { File(it, "tests/fixtures/sync-merge-cases.json") }.first { it.exists() }
        val cases = JSONArray(file.readText())
        assert(cases.length() >= 10)
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val name = c.getString("name")
            val base = SyncMerge.parse(c.getJSONObject("base"))
            val local = SyncMerge.parse(c.getJSONObject("local"))
            val remote = SyncMerge.parse(c.getJSONObject("remote"))
            val merged = SyncMerge.merge3(base, local, remote, c.getString("prefer") == "local")
            assertEquals(name, SyncMerge.parse(c.getJSONObject("merged")), merged)
            val d = SyncMerge.diff(local, merged)
            val exp = c.getJSONObject("diff")
            fun ids(o: JSONObject) = o.keys().asSequence().associateWith { k -> o.getJSONArray(k).let { a -> (0 until a.length()).map { a.getString(it) }.sorted() } }
            assertEquals("$name (upsert)", ids(exp.getJSONObject("upsert")), d.upsert.mapValues { it.value.sorted() })
            assertEquals("$name (remove)", ids(exp.getJSONObject("remove")), d.remove.mapValues { it.value.sorted() })
            // As entradas não mudam (a normalização trabalha numa cópia).
            assertEquals(name, SyncMerge.parse(c.getJSONObject("local")), local)
        }
    }

    @Test
    fun posicoesExatas() {
        val c = JSONArray(generateSequence(File("").absoluteFile) { it.parentFile }
            .map { File(it, "tests/fixtures/sync-merge-cases.json") }.first { it.exists() }.readText())
            .let { a -> (0 until a.length()).map { a.getJSONObject(it) } }.first { it.getString("name").startsWith("posições iguais") }
        val merged = SyncMerge.merge3(SyncMerge.parse(c.getJSONObject("base")), SyncMerge.parse(c.getJSONObject("local")), SyncMerge.parse(c.getJSONObject("remote")))
        assertEquals(listOf("m" to 0, "a" to 1, "z" to 2), merged["workspaces"].map { (k, v) -> k to (v as Map<*, *>)["position"] }.sortedBy { it.second as Int })
    }
}
