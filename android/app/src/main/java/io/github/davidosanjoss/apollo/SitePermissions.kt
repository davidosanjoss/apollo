package io.github.davidosanjoss.apollo

import android.Manifest
import android.app.AlertDialog
import android.net.Uri
import android.os.Build
import android.widget.CheckBox
import android.widget.LinearLayout
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoSession.PermissionDelegate
import org.mozilla.geckoview.GeckoSession.PermissionDelegate.ContentPermission

/**
 * Permissões dos sites. Como no computador: negadas até o usuário permitir, perguntando com o
 * nome do site; "Lembrar" grava no GeckoView (por site e por workspace, pois cada workspace é
 * um contexto). DRM e armazenamento são liberados sem perguntar, como no computador.
 */
class SitePermissions(private val activity: MainActivity) : PermissionDelegate {

    private fun site(uri: String?): String = uri?.let { Uri.parse(it).host }?.removePrefix("www.") ?: "Este site"

    override fun onContentPermissionRequest(session: GeckoSession, perm: ContentPermission): GeckoResult<Int> {
        val what = when (perm.permission) {
            PermissionDelegate.PERMISSION_MEDIA_KEY_SYSTEM_ACCESS, // DRM (Netflix, Spotify…)
            PermissionDelegate.PERMISSION_PERSISTENT_STORAGE,
            PermissionDelegate.PERMISSION_AUTOPLAY_INAUDIBLE -> return GeckoResult.fromValue(ContentPermission.VALUE_ALLOW)
            // Som sozinho, sem toque: bloqueado (o vídeo toca quando a pessoa aperta o play).
            PermissionDelegate.PERMISSION_AUTOPLAY_AUDIBLE -> return GeckoResult.fromValue(ContentPermission.VALUE_DENY)
            PermissionDelegate.PERMISSION_GEOLOCATION -> "saber a sua localização"
            PermissionDelegate.PERMISSION_DESKTOP_NOTIFICATION -> "mostrar notificações"
            PermissionDelegate.PERMISSION_XR -> "usar realidade virtual"
            PermissionDelegate.PERMISSION_STORAGE_ACCESS -> "usar os seus dados de ${site(perm.thirdPartyOrigin)} (login)"
            PermissionDelegate.PERMISSION_LOCAL_NETWORK_ACCESS, PermissionDelegate.PERMISSION_LOCAL_DEVICE_ACCESS -> "acessar aparelhos da sua rede"
            else -> return GeckoResult.fromValue(ContentPermission.VALUE_DENY)
        }
        val memory = activity.app.permissionMemory
        val notification = perm.permission == PermissionDelegate.PERMISSION_DESKTOP_NOTIFICATION
        if (!perm.privateMode) memory.get(perm.contextId, perm.uri, perm.permission)?.let { allow ->
            // Notificações já permitidas no site, mas o Android tirou a do app: pede de novo.
            if (allow && notification && !androidAllowsNotifications()) return askAndroidForNotifications()
            return GeckoResult.fromValue(if (allow) ContentPermission.VALUE_ALLOW else ContentPermission.VALUE_DENY)
        }
        val result = GeckoResult<Int>()
        activity.runOnUiThread {
            val remember = CheckBox(activity.ui).apply { text = "Lembrar neste site"; isChecked = true }
            var answered = false
            fun answer(allow: Boolean) {
                if (answered) return
                answered = true
                if (remember.isChecked && !perm.privateMode) {
                    memory.set(perm.contextId, perm.uri, perm.permission, allow)
                    activity.app.savePermissions()
                }
                // Notificações: o Android também precisa deixar o app notificar; só então a
                // página fica sabendo (senão a primeira notificação se perderia).
                if (allow && notification && !androidAllowsNotifications()) {
                    askAndroidForNotifications().accept { result.complete(it) }
                    return
                }
                result.complete(if (allow) ContentPermission.VALUE_ALLOW else ContentPermission.VALUE_DENY)
            }
            AlertDialog.Builder(activity.ui)
                .setTitle("${site(perm.uri)} quer $what")
                .setView(LinearLayout(activity.ui).apply {
                    val pad = (20 * activity.resources.displayMetrics.density).toInt()
                    setPadding(pad, pad / 2, pad, 0)
                    addView(remember)
                })
                .setPositiveButton("Permitir") { _, _ -> answer(true) }
                .setNegativeButton("Bloquear") { _, _ -> answer(false) }
                .setOnDismissListener { if (!answered) { answered = true; result.complete(ContentPermission.VALUE_DENY) } }
                .show()
        }
        return result
    }

    private fun androidAllowsNotifications() = Build.VERSION.SDK_INT < 33 ||
        activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED

    private fun askAndroidForNotifications(): GeckoResult<Int> {
        val r = GeckoResult<Int>()
        activity.runOnUiThread {
            activity.requestAndroidPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS)) { ok ->
                r.complete(if (ok) ContentPermission.VALUE_ALLOW else ContentPermission.VALUE_DENY)
            }
        }
        return r
    }

    /** O GeckoView precisa de uma permissão do Android (câmera, microfone, localização). */
    override fun onAndroidPermissionsRequest(session: GeckoSession, permissions: Array<out String>?, callback: PermissionDelegate.Callback) {
        val missing = permissions.orEmpty().filter { activity.checkSelfPermission(it) != android.content.pm.PackageManager.PERMISSION_GRANTED }
        if (missing.isEmpty()) { callback.grant(); return }
        activity.requestAndroidPermissions(missing.toTypedArray()) { granted -> if (granted) callback.grant() else callback.reject() }
    }

    /** Câmera e microfone (chamadas de vídeo): pergunta a cada vez, como o Firefox. */
    override fun onMediaPermissionRequest(
        session: GeckoSession, uri: String,
        video: Array<out PermissionDelegate.MediaSource>?, audio: Array<out PermissionDelegate.MediaSource>?,
        callback: PermissionDelegate.MediaCallback,
    ) {
        val cam = video?.firstOrNull { it.source == PermissionDelegate.MediaSource.SOURCE_CAMERA } ?: video?.firstOrNull()
        val mic = audio?.firstOrNull()
        if (cam == null && mic == null) { callback.reject(); return }
        val what = listOfNotNull(cam?.let { "a câmera" }, mic?.let { "o microfone" }).joinToString(" e ")
        activity.runOnUiThread {
            var answered = false
            AlertDialog.Builder(activity.ui)
                .setTitle("${site(uri)} quer usar $what")
                .setPositiveButton("Permitir") { _, _ -> answered = true; callback.grant(cam, mic) }
                .setNegativeButton("Bloquear") { _, _ -> answered = true; callback.reject() }
                .setOnDismissListener { if (!answered) callback.reject() }
                .show()
        }
    }
}
