package io.github.davidosanjoss.apollo

import java.io.File
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SyncEngineTest {
    private val fixture = JSONObject(generateSequence(File("").absoluteFile) { it.parentFile }
        .map { File(it, "tests/fixtures/sync-crypto.json") }.first { it.exists() }.readText())
    private val pass = fixture.getString("passphrase")

    private class FakeCloud(var bytes: ByteArray?) : SyncEngine.CloudFile {
        var uploads = 0
        override fun download() = bytes
        override fun upload(data: ByteArray) { bytes = data; uploads++ }
    }

    private class Phone {
        private var n = 0
        val model = BrowserModel { "local${++n}" }
        val bookmarks = Bookmarks { "bm${++n}" }
        val deleted = mutableListOf<String>()
        val store = object : SyncEngine.Store { override var base: String? = null; override var map: String? = null; override var last = 0L }
        val engine = SyncEngine(store, object : SyncEngine.Local {
            override fun <T> onMain(block: () -> T) = block()
            override val model get() = this@Phone.model
            override val bookmarks get() = this@Phone.bookmarks
            override fun deleteWorkspace(localId: String) { deleted += localId; model.deleteWorkspace(localId); bookmarks.removeWorkspace(localId) }
            override fun changed() {}
        }, SyncLocal.ThisDevice("cel", "Pixel")) { 1000L }
    }

    private fun data(c: FakeCloud) = SyncMerge.parse(JSONObject(SyncCrypto.open(c.bytes!!, pass)))
    @Suppress("UNCHECKED_CAST")
    private fun rec(d: SyncMerge.Data, col: String, id: String) = d[col][id] as Map<String, Any?>

    @Test
    fun primeiraConexaoTrazOsWorkspacesDoComputadorESemPerderNada() {
        val cloud = FakeCloud(fixture.getString("envelope").toByteArray())
        val phone = Phone()
        phone.engine.cycle(cloud, pass)
        assertEquals(listOf("A", "Principal"), phone.model.workspaces().map { it.name })
        val up = data(cloud)
        assertEquals("📚", rec(up, "workspaces", "a")["icon"]) // campo que o celular não usa: intacto
        assertEquals(520, rec(up, "panels", "p")["width"])
        assertEquals("0", up["prefs"]["spellcheck"])
        assertEquals(setOf("a", "local1"), up["workspaces"].keys)
        @Suppress("UNCHECKED_CAST")
        val me = up["devices"]["cel"] as Map<String, Any?>
        assertEquals("Pixel", me["name"]); assertEquals("android", me["kind"]); assertEquals(1000L, (me["updatedAt"] as Number).toLong())
        assertEquals(fixture.getString("salt"), JSONObject(String(cloud.bytes!!)).getString("salt")) // mesmo sal: os outros abrem
        assertEquals(1000L, phone.store.last)

        // Renomear aqui: vai para a nuvem, sem perder o ícone.
        phone.model.renameWorkspace("a", "Aulas")
        assertTrue(phone.engine.changedHere())
        phone.engine.cycle(cloud, pass)
        assertEquals("Aulas", rec(data(cloud), "workspaces", "a")["name"])
        assertEquals("📚", rec(data(cloud), "workspaces", "a")["icon"])

        // Nada mudou: não reenvia.
        val before = cloud.uploads
        phone.engine.cycle(cloud, pass)
        assertEquals(before, cloud.uploads)
    }

    @Test
    fun principalDeCadaAparelhoViraOMesmoEFavoritosVaoEVoltam() {
        val desktop = SyncMerge.parse(JSONObject("""{"v":1,"workspaces":{"r1":{"name":"Principal","color":"#7c5cff","home":"apollo://home","hibernateAfterMin":30,"hiddenHibernateMin":10,"position":0}},
            "bookmarks":{"b1":{"workspaceId":"r1","parentId":null,"folder":false,"title":"Do PC","url":"https://pc.com/","position":0}},"panels":{},"customizations":{},"prefs":{}}"""))
        val cloud = FakeCloud(SyncCrypto.seal(desktop.toJson().toString(), pass))
        val phone = Phone()
        val principal = phone.model.workspaces().single().id
        phone.bookmarks.add(principal, "Do celular", "https://cel.com/")
        phone.engine.cycle(cloud, pass)

        assertEquals(listOf("Principal"), phone.model.workspaces().map { it.name }) // não duplicou
        assertEquals(setOf("Do PC", "Do celular"), phone.bookmarks.links(principal).map { it.title }.toSet())
        val up = data(cloud)
        assertEquals(setOf("r1"), up["workspaces"].keys)
        assertEquals(setOf("r1"), up["bookmarks"].values.map { (it as Map<*, *>)["workspaceId"] }.toSet())

        // O computador apaga o favorito dele: some daqui também.
        val next = data(cloud).also { it["bookmarks"].remove("b1") }
        cloud.bytes = SyncCrypto.seal(next.toJson().toString(), pass, SyncCrypto.salt(cloud.bytes!!))
        phone.engine.cycle(cloud, pass)
        assertNull(phone.bookmarks.get("b1"))
        assertEquals(listOf("Do celular"), phone.bookmarks.links(principal).map { it.title })
    }

    @Test
    fun workspaceApagadoNoComputadorSaiDaqui() {
        val cloud = FakeCloud(null)
        val phone = Phone()
        phone.model.createWorkspace("Trabalho")
        phone.engine.cycle(cloud, pass) // nuvem vazia: vai tudo
        val id = phone.model.workspaces().first { it.name == "Trabalho" }.id
        val next = data(cloud).also { it["workspaces"].remove(id) }
        cloud.bytes = SyncCrypto.seal(next.toJson().toString(), pass, SyncCrypto.salt(cloud.bytes!!))
        phone.engine.cycle(cloud, pass)
        assertEquals(listOf(id), phone.deleted)
        assertEquals(listOf("Principal"), phone.model.workspaces().map { it.name })
    }

    @Test
    fun anonimoNuncaVaiParaANuvem() {
        val cloud = FakeCloud(null)
        val phone = Phone()
        phone.model.openIncognito("https://x.com/")
        phone.engine.cycle(cloud, pass)
        assertEquals(listOf("Principal"), data(cloud)["workspaces"].values.map { (it as Map<*, *>)["name"] })
    }

    @Test
    fun abasVaoNaListaDeAparelhosSemOAnonimoEOProprioRegistroVolta() {
        val cloud = FakeCloud(null)
        val phone = Phone()
        phone.model.updateTab(phone.model.activeTab().id, url = "https://a.com/", title = "A")
        phone.model.openIncognito("https://segredo.com/")
        phone.engine.cycle(cloud, pass)
        @Suppress("UNCHECKED_CAST")
        fun tabs() = (data(cloud)["devices"]["cel"] as Map<String, Any?>)["tabs"] as List<Map<String, Any?>>
        assertEquals(listOf("https://a.com/"), tabs().map { it["url"] })
        // Só abas mudaram: o "mudou algo?" de cada minuto não dispara (vão na próxima sincronização).
        phone.model.newTab("https://b.com/", phone.model.workspaces().first().id)
        assertEquals(false, phone.engine.changedHere())
        // Um computador antigo (1.3) reenviou o arquivo sem "devices": o registro daqui volta.
        val old = data(cloud).also { it["devices"].clear() }
        cloud.bytes = SyncCrypto.seal(old.toJson().toString().replace(",\"devices\":{}", ""), pass, SyncCrypto.salt(cloud.bytes!!))
        phone.engine.cycle(cloud, pass)
        assertEquals(listOf("https://a.com/", "https://b.com/"), tabs().map { it["url"] })
        // E os outros aparelhos aparecem para a tela.
        val withPc = data(cloud).also { it["devices"]["pc"] = linkedMapOf<String, Any?>("name" to "PC", "kind" to "desktop", "updatedAt" to 999L, "tabs" to listOf(mapOf("title" to "X", "url" to "https://x.com/"))) }
        cloud.bytes = SyncCrypto.seal(withPc.toJson().toString(), pass, SyncCrypto.salt(cloud.bytes!!))
        phone.engine.cycle(cloud, pass)
        val others = SyncLocal.otherDevices(SyncMerge.parse(JSONObject(phone.store.base!!)), "cel")
        assertEquals(listOf("PC"), others.map { it.name })
        assertEquals(listOf("X" to "https://x.com/"), others.single().tabs)
    }
}
