package io.github.davidosanjoss.apollo

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class BookmarksTest {
    private fun ids(): () -> String { var n = 0; return { "b${++n}" } }

    @Test
    fun pastasPosicoesEWorkspaces() {
        val b = Bookmarks(newId = ids())
        val uni = b.addFolder("ws1", "Faculdade")
        b.add("ws1", "Moodle", "https://moodle.ufmg.br/", uni.id)
        b.add("ws1", "Notícias", "https://g1.globo.com/")
        b.add("ws2", "Trabalho", "https://jira.example/")
        assertEquals(listOf("Faculdade", "Notícias"), b.children("ws1", null).map { it.title })
        assertEquals(listOf("Moodle"), b.children("ws1", uni.id).map { it.title })
        assertEquals("Moodle", b.find("ws1", "https://moodle.ufmg.br")?.title) // barra final não importa
        assertNull(b.find("ws2", "https://moodle.ufmg.br/")) // outro workspace
        // Pasta de outro workspace não vale: vai para o topo.
        assertNull(b.add("ws2", "X", "https://x.com/", uni.id).parentId)
    }

    @Test
    fun moverNaoDeixaPastaDentroDelaMesma() {
        val b = Bookmarks(newId = ids())
        val a = b.addFolder("w", "A")
        val sub = b.addFolder("w", "Sub", a.id)
        b.move(a.id, sub.id)
        assertNull(b.get(a.id)!!.parentId)
        assertEquals(listOf<String>(), b.folderTargets(a.id).map { it.title })
        val link = b.add("w", "L", "https://l.com/")
        b.move(link.id, sub.id)
        assertEquals(listOf("A", "Sub"), b.path(b.get(link.id)!!.parentId).map { it.title })
        assertEquals(listOf(0), b.children("w", null).map { it.position }) // renumerou o topo
    }

    @Test
    fun apagarPastaLevaOConteudoEIdaEVolta() {
        val b = Bookmarks(newId = ids())
        val a = b.addFolder("w", "A")
        b.add("w", "1", "https://1.com/", a.id)
        val keep = b.add("w", "2", "https://2.com/")
        val copy = Bookmarks.fromJson(b.toJson())
        assertEquals(b.all().toSet(), copy.all().toSet())
        b.remove(a.id)
        assertEquals(listOf(keep.id), b.all().map { it.id })
        assertEquals(0, b.get(keep.id)!!.position)
    }

    @Test
    fun arquivoComPaiSumidoVaiParaOTopo() {
        val json = org.json.JSONObject("""{"v":1,"bookmarks":{"x":{"workspaceId":"w","parentId":"sumiu","folder":false,"title":"X","url":"https://x.com/","position":3}}}""")
        assertNull(Bookmarks.fromJson(json).get("x")!!.parentId)
        assertEquals(0, Bookmarks.fromJson(org.json.JSONObject("{}")).all().size)
    }
}
