package io.github.davidosanjoss.apollo

import java.time.LocalDate
import java.time.temporal.IsoFields

/**
 * Valores dos campos de data do HTML (<input type=date|month|week|time|datetime-local>) ↔ partes
 * que os seletores do Android usam. Os tipos são os do GeckoView (DateTimePrompt.Type).
 */
object DateValues {
    const val DATE = 1
    const val MONTH = 2
    const val WEEK = 3
    const val TIME = 4
    const val DATETIME_LOCAL = 5

    data class Parts(val year: Int, val month: Int, val day: Int, val hour: Int, val minute: Int)

    private fun two(n: Int) = n.toString().padStart(2, '0')

    fun format(type: Int, p: Parts): String = when (type) {
        DATE -> "${p.year}-${two(p.month)}-${two(p.day)}"
        MONTH -> "${p.year}-${two(p.month)}"
        WEEK -> LocalDate.of(p.year, p.month, p.day).let { d ->
            "${d.get(IsoFields.WEEK_BASED_YEAR)}-W${two(d.get(IsoFields.WEEK_OF_WEEK_BASED_YEAR))}"
        }
        TIME -> "${two(p.hour)}:${two(p.minute)}"
        DATETIME_LOCAL -> "${p.year}-${two(p.month)}-${two(p.day)}T${two(p.hour)}:${two(p.minute)}"
        else -> ""
    }

    /** Valor vazio ou inválido → null (o seletor abre em hoje/agora). */
    fun parse(type: Int, value: String?): Parts? {
        val v = value?.trim().orEmpty()
        if (v.isEmpty()) return null
        return try {
            when (type) {
                DATE -> Regex("^(\\d{4,})-(\\d{2})-(\\d{2})$").find(v)?.destructured?.let { (y, m, d) -> valid(y.toInt(), m.toInt(), d.toInt(), 0, 0) }
                MONTH -> Regex("^(\\d{4,})-(\\d{2})$").find(v)?.destructured?.let { (y, m) -> valid(y.toInt(), m.toInt(), 1, 0, 0) }
                WEEK -> Regex("^(\\d{4,})-W(\\d{2})$").find(v)?.destructured?.let { (y, w) ->
                    val d = LocalDate.of(y.toInt(), 1, 4).with(IsoFields.WEEK_OF_WEEK_BASED_YEAR, w.toLong()).with(java.time.DayOfWeek.MONDAY)
                    Parts(d.year, d.monthValue, d.dayOfMonth, 0, 0)
                }
                TIME -> Regex("^(\\d{2}):(\\d{2})").find(v)?.destructured?.let { (h, m) -> valid(2000, 1, 1, h.toInt(), m.toInt()) }
                DATETIME_LOCAL -> Regex("^(\\d{4,})-(\\d{2})-(\\d{2})T(\\d{2}):(\\d{2})").find(v)?.destructured?.let { (y, mo, d, h, mi) ->
                    valid(y.toInt(), mo.toInt(), d.toInt(), h.toInt(), mi.toInt())
                }
                else -> null
            }
        } catch (e: java.time.DateTimeException) { null }
    }

    private fun valid(y: Int, m: Int, d: Int, h: Int, mi: Int): Parts? {
        LocalDate.of(y, m, d) // lança se a data não existe
        return if (h in 0..23 && mi in 0..59) Parts(y, m, d, h, mi) else null
    }
}
