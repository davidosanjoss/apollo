package io.github.davidosanjoss.apollo

import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

class SuggestTest {
    /** Fontes trazem o id da aba em "id"; as sugestões esperadas, em "tabId". */
    private fun pages(a: JSONArray) = (0 until a.length()).map { a.getJSONObject(it) }
        .map { Suggest.Page(it.getString("url"), it.getString("title"), (it.optString("id").ifEmpty { it.optString("tabId") }).ifEmpty { null }) }

    /** Os mesmos casos do computador (gerados pelo src/shared/suggest.ts). */
    @Test
    fun casosCompartilhadosComOComputador() {
        val file = generateSequence(File("").absoluteFile) { it.parentFile }
            .map { File(it, "tests/fixtures/suggest-cases.json") }.first { it.exists() }
        val cases = JSONArray(file.readText())
        assert(cases.length() >= 10)
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val name = c.getString("name")
            val src = c.getJSONObject("sources")
            val searches = src.optJSONArray("searches")?.let { a -> (0 until a.length()).map { a.getString(it) } } ?: emptyList()
            val got = Suggest.build(c.getString("text"), pages(src.getJSONArray("history")), pages(src.getJSONArray("bookmarks")), pages(src.getJSONArray("tabs")), searches)
            val expected = pages(c.getJSONArray("expected")).zip(c.getJSONArray("expected").let { a -> (0 until a.length()).map { a.getJSONObject(it).getString("kind") } })
            assertEquals(name, expected.map { (p, k) -> listOf(k, p.url, p.title, p.id) }, got.map { listOf(it.kind.json, it.url, it.title, it.tabId) })
            val inline = Suggest.inline(c.getString("text").trim(), got.firstOrNull())
            val exp = if (c.isNull("inline")) null else c.getJSONObject("inline").let { Suggest.Inline(it.getString("text"), it.getString("url")) }
            assertEquals("$name (completar)", exp, inline)
        }
    }

    @Test
    fun enderecoComoSeLe() {
        assertEquals("ufmg.br/x", Suggest.bareUrl("https://www.ufmg.br/x"))
        assertEquals("pt.wikipedia.org/wiki/Cálculo", Suggest.bareUrl("https://pt.wikipedia.org/wiki/C%C3%A1lculo"))
        assertEquals("a.com/?q=a%26b", Suggest.bareUrl("https://a.com/?q=a%26b")) // reservado continua codificado
        assertEquals("a.com/%E0%A4%A", Suggest.bareUrl("https://a.com/%E0%A4%A")) // malformado: como está
        assertEquals("configuracoes", Suggest.fold("Configurações"))
    }
}
