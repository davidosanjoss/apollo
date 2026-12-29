package io.github.davidosanjoss.apollo

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BrowserModelTest {
    private fun ids(): () -> String { var n = 0; return { "id${++n}" } }
    private fun model() = BrowserModel(ids())

    @Test
    fun comecaComUmWorkspaceEUmaAba() {
        val m = model()
        assertEquals(listOf("Principal"), m.workspaces().map { it.name })
        assertEquals(1, m.tabsOf(m.activeWorkspaceId).size)
        assertEquals(BrowserModel.HOME, m.activeTab().url)
    }

    @Test
    fun abaNovaEntraDepoisDaAtiva() {
        val m = model()
        val a = m.activeTab()
        val b = m.newTab("https://b.com")
        m.activateTab(a.id)
        val c = m.newTab("https://c.com")
        assertEquals(listOf(a.id, c.id, b.id), m.tabsOf(m.activeWorkspaceId).map { it.id })
        val d = m.newTab("https://d.com", atEnd = true)
        assertEquals(d.id, m.tabsOf(m.activeWorkspaceId).last().id)
    }

    @Test
    fun fecharAtivaVaiParaADireitaDepoisEsquerda() {
        val m = model()
        val a = m.activeTab()
        val b = m.newTab("https://b.com")
        val c = m.newTab("https://c.com")
        m.activateTab(b.id)
        m.closeTab(b.id)
        assertEquals(c.id, m.activeTab().id)
        m.closeTab(c.id)
        assertEquals(a.id, m.activeTab().id)
    }

    @Test
    fun fecharAUltimaAbaDeixaUmaAbaNova() {
        val m = model()
        val a = m.activeTab()
        val fx = m.closeTab(a.id)
        assertEquals(listOf(a.id), fx.closedTabs)
        assertEquals(1, m.tabsOf(m.activeWorkspaceId).size)
        assertNotEquals(a.id, m.activeTab().id)
    }

    @Test
    fun workspacesTemContextosSeparados() {
        val m = model()
        val main = m.activeWorkspace()
        val work = m.createWorkspace("Trabalho")
        assertEquals(work.id, m.activeWorkspaceId)
        assertNotEquals(main.contextId, work.contextId)
        assertEquals(1, m.tabsOf(work.id).size)
    }

    @Test
    fun excluirWorkspaceApagaOsLoginsESobraUm() {
        val m = model()
        val main = m.activeWorkspace()
        val work = m.createWorkspace("Trabalho")
        val tab = m.activeTab()
        val fx = m.deleteWorkspace(work.id)
        assertEquals(listOf(work.contextId), fx.clearContexts)
        assertEquals(listOf(tab.id), fx.closedTabs)
        assertEquals(main.id, m.activeWorkspaceId)
        assertEquals(Effects(), m.deleteWorkspace(main.id)) // o último não sai
    }

    @Test
    fun anonimoSomeAoFecharAUltimaAbaEVoltaAoWorkspace() {
        val m = model()
        val work = m.createWorkspace("Trabalho")
        val t1 = m.openIncognito("https://a.com")
        val anon = m.activeWorkspace()
        assertTrue(anon.temporary)
        assertEquals(anon.id, m.incognitoId)
        val t2 = m.openIncognito()
        assertEquals(listOf(t1.id, t2.id), m.tabsOf(anon.id).map { it.id })
        // Novo workspace entra antes do Anônimo.
        assertEquals(work.id, m.workspaces()[1].id)

        m.closeTab(t1.id)
        val fx = m.closeTab(t2.id)
        assertEquals(listOf(anon.contextId), fx.clearContexts)
        assertNull(m.incognitoId)
        assertEquals(work.id, m.activeWorkspaceId)
        assertFalse(m.workspaces().any { it.temporary })
        assertNotEquals(anon.id, m.openIncognito().workspaceId)
    }

    @Test
    fun gravaSemOAnonimoEReabre() {
        val m = model()
        m.activeTab().let { m.updateTab(it.id, "https://a.com", "A") }
        val work = m.createWorkspace("Trabalho")
        val b = m.newTab("https://b.com")
        m.openIncognito("https://segredo.com")
        val json = JSONObject(m.toJson().toString())
        assertFalse(json.toString().contains("segredo"))
        assertFalse(json.toString().contains("Anônimo"))

        val r = BrowserModel.fromJson(json, ids())
        assertEquals(listOf("Principal", "Trabalho"), r.workspaces().map { it.name })
        assertEquals(work.id, r.activeWorkspaceId) // de onde se abriu o Anônimo
        assertEquals(b.id, r.activeTab().id)
        assertEquals("A", r.tabsOf(r.workspaces()[0].id).single().title)
    }

    @Test
    fun arquivoEstragadoComecaDoZero() {
        for (bad in listOf(null, JSONObject(), JSONObject("""{"v":1,"workspaces":[{"id":1}]}"""), JSONObject("""{"v":1,"workspaces":[]}"""))) {
            val m = BrowserModel.fromJson(bad, ids())
            assertEquals(1, m.workspaces().size)
            assertEquals(1, m.tabsOf(m.activeWorkspaceId).size)
        }
    }
}
