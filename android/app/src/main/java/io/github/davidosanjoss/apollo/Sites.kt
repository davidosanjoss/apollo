package io.github.davidosanjoss.apollo

/**
 * "Site" = domínio registrável: outlook.office.com → office.com, a.b.gov.br → b.gov.br.
 * O computador usa a lista pública de sufixos; aqui, a regra que cobre os casos comuns
 * (segundo nível genérico sob domínio de país: com.br, gov.br, co.uk, com.au…).
 * Endereços IP e localhost valem por si.
 */
object Sites {
    private val SECOND_LEVEL = setOf("com", "net", "org", "gov", "edu", "mil", "co", "ac", "or", "ne", "go", "gob", "nic", "blog", "art", "adv", "eng", "med", "jus", "leg", "mp", "app", "ind", "inf", "tv", "nom", "ltd", "plc", "sch", "info", "biz")

    fun siteOf(url: String?): String? {
        if (url == null) return null
        val u = try { java.net.URI(url) } catch (e: Exception) { return null }
        if (u.scheme !in setOf("http", "https")) return null
        val host = (u.host ?: return null).lowercase().removeSuffix(".")
        if (host == "localhost" || host.matches(Regex("""[\d.]+""")) || host.startsWith("[")) return host
        val parts = host.split(".")
        if (parts.size <= 2) return host
        val tld = parts.last(); val sld = parts[parts.size - 2]
        val take = if (tld.length == 2 && sld in SECOND_LEVEL) 3 else 2
        return parts.takeLast(take).joinToString(".")
    }
}
