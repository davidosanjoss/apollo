package io.github.davidosanjoss.apollo

import android.app.Application
import android.util.Log
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.WebExtension
import org.mozilla.geckoview.WebExtensionController

/** Um GeckoRuntime por processo (o GeckoView não aceita dois), com o uBlock Origin. */
class ApolloApp : Application() {
    override fun onCreate() {
        super.onCreate()
        // Cópias de arquivos enviados a páginas (PagePrompts) não servem depois que o app fecha.
        Thread { java.io.File(cacheDir, "uploads").deleteRecursively() }.start()
    }

    val runtime: GeckoRuntime by lazy {
        GeckoRuntime.create(this).also {
            installBlocker(it)
            it.webNotificationDelegate = notifier
        }
    }
    val notifier: Notifier by lazy { Notifier(this) }
    val downloads: Downloads by lazy { Downloads(this) }
    private val prefs by lazy { getSharedPreferences("apollo", MODE_PRIVATE) }
    val permissionMemory: PermissionMemory by lazy { PermissionMemory(prefs.getString("permissions", null)) }
    fun savePermissions() { prefs.edit().putString("permissions", permissionMemory.toJson()).apply() }

    /**
     * Bloqueador: o uBlock Origin, instalado do site de extensões da Mozilla na primeira vez
     * (sem rede, tenta de novo na próxima abertura). Só ele é aceito sem perguntar; vale
     * também nas abas anônimas.
     */
    private fun installBlocker(runtime: GeckoRuntime) {
        val ctl = runtime.webExtensionController
        ctl.setPromptDelegate(object : WebExtensionController.PromptDelegate {
            override fun onInstallPromptRequest(
                extension: WebExtension, permissions: Array<String>, origins: Array<String>, dataCollection: Array<String>,
            ): GeckoResult<WebExtension.PermissionPromptResponse> {
                val ok = extension.id == UBLOCK_ID
                return GeckoResult.fromValue(WebExtension.PermissionPromptResponse(ok, ok, false))
            }
        })
        ctl.list().accept({ list ->
            if (list.orEmpty().none { it.id == UBLOCK_ID }) {
                ctl.install(UBLOCK_URL).accept({ Log.i(TAG, "uBlock Origin instalado") }, { Log.w(TAG, "uBlock Origin: $it") })
            }
        }, { Log.w(TAG, "extensões: $it") })
    }

    companion object {
        private const val TAG = "Apollo"
        const val UBLOCK_ID = "uBlock0@raymondhill.net"
        const val UBLOCK_URL = "https://addons.mozilla.org/firefox/downloads/latest/ublock-origin/latest.xpi"
    }
}
