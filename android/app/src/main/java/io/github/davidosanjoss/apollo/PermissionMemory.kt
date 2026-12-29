package io.github.davidosanjoss.apollo

import org.json.JSONObject

/**
 * Decisões "lembrar neste site", por workspace (contexto), site (origem) e permissão.
 * Guardadas pelo app porque o GeckoView só altera permissões que já existem. O espaço
 * Anônimo nunca grava; excluir um workspace esquece as dele.
 */
class PermissionMemory(json: String? = null) {
    private val map: MutableMap<String, Boolean> = try {
        JSONObject(json ?: "{}").let { o -> o.keys().asSequence().associateWith { o.getBoolean(it) }.toMutableMap() }
    } catch (e: Exception) { mutableMapOf() }

    private fun key(context: String, origin: String, permission: Int) = "$context|$origin|$permission"

    /** null = nunca decidido (pergunta). */
    fun get(context: String?, url: String?, permission: Int): Boolean? = origin(url)?.let { map[key(context ?: "", it, permission)] }

    fun set(context: String?, url: String?, permission: Int, allow: Boolean) {
        origin(url)?.let { map[key(context ?: "", it, permission)] = allow }
    }

    /** Volta a perguntar. */
    fun forget(context: String?, url: String?, permission: Int) {
        origin(url)?.let { map.remove(key(context ?: "", it, permission)) }
    }

    fun clear() = map.clear()

    fun forgetContext(context: String) { map.keys.removeAll { it.startsWith("$context|") } }

    fun toJson(): String = JSONObject(map as Map<*, *>).toString()

    companion object {
        /** "https://a.com:8443/x?y" → "https://a.com:8443" (só http e https). */
        fun origin(url: String?): String? {
            val m = Regex("^(https?)://([^/?#@]*@)?([^/?#]+)", RegexOption.IGNORE_CASE).find(url ?: return null) ?: return null
            return "${m.groupValues[1].lowercase()}://${m.groupValues[3].lowercase()}"
        }
    }
}
