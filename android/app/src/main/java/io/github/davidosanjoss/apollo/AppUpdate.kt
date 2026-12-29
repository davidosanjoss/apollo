package io.github.davidosanjoss.apollo

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.widget.Toast
import androidx.core.content.FileProvider
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors
import org.json.JSONObject

/**
 * Atualização do app pelas Releases públicas do GitHub, como no computador: o lançamento
 * anexa `apollo-<versão>-android-arm64.apk` (assinado com a chave do app) à mesma release.
 * A consulta não leva nada do usuário. O APK baixado é conferido pelo SHA-256 que o GitHub
 * publica para cada arquivo e instalado pelo instalador do Android (que pede confirmação e
 * recusa um APK assinado por outra chave).
 */
class AppUpdate(private val ctx: Context) {
    data class Available(val version: String, val notes: String, val apkUrl: String, val sha256: String, val page: String)

    companion object {
        const val API = "https://api.github.com/repos/davidosanjoss/apollo/releases/latest"
        private const val DOWNLOADS = "https://github.com/davidosanjoss/apollo/releases/download/"
        private const val PAGES = "https://github.com/davidosanjoss/apollo/releases/"
        private const val INTERVAL = 6 * 60 * 60 * 1000L

        /** -1, 0 ou 1, comparando só os números (1.10.0 > 1.9.3). */
        fun compareVersions(a: String, b: String): Int {
            fun parts(v: String) = v.trim().removePrefix("v").substringBefore('-').split('.').map { it.toIntOrNull() ?: 0 }
            val x = parts(a); val y = parts(b)
            for (i in 0 until maxOf(x.size, y.size)) {
                val c = (x.getOrElse(i) { 0 }).compareTo(y.getOrElse(i) { 0 })
                if (c != 0) return c
            }
            return 0
        }

        /** Arquitetura do aparelho no nome do APK; null = o lançamento não traz APK para ele. */
        fun abiName(abis: Array<String>): String? = abis.firstNotNullOfOrNull { if (it == "arm64-v8a") "arm64" else null }

        /**
         * A release mais nova, se for mais nova que [current] e tiver o APK desta arquitetura com
         * hash publicado. Só aceita endereços do repositório oficial.
         */
        fun parse(json: JSONObject, current: String, abi: String?): Available? {
            if (abi == null || json.optBoolean("draft") || json.optBoolean("prerelease")) return null
            val tag = json.optString("tag_name").takeIf { Regex("""v?\d+\.\d+\.\d+""").matches(it) } ?: return null
            val version = tag.removePrefix("v")
            if (compareVersions(version, current) <= 0) return null
            val want = "apollo-$version-android-$abi.apk"
            val assets = json.optJSONArray("assets") ?: return null
            for (i in 0 until assets.length()) {
                val a = assets.optJSONObject(i) ?: continue
                if (a.optString("name") != want) continue
                val url = a.optString("browser_download_url").takeIf { it.startsWith(DOWNLOADS) } ?: return null
                val sha = a.optString("digest").removePrefix("sha256:").lowercase().takeIf { Regex("[0-9a-f]{64}").matches(it) } ?: return null
                val page = json.optString("html_url").takeIf { it.startsWith(PAGES) } ?: "${PAGES}tag/$tag"
                return Available(version, plainNotes(json.optString("body")), url, sha, page)
            }
            return null
        }

        /** As notas (seção do CHANGELOG em Markdown) em texto simples para a janela. */
        fun plainNotes(md: String): String = md.lines()
            .map { it.trimEnd() }
            .map { l ->
                when {
                    l.startsWith("### ") -> "\n" + l.removePrefix("### ")
                    l.startsWith("- ") -> "• " + l.removePrefix("- ")
                    else -> l
                }
            }
            .joinToString("\n")
            .replace(Regex("""\*\*(.+?)\*\*"""), "$1")
            .replace(Regex("`([^`]*)`"), "$1")
            .replace(Regex("""\[([^\]]+)]\([^)]*\)"""), "$1")
            .replace(Regex("\n{3,}"), "\n\n")
            .trim()
            .let { if (it.length > 1800) it.take(1800).substringBeforeLast('\n') + "\n…" else it }

        /** Conexão pronta para ler (cabeçalhos antes de conectar; erro HTTP vira exceção). */
        fun open(url: String, accept: String = "*/*"): HttpURLConnection {
            val c = URL(url).openConnection() as HttpURLConnection
            c.connectTimeout = 15_000; c.readTimeout = 30_000
            c.setRequestProperty("User-Agent", "Apollo")
            c.setRequestProperty("Accept", accept)
            c.instanceFollowRedirects = true
            if (c.responseCode !in 200..299) throw java.io.IOException("HTTP ${c.responseCode}")
            return c
        }

        fun get(url: String): String =
            open(url, "application/vnd.github+json").inputStream.use { it.readBytes().toString(Charsets.UTF_8) }
    }

    private val prefs = ctx.getSharedPreferences("update", Context.MODE_PRIVATE)
    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()
    private var busy = false

    val current: String = ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName ?: "0"
    /** Build de depuração (instalado pelo adb): a chave é outra, o APK do lançamento não instala por cima. */
    val enabled = ctx.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE == 0

    /** Ao abrir o app: no máximo uma consulta a cada 6 h. */
    fun maybeCheck(activity: Activity) {
        if (!enabled || System.currentTimeMillis() - prefs.getLong("checked", 0) < INTERVAL) return
        check(activity, manual = false)
    }

    /** manual = "Verificar atualizações": mostra também uma versão pulada e o resultado. */
    fun check(activity: Activity, manual: Boolean) {
        if (!enabled) { if (manual) toast(activity, "Esta é uma versão de teste: atualize pelo computador."); return }
        if (busy) return
        busy = true
        if (manual) toast(activity, "Verificando…")
        worker.execute {
            val r = runCatching { parse(JSONObject(get(API)), current, abiName(Build.SUPPORTED_ABIS)) }
            main.post {
                busy = false
                if (activity.isFinishing || activity.isDestroyed) return@post
                val found = r.getOrElse { e ->
                    android.util.Log.w("Apollo", "verificação de versão falhou: $e")
                    if (manual) toast(activity, "Não deu para verificar agora. Tente mais tarde.")
                    return@post
                }
                prefs.edit().putLong("checked", System.currentTimeMillis()).apply()
                when {
                    found == null -> if (manual) toast(activity, "O Apollo está atualizado ($current).")
                    !manual && prefs.getString("skip", null) == found.version -> Unit
                    else -> offer(activity, found)
                }
            }
        }
    }

    private fun offer(activity: Activity, a: Available) {
        AlertDialog.Builder(activity)
            .setTitle("Apollo ${a.version} disponível")
            .setMessage(a.notes.ifEmpty { "Versão nova do Apollo." })
            .setPositiveButton("Baixar e instalar") { _, _ -> download(activity, a) }
            .setNegativeButton("Depois", null)
            .setNeutralButton("Pular esta versão") { _, _ -> prefs.edit().putString("skip", a.version).apply() }
            .show()
    }

    private fun download(activity: Activity, a: Available) {
        val progress = AlertDialog.Builder(activity).setTitle("Baixando o Apollo ${a.version}").setMessage("0%")
            .setCancelable(false).show()
        val dir = File(ctx.cacheDir, "update").apply { deleteRecursively(); mkdirs() }
        val apk = File(dir, "apollo-${a.version}.apk")
        worker.execute {
            val ok = runCatching {
                val c = open(a.apkUrl)
                val total = c.contentLengthLong
                val sha = MessageDigest.getInstance("SHA-256")
                var done = 0L; var shown = -1
                c.inputStream.use { input ->
                    apk.outputStream().use { out ->
                        val buf = ByteArray(64 * 1024)
                        while (true) {
                            val n = input.read(buf); if (n < 0) break
                            out.write(buf, 0, n); sha.update(buf, 0, n); done += n
                            val pct = if (total > 0) (done * 100 / total).toInt() else -1
                            if (pct != shown) { shown = pct; main.post { progress.setMessage(if (pct >= 0) "$pct%" else "${done / 1_000_000} MB") } }
                        }
                    }
                }
                sha.digest().joinToString("") { "%02x".format(it) } == a.sha256
            }.getOrDefault(false)
            main.post {
                progress.dismiss()
                if (!ok) { apk.delete(); toast(activity, "O download falhou ou veio diferente do publicado. Tente de novo."); return@post }
                install(activity, apk)
            }
        }
    }

    private fun install(activity: Activity, apk: File) {
        if (!ctx.packageManager.canRequestPackageInstalls()) {
            AlertDialog.Builder(activity)
                .setTitle("Permitir instalar a atualização")
                .setMessage("O Android pede que você autorize o Apollo a instalar a própria atualização. Ligue a opção e volte.")
                .setPositiveButton("Abrir configuração") { _, _ ->
                    activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${ctx.packageName}")))
                }
                .setNegativeButton("Cancelar", null)
                .show()
            return
        }
        val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.files", apk)
        activity.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
    }


    private fun toast(activity: Activity, s: String) = Toast.makeText(activity, s, Toast.LENGTH_LONG).show()
}
