package io.github.davidosanjoss.apollo

import org.json.JSONObject

/**
 * Um ciclo de sincronização, igual ao do computador (src/main/sync/service.ts): baixar →
 * abrir → mesclar com a última versão sincronizada → aplicar aqui → cifrar → enviar.
 * Roda fora da tela; o que mexe no modelo passa por [Local.onMain].
 */
class SyncEngine(private val store: Store, private val local: Local, private val device: SyncLocal.ThisDevice? = null, private val now: () -> Long = System::currentTimeMillis) {
    interface Store {
        var base: String?
        var map: String?
        var last: Long
    }

    interface Local {
        fun <T> onMain(block: () -> T): T
        val model: BrowserModel
        val bookmarks: Bookmarks
        fun deleteWorkspace(localId: String)
        /** Depois de aplicar o que veio da nuvem: gravar e redesenhar. */
        fun changed()
    }

    interface CloudFile {
        fun download(): ByteArray?
        fun upload(data: ByteArray)
    }

    fun base(): SyncMerge.Data? = try { store.base?.let { SyncMerge.parse(JSONObject(it)) } } catch (e: Exception) { null }

    /** Algo mudou aqui desde a última sincronização? Abas abertas não contam: vão junto na próxima. */
    fun changedHere(): Boolean {
        val base = base() ?: return true
        val noDevices = base.copy().also { it["devices"].clear() }
        return local.onMain { SyncLocal.snapshot(local.model, local.bookmarks, base, SyncLocal.parseMap(store.map)) } != noDevices
    }

    fun cycle(cloud: CloudFile, passphrase: String) {
        val bytes = cloud.download()
        val remote = bytes?.let { SyncMerge.parse(JSONObject(SyncCrypto.open(it, passphrase))) }
        val base = base()
        val merged = local.onMain {
            var map = SyncLocal.parseMap(store.map)
            if (remote != null && base == null) {
                map = SyncLocal.matchWorkspaces(local.model, remote, map)
                store.map = SyncLocal.mapToJson(map)
            }
            val here = SyncLocal.snapshot(local.model, local.bookmarks, base, map, device, now())
            val merged = when {
                remote == null -> SyncMerge.merge3(SyncMerge.empty(), here, SyncMerge.empty())
                base == null -> SyncMerge.merge3(SyncMerge.empty(), here, remote, preferLocal = false) // primeira vez aqui: a nuvem vence
                else -> SyncMerge.merge3(base, here, remote)
            }
            // O registro deste aparelho é sempre o daqui (outro com versão antiga pode tê-lo tirado).
            if (device != null) merged["devices"][device.id] = here["devices"][device.id]
            val ch = SyncMerge.diff(here, merged)
            if (ch.any) {
                SyncLocal.apply(local.model, local.bookmarks, map, merged, ch) { local.deleteWorkspace(it) }
                local.changed()
            }
            merged
        }
        if (remote == null || merged != remote) {
            val json = merged.toJson().toString()
            cloud.upload(if (bytes != null) SyncCrypto.seal(json, passphrase, SyncCrypto.salt(bytes)) else SyncCrypto.seal(json, passphrase))
        }
        store.base = merged.toJson().toString()
        store.last = now()
    }
}
