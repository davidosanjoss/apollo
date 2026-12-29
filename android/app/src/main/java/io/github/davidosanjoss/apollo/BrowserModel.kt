package io.github.davidosanjoss.apollo

import org.json.JSONArray
import org.json.JSONObject

// Workspaces e abas, sem Android: a tela só desenha o que está aqui (testável na JVM).
// Mesmas regras do computador: cada workspace tem seus logins (contexto próprio no
// GeckoView), sempre tem ao menos uma aba, e o espaço Anônimo some ao fechar a última aba.

data class Workspace(val id: String, val name: String, val color: String, val temporary: Boolean = false) {
    /** Contexto do GeckoView: cookies, logins e armazenamento separados por workspace. */
    val contextId: String get() = "ws-$id"
}

data class Tab(val id: String, val workspaceId: String, val url: String, val title: String = "", val groupId: String? = null)

/** Grupo de abas (como no computador): nome, cor e recolhido ou não; some quando fica vazio. */
data class TabGroup(val id: String, val workspaceId: String, val name: String, val color: String, val collapsed: Boolean = false)

/** O que a tela precisa fazer depois de uma mudança (o modelo não conhece o GeckoView). */
data class Effects(
    /** Contextos a apagar (workspace excluído, espaço Anônimo fechado). */
    val clearContexts: List<String> = emptyList(),
    /** Abas que deixaram de existir: fechar a sessão delas. */
    val closedTabs: List<String> = emptyList(),
)

class BrowserModel(private val newId: () -> String = { java.util.UUID.randomUUID().toString() }) {
    private val workspaces = mutableListOf<Workspace>()
    private val tabs = mutableListOf<Tab>()
    private val groups = mutableListOf<TabGroup>()
    private val activeTabs = mutableMapOf<String, String>()
    var activeWorkspaceId: String = ""
        private set

    /** O espaço Anônimo aberto e o workspace de onde se veio (volta para ele ao fechar). */
    var incognitoId: String? = null
        private set
    private var incognitoFrom: String? = null

    init {
        val ws = Workspace(newId(), "Principal", COLORS[0])
        workspaces += ws
        activeWorkspaceId = ws.id
        ensureTab(ws.id)
    }

    fun workspaces(): List<Workspace> = workspaces.toList()
    fun workspace(id: String): Workspace? = workspaces.find { it.id == id }
    fun activeWorkspace(): Workspace = workspace(activeWorkspaceId)!!
    fun tabsOf(workspaceId: String): List<Tab> = tabs.filter { it.workspaceId == workspaceId }
    fun tab(id: String): Tab? = tabs.find { it.id == id }
    fun activeTab(): Tab = tab(activeTabs[activeWorkspaceId]!!)!!
    fun groupsOf(workspaceId: String): List<TabGroup> = groups.filter { it.workspaceId == workspaceId }
    fun group(id: String?): TabGroup? = id?.let { g -> groups.find { it.id == g } }

    // ------------------------------------------------------------ grupos

    /** Grupo novo com as abas dadas (do mesmo workspace). */
    fun createGroup(name: String, tabIds: List<String>, color: String = GROUP_COLORS[groups.size % GROUP_COLORS.size]): TabGroup? {
        val first = tab(tabIds.firstOrNull() ?: return null) ?: return null
        val g = TabGroup(newId(), first.workspaceId, name.trim().ifEmpty { "Grupo" }, color)
        groups += g
        tabIds.forEach { setGroup(it, g.id) }
        return g
    }

    /** Põe a aba no grupo (null = tira); o grupo que ficar vazio some. */
    fun setGroup(tabId: String, groupId: String?) {
        val i = tabs.indexOfFirst { it.id == tabId }
        if (i < 0) return
        val g = group(groupId)
        if (groupId != null && (g == null || g.workspaceId != tabs[i].workspaceId)) return
        tabs[i] = tabs[i].copy(groupId = groupId)
        dropEmptyGroups()
    }

    fun renameGroup(id: String, name: String) = updateGroup(id) { it.copy(name = name.trim().ifEmpty { it.name }) }
    fun recolorGroup(id: String, color: String) = updateGroup(id) { it.copy(color = color) }
    fun toggleGroup(id: String) = updateGroup(id) { it.copy(collapsed = !it.collapsed) }
    private fun updateGroup(id: String, f: (TabGroup) -> TabGroup) {
        val i = groups.indexOfFirst { it.id == id }
        if (i >= 0) groups[i] = f(groups[i])
    }

    /** Desfaz o grupo; as abas continuam abertas. */
    fun ungroup(id: String) {
        for (i in tabs.indices) if (tabs[i].groupId == id) tabs[i] = tabs[i].copy(groupId = null)
        groups.removeAll { it.id == id }
    }

    /** Fecha todas as abas do grupo. */
    fun closeGroup(id: String): Effects {
        val ids = tabs.filter { it.groupId == id }.map { it.id }
        return ids.fold(Effects()) { acc, t -> closeTab(t).let { Effects(acc.clearContexts + it.clearContexts, acc.closedTabs + it.closedTabs) } }
    }

    private fun dropEmptyGroups() { groups.removeAll { g -> tabs.none { it.groupId == g.id } } }

    /** Abas na ordem da lista: as de um grupo juntas, na posição da primeira delas. */
    fun listed(workspaceId: String): List<Pair<TabGroup?, Tab>> {
        val out = mutableListOf<Pair<TabGroup?, Tab>>()
        val seen = mutableSetOf<String>()
        val list = tabsOf(workspaceId)
        for (t in list) {
            val g = group(t.groupId)
            if (g == null) { out += null to t; continue }
            if (!seen.add(g.id)) continue
            list.filter { it.groupId == g.id }.forEach { out += g to it }
        }
        return out
    }

    // ------------------------------------------------------------ abas

    /** Aba nova logo depois da ativa (ou no fim) do workspace, já ativa. */
    fun newTab(url: String? = null, workspaceId: String = activeWorkspaceId, atEnd: Boolean = false): Tab {
        val tab = Tab(newId(), workspaceId, url ?: HOME)
        val list = tabsOf(workspaceId)
        val after = if (atEnd) list.lastOrNull() else list.find { it.id == activeTabs[workspaceId] }
        val at = if (after == null) tabs.size else tabs.indexOf(after) + 1
        tabs.add(at, tab)
        activeTabs[workspaceId] = tab.id
        return tab
    }

    fun activateTab(id: String) {
        val t = tab(id) ?: return
        activeTabs[t.workspaceId] = t.id
        activeWorkspaceId = t.workspaceId
    }

    /** Endereço e título que a página informou. */
    fun updateTab(id: String, url: String? = null, title: String? = null) {
        val i = tabs.indexOfFirst { it.id == id }
        if (i < 0) return
        tabs[i] = tabs[i].copy(url = url ?: tabs[i].url, title = title ?: tabs[i].title)
    }

    /** Fecha a aba; a próxima ativa é a da direita (ou a da esquerda), como no computador. */
    fun closeTab(id: String): Effects {
        val t = tab(id) ?: return Effects()
        val list = tabsOf(t.workspaceId)
        val idx = list.indexOf(t)
        tabs.remove(t)
        dropEmptyGroups()
        val rest = list - t
        if (rest.isEmpty() && t.workspaceId == incognitoId) {
            return closeIncognito().let { it.copy(closedTabs = it.closedTabs + id) }
        }
        if (activeTabs[t.workspaceId] == id) {
            val next = rest.getOrNull(idx) ?: rest.getOrNull(idx - 1)
            if (next != null) activeTabs[t.workspaceId] = next.id else activeTabs.remove(t.workspaceId)
        }
        ensureTab(t.workspaceId)
        return Effects(closedTabs = listOf(id))
    }

    // ------------------------------------------------------------ workspaces

    fun switchWorkspace(id: String) {
        if (workspace(id) == null) return
        activeWorkspaceId = id
        ensureTab(id)
    }

    fun createWorkspace(name: String, color: String = COLORS[workspaces.size % COLORS.size]): Workspace {
        val ws = Workspace(newId(), name.trim().ifEmpty { "Workspace" }, color)
        // Fica antes do Anônimo (que é sempre o último da lista).
        val at = workspaces.indexOfFirst { it.id == incognitoId }.let { if (it < 0) workspaces.size else it }
        workspaces.add(at, ws)
        switchWorkspace(ws.id)
        return ws
    }

    fun renameWorkspace(id: String, name: String) {
        val i = workspaces.indexOfFirst { it.id == id }
        if (i >= 0 && name.isNotBlank()) workspaces[i] = workspaces[i].copy(name = name.trim())
    }

    /** Sincronização: cria (com o id que veio) ou atualiza nome e cor, sem trocar de workspace. */
    fun putWorkspace(id: String, name: String, color: String) {
        val i = workspaces.indexOfFirst { it.id == id }
        if (i >= 0) { workspaces[i] = workspaces[i].copy(name = name, color = color); return }
        val at = workspaces.indexOfFirst { it.id == incognitoId }.let { if (it < 0) workspaces.size else it }
        workspaces.add(at, Workspace(id, name, color))
        ensureTab(id)
    }

    /** Sincronização: ordem dos workspaces (os que não estão na lista ficam no fim; o Anônimo, por último). */
    fun orderWorkspaces(ids: List<String>) {
        val rank = ids.withIndex().associate { it.value to it.index }
        val sorted = workspaces.sortedWith(compareBy({ it.temporary }, { rank[it.id] ?: Int.MAX_VALUE }))
        workspaces.clear(); workspaces += sorted
    }

    /** Exclui o workspace (sempre sobra um), com as abas e os logins. */
    fun deleteWorkspace(id: String): Effects {
        val ws = workspace(id) ?: return Effects()
        if (workspaces.size <= 1) return Effects()
        val closed = tabsOf(id).map { it.id }
        tabs.removeAll { it.workspaceId == id }
        groups.removeAll { it.workspaceId == id }
        activeTabs.remove(id)
        workspaces.remove(ws)
        if (id == incognitoId) incognitoId = null
        if (activeWorkspaceId == id) {
            val back = incognitoFrom?.takeIf { ws.temporary && workspace(it) != null }
            switchWorkspace(back ?: workspaces.first().id)
        }
        if (ws.temporary) incognitoFrom = null
        return Effects(clearContexts = listOf(ws.contextId), closedTabs = closed)
    }

    /** Aba anônima: no espaço Anônimo (criado na primeira, apagado ao fechar a última). */
    fun openIncognito(url: String? = null): Tab {
        val id = incognitoId?.takeIf { workspace(it) != null } ?: Workspace(newId(), "Anônimo", INCOGNITO_COLOR, temporary = true)
            .also { workspaces += it; incognitoId = it.id }.id
        if (activeWorkspaceId != id) incognitoFrom = activeWorkspaceId
        val tab = newTab(url, id, atEnd = true)
        activeWorkspaceId = id
        return tab
    }

    private fun closeIncognito(): Effects = incognitoId?.let { deleteWorkspace(it) } ?: Effects()

    private fun ensureTab(workspaceId: String) {
        val list = tabsOf(workspaceId)
        if (list.isEmpty()) newTab(null, workspaceId)
        else if (list.none { it.id == activeTabs[workspaceId] }) activeTabs[workspaceId] = list.first().id
    }

    // ------------------------------------------------------------ gravar e abrir

    /** O que vai para o disco: nada do espaço Anônimo (nem as abas dele). */
    fun toJson(): JSONObject {
        val kept = workspaces.filter { !it.temporary }
        val keptIds = kept.map { it.id }.toSet()
        return JSONObject()
            .put("v", 1)
            .put("activeWorkspaceId", if (activeWorkspaceId in keptIds) activeWorkspaceId else incognitoFrom ?: kept.first().id)
            .put("workspaces", JSONArray(kept.map { w ->
                JSONObject().put("id", w.id).put("name", w.name).put("color", w.color).put("activeTabId", activeTabs[w.id])
            }))
            .put("tabs", JSONArray(tabs.filter { it.workspaceId in keptIds }.map { t ->
                JSONObject().put("id", t.id).put("workspaceId", t.workspaceId).put("url", t.url).put("title", t.title)
                    .put("groupId", t.groupId ?: JSONObject.NULL)
            }))
            .put("groups", JSONArray(groups.filter { it.workspaceId in keptIds }.map { g ->
                JSONObject().put("id", g.id).put("workspaceId", g.workspaceId).put("name", g.name).put("color", g.color).put("collapsed", g.collapsed)
            }))
    }

    companion object {
        const val HOME = "about:blank"
        const val INCOGNITO_COLOR = "#5f6368"
        /** Cores dos grupos (as mesmas do computador). */
        val GROUP_COLORS = listOf("#8a8f98", "#4c8bf5", "#e5534b", "#e3b341", "#3fb950", "#db61a2", "#a371f7", "#39c5cf", "#f0883e")
        /** Mesmas cores do computador. */
        val COLORS = listOf("#7c5cff", "#2e86de", "#10ac84", "#ee5253", "#ff9f43", "#f368e0", "#576574")

        /** Abre o que foi gravado; arquivo ausente ou estragado → começa do zero. */
        fun fromJson(json: JSONObject?, newId: () -> String = { java.util.UUID.randomUUID().toString() }): BrowserModel {
            val m = BrowserModel(newId)
            if (json == null || json.optInt("v") != 1) return m
            try {
                val ws = json.getJSONArray("workspaces")
                if (ws.length() == 0) return m
                val workspaces = (0 until ws.length()).map { ws.getJSONObject(it) }
                val tabs = json.getJSONArray("tabs").let { a -> (0 until a.length()).map { a.getJSONObject(it) } }
                m.workspaces.clear(); m.tabs.clear(); m.activeTabs.clear()
                for (w in workspaces) m.workspaces += Workspace(w.getString("id"), w.getString("name"), w.getString("color"))
                val ids = m.workspaces.map { it.id }.toSet()
                json.optJSONArray("groups")?.let { a ->
                    for (i in 0 until a.length()) a.getJSONObject(i).takeIf { it.getString("workspaceId") in ids }?.let {
                        m.groups += TabGroup(it.getString("id"), it.getString("workspaceId"), it.getString("name"), it.getString("color"), it.optBoolean("collapsed"))
                    }
                }
                val groupIds = m.groups.map { it.id }.toSet()
                for (t in tabs) if (t.getString("workspaceId") in ids) {
                    val g = if (t.isNull("groupId")) null else t.optString("groupId").takeIf { it in groupIds }
                    m.tabs += Tab(t.getString("id"), t.getString("workspaceId"), t.getString("url"), t.optString("title"), g)
                }
                m.dropEmptyGroups()
                for (w in workspaces) w.optString("activeTabId").takeIf { it.isNotEmpty() }?.let { m.activeTabs[w.getString("id")] = it }
                val active = json.optString("activeWorkspaceId")
                m.activeWorkspaceId = if (active in ids) active else m.workspaces.first().id
                for (w in m.workspaces) m.ensureTab(w.id)
                return m
            } catch (e: org.json.JSONException) {
                return BrowserModel(newId)
            }
        }
    }
}
