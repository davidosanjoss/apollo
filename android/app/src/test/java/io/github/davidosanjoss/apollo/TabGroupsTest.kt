package io.github.davidosanjoss.apollo

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TabGroupsTest {
    private fun model(): BrowserModel { var n = 0; return BrowserModel { "id${++n}" } }

    @Test
    fun grupoJuntaAsAbasNaListaEsomeQuandoEsvazia() {
        val m = model()
        val ws = m.activeWorkspaceId
        val a = m.activeTab()
        val b = m.newTab("https://b.com/", atEnd = true)
        val c = m.newTab("https://c.com/", atEnd = true)
        val g = m.createGroup("Faculdade", listOf(a.id, c.id))!!
        assertEquals(listOf(a.id to g.id, c.id to g.id, b.id to null), m.listed(ws).map { (gr, t) -> t.id to gr?.id })
        m.renameGroup(g.id, "UFPE"); m.toggleGroup(g.id)
        assertEquals("UFPE", m.group(g.id)!!.name)
        assertEquals(true, m.group(g.id)!!.collapsed)
        m.setGroup(a.id, null)
        m.closeTab(c.id)
        assertNull(m.group(g.id)) // vazio: some
    }

    @Test
    fun fecharOGrupoFechaAsAbas() {
        val m = model()
        val b = m.newTab("https://b.com/", atEnd = true)
        val c = m.newTab("https://c.com/", atEnd = true)
        val g = m.createGroup("X", listOf(b.id, c.id))!!
        val fx = m.closeGroup(g.id)
        assertEquals(setOf(b.id, c.id), fx.closedTabs.toSet())
        assertEquals(1, m.tabsOf(m.activeWorkspaceId).size)
        assertEquals(emptyList<TabGroup>(), m.groupsOf(m.activeWorkspaceId))
    }

    @Test
    fun desfazerMantemAsAbas() {
        val m = model()
        val b = m.newTab("https://b.com/", atEnd = true)
        val g = m.createGroup("X", listOf(b.id))!!
        m.ungroup(g.id)
        assertNull(m.tab(b.id)!!.groupId)
        assertEquals(2, m.tabsOf(m.activeWorkspaceId).size)
    }

    @Test
    fun abaDeOutroWorkspaceNaoEntra() {
        val m = model()
        val a = m.activeTab()
        val g = m.createGroup("X", listOf(a.id))!!
        val other = m.createWorkspace("Outro")
        val t = m.tabsOf(other.id).first()
        m.setGroup(t.id, g.id)
        assertNull(m.tab(t.id)!!.groupId)
    }

    @Test
    fun gravaEAbreComOsGrupos() {
        val m = model()
        val b = m.newTab("https://b.com/", atEnd = true)
        val g = m.createGroup("Leitura", listOf(b.id))!!
        m.toggleGroup(g.id)
        val back = BrowserModel.fromJson(m.toJson())
        assertEquals(m.group(g.id), back.group(g.id))
        assertEquals(g.id, back.tab(b.id)!!.groupId)
        // Grupo do Anônimo não vai para o disco.
        val inc = m.openIncognito("https://x.com/")
        m.createGroup("Secreto", listOf(inc.id))
        val saved = BrowserModel.fromJson(m.toJson())
        assertEquals(listOf("Leitura"), saved.workspaces().flatMap { saved.groupsOf(it.id) }.map { it.name })
    }
}
