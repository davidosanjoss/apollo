package io.github.davidosanjoss.apollo

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PermissionMemoryTest {
    @Test
    fun lembraPorWorkspaceSiteEPermissao() {
        val m = PermissionMemory()
        m.set("ws-a", "https://Mapa.com/rota?x=1", 0, true)
        assertEquals(true, m.get("ws-a", "https://mapa.com/outra", 0))
        assertNull(m.get("ws-b", "https://mapa.com/", 0)) // outro workspace pergunta de novo
        assertNull(m.get("ws-a", "https://mapa.com/", 1)) // outra permissão
        assertNull(m.get("ws-a", "http://mapa.com/", 0)) // outra origem (http)
        m.set("ws-a", "https://chat.com", 1, false)
        assertEquals(false, PermissionMemory(m.toJson()).get("ws-a", "https://chat.com/x", 1))
    }

    @Test
    fun voltarAPerguntarSoNaquelaPermissaoESite() {
        val m = PermissionMemory()
        m.set("ws-a", "https://a.com", 0, true)
        m.set("ws-a", "https://a.com", 1, false)
        m.set("ws-a", "https://b.com", 0, true)
        m.forget("ws-a", "https://a.com/pagina", 0)
        assertNull(m.get("ws-a", "https://a.com", 0))
        assertEquals(false, m.get("ws-a", "https://a.com", 1))
        assertEquals(true, m.get("ws-a", "https://b.com", 0))
    }

    @Test
    fun excluirWorkspaceEsqueceAsDele() {
        val m = PermissionMemory()
        m.set("ws-a", "https://a.com", 0, true)
        m.set("ws-b", "https://a.com", 0, true)
        m.forgetContext("ws-a")
        assertNull(m.get("ws-a", "https://a.com", 0))
        assertEquals(true, m.get("ws-b", "https://a.com", 0))
    }

    @Test
    fun origem() {
        assertEquals("https://a.com:8443", PermissionMemory.origin("https://user:pw@A.com:8443/x"))
        assertNull(PermissionMemory.origin("about:blank"))
        assertNull(PermissionMemory.origin("javascript:x"))
        assertEquals("{}", PermissionMemory("lixo").toJson()) // arquivo estragado: começa vazio
    }
}
