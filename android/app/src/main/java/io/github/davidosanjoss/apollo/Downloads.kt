package io.github.davidosanjoss.apollo

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.AtomicFile
import android.webkit.MimeTypeMap
import java.io.File
import java.util.concurrent.Executors
import org.json.JSONArray
import org.json.JSONObject
import org.mozilla.geckoview.WebResponse

/**
 * Downloads: o próprio GeckoView entrega a resposta (com os cookies do workspace, então
 * arquivos de sites logados baixam certo). Vão para a pasta Downloads do aparelho; a lista
 * dos últimos fica no app (nada do espaço Anônimo).
 */
class Downloads(private val context: Context) {
    data class Item(val name: String, val uri: String, val mime: String, val at: Long)

    private val io = Executors.newSingleThreadExecutor()
    private val file = AtomicFile(File(context.filesDir, "downloads.json"))

    fun list(): List<Item> = try {
        val a = JSONArray(String(file.readFully(), Charsets.UTF_8))
        (0 until a.length()).map { a.getJSONObject(it) }.map { Item(it.getString("name"), it.getString("uri"), it.getString("mime"), it.getLong("at")) }
    } catch (e: Exception) { emptyList() }

    private fun remember(item: Item) {
        val all = (listOf(item) + list()).take(MAX)
        val out = file.startWrite()
        try {
            out.write(JSONArray(all.map { JSONObject().put("name", it.name).put("uri", it.uri).put("mime", it.mime).put("at", it.at) }).toString().toByteArray())
            file.finishWrite(out)
        } catch (e: Exception) { file.failWrite(out) }
    }

    fun clearList() { file.delete() }

    /** Salva a resposta; [done] na thread principal com o item (ou null se falhou). */
    fun save(response: WebResponse, private: Boolean, done: (Item?) -> Unit) {
        val headers = response.headers.mapKeys { it.key.lowercase() }
        val mime = headers["content-type"]?.substringBefore(';')?.trim()?.ifEmpty { null } ?: "application/octet-stream"
        val name = DownloadNames.of(headers["content-disposition"], response.uri, mime) { MimeTypeMap.getSingleton().getExtensionFromMimeType(it) }
        val main = android.os.Handler(context.mainLooper)
        io.execute {
            val item = try {
                val body = response.body ?: throw IllegalStateException("sem conteúdo")
                val uri = if (Build.VERSION.SDK_INT >= 29) {
                    val values = ContentValues().apply {
                        put(MediaStore.Downloads.DISPLAY_NAME, name)
                        put(MediaStore.Downloads.MIME_TYPE, mime)
                        put(MediaStore.Downloads.IS_PENDING, 1)
                    }
                    val r = context.contentResolver
                    val u = r.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: throw IllegalStateException("sem pasta Downloads")
                    try {
                        r.openOutputStream(u)!!.use { out -> body.use { it.copyTo(out) } }
                        r.update(u, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
                    } catch (e: Exception) { r.delete(u, null, null); throw e }
                    u
                } else {
                    val dir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)!!.apply { mkdirs() }
                    var f = File(dir, name)
                    var n = 1
                    while (f.exists()) { f = File(dir, name.substringBeforeLast('.') + " (${n++})" + name.substring(name.substringBeforeLast('.').length)) }
                    body.use { input -> f.outputStream().use { input.copyTo(it) } }
                    androidx.core.content.FileProvider.getUriForFile(context, "${context.packageName}.files", f)
                }
                Item(name, uri.toString(), mime, System.currentTimeMillis()).also { if (!private) remember(it) }
            } catch (e: Exception) {
                android.util.Log.w("Apollo", "download: $e")
                null
            }
            main.post { done(item) }
        }
    }

    fun openIntent(item: Item): Intent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(Uri.parse(item.uri), item.mime)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    }

    companion object { const val MAX = 50 }
}
