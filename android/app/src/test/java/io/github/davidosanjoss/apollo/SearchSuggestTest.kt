package io.github.davidosanjoss.apollo

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SearchSuggestTest {
    @Test
    fun leARespostaSemRepetirNemOProprioTexto() {
        val body = """["git",["git","Git rebase","github","github","gitlab","git stash","git log"],[],{}]"""
        assertEquals(listOf("Git rebase", "github", "gitlab", "git stash"), SearchSuggest.parse(body, "Git"))
        assertEquals(emptyList<String>(), SearchSuggest.parse("<html>bloqueado</html>", "x"))
        assertEquals(emptyList<String>(), SearchSuggest.parse("""{"a":1}""", "x"))
    }

    @Test
    fun naoMandaEnderecos() {
        assertTrue(SearchSuggest.worth("receita de bolo"))
        assertFalse(SearchSuggest.worth("https://a.com"))
        assertFalse(SearchSuggest.worth("about:config"))
        assertFalse(SearchSuggest.worth("/home"))
        assertFalse(SearchSuggest.worth("   "))
    }
}
