package io.github.davidosanjoss.apollo

import io.github.davidosanjoss.apollo.DateValues.DATE
import io.github.davidosanjoss.apollo.DateValues.DATETIME_LOCAL
import io.github.davidosanjoss.apollo.DateValues.MONTH
import io.github.davidosanjoss.apollo.DateValues.Parts
import io.github.davidosanjoss.apollo.DateValues.TIME
import io.github.davidosanjoss.apollo.DateValues.WEEK
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class DateValuesTest {
    @Test
    fun formataComoOHtml() {
        val p = Parts(2026, 3, 7, 9, 5)
        assertEquals("2026-03-07", DateValues.format(DATE, p))
        assertEquals("2026-03", DateValues.format(MONTH, p))
        assertEquals("09:05", DateValues.format(TIME, p))
        assertEquals("2026-03-07T09:05", DateValues.format(DATETIME_LOCAL, p))
        assertEquals("2026-W10", DateValues.format(WEEK, p))
        // 1º de janeiro de 2027 é sexta: semana 53 de 2026 (ISO).
        assertEquals("2026-W53", DateValues.format(WEEK, Parts(2027, 1, 1, 0, 0)))
    }

    @Test
    fun leOValorDaPagina() {
        assertEquals(Parts(2026, 3, 7, 0, 0), DateValues.parse(DATE, "2026-03-07"))
        assertEquals(Parts(2026, 3, 1, 0, 0), DateValues.parse(MONTH, "2026-03"))
        assertEquals(Parts(2000, 1, 1, 23, 59), DateValues.parse(TIME, "23:59:30"))
        assertEquals(Parts(2026, 3, 7, 9, 5), DateValues.parse(DATETIME_LOCAL, "2026-03-07T09:05"))
        assertEquals(Parts(2026, 3, 2, 0, 0), DateValues.parse(WEEK, "2026-W10")) // segunda-feira da semana
    }

    @Test
    fun vazioOuInvalidoAbreEmHoje() {
        for ((t, v) in listOf(DATE to "", DATE to null, DATE to "2026-02-30", TIME to "25:00", MONTH to "2026-13", DATE to "ontem")) {
            assertNull("$t $v", DateValues.parse(t, v))
        }
    }
}
