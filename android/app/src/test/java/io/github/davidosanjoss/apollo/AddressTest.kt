package io.github.davidosanjoss.apollo

import java.io.File
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

class AddressTest {
    /** Os mesmos casos do computador: os dois precisam abrir o mesmo endereço. */
    @Test
    fun casosCompartilhadosComOComputador() {
        val file = generateSequence(File("").absoluteFile) { it.parentFile }
            .map { File(it, "tests/fixtures/address-cases.json") }.first { it.exists() }
        val cases = JSONObject(file.readText()).getJSONArray("cases")
        assert(cases.length() > 10)
        for (i in 0 until cases.length()) {
            val c = cases.getJSONArray(i)
            val expected = if (c.isNull(1)) null else c.getString(1)
            assertEquals("entrada ${c.getString(0)}", expected, Address.normalize(c.getString(0)))
        }
    }
}
