package io.github.davidosanjoss.apollo

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import org.mozilla.geckoview.WebNotification
import org.mozilla.geckoview.WebNotificationDelegate

/**
 * Notificações do Android: as dos sites (WhatsApp Web, e-mail…) e "download concluído".
 * Tocar numa notificação de site abre o Apollo e avisa a página (como clicar no computador).
 */
class Notifier(private val context: Context) : WebNotificationDelegate {
    private val nm = context.getSystemService(NotificationManager::class.java)
    private val open = mutableMapOf<Int, WebNotification>()

    init {
        nm.createNotificationChannel(NotificationChannel(SITES, "Notificações dos sites", NotificationManager.IMPORTANCE_DEFAULT))
        nm.createNotificationChannel(NotificationChannel(DOWNLOADS, "Downloads", NotificationManager.IMPORTANCE_LOW))
    }

    private fun idOf(n: WebNotification) = (n.tag.ifEmpty { "${n.origin}:${n.title}" }).hashCode()

    override fun onShowNotification(n: WebNotification) {
        val id = idOf(n)
        open[id] = n
        val click = PendingIntent.getActivity(context, id,
            Intent(context, MainActivity::class.java).setAction(ACTION_CLICK).putExtra(EXTRA_ID, id),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val site = n.origin?.let { Uri.parse(it).host?.removePrefix("www.") }
        val notification = Notification.Builder(context, SITES)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(n.title)
            .setContentText(n.text)
            .setStyle(Notification.BigTextStyle().bigText(n.text))
            .setSubText(site)
            .setContentIntent(click)
            .setAutoCancel(true)
            .build()
        nm.notify(TAG, id, notification)
    }

    override fun onCloseNotification(n: WebNotification) {
        val id = idOf(n)
        open.remove(id)
        nm.cancel(TAG, id)
    }

    /** A pessoa tocou na notificação: a página recebe o "click". */
    fun clicked(id: Int) { open.remove(id)?.click() }

    fun downloadDone(item: Downloads.Item, open: Intent) {
        val tap = PendingIntent.getActivity(context, item.uri.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        nm.notify("download", item.uri.hashCode(), Notification.Builder(context, DOWNLOADS)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(item.name)
            .setContentText("Download concluído. Toque para abrir.")
            .setContentIntent(tap)
            .setAutoCancel(true)
            .build())
    }

    companion object {
        const val SITES = "sites"
        const val DOWNLOADS = "downloads"
        const val TAG = "site"
        const val ACTION_CLICK = "io.github.davidosanjoss.apollo.NOTIFICATION_CLICK"
        const val EXTRA_ID = "id"
    }
}
