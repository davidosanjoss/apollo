package io.github.davidosanjoss.apollo

import android.app.AlertDialog
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.Intent
import android.net.Uri
import android.text.InputType
import android.view.View
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import java.util.Calendar
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoSession.PromptDelegate
import org.mozilla.geckoview.GeckoSession.PromptDelegate.PromptResponse

/**
 * As caixas que as páginas pedem (alert, confirm, prompt, <select>, <input type=date|color|file>,
 * login HTTP, "sair da página?"). Cada uma vira um diálogo do Android; fechar sem escolher
 * responde "dismiss" (a página segue como se o usuário tivesse cancelado).
 */
class PagePrompts(private val activity: MainActivity) : PromptDelegate {

    private fun dp(v: Int) = (v * activity.resources.displayMetrics.density).toInt()

    /** Diálogo que responde uma vez só: botão, item ou fechar (voltar, tocar fora). */
    private fun <P : PromptDelegate.BasePrompt> ask(
        prompt: P,
        build: (AlertDialog.Builder, (PromptResponse) -> Unit) -> Unit,
    ): GeckoResult<PromptResponse> {
        val result = GeckoResult<PromptResponse>()
        var done = false
        val finish = { r: PromptResponse -> if (!done) { done = true; result.complete(r) } }
        val b = AlertDialog.Builder(activity.ui)
        prompt.title?.takeIf { it.isNotBlank() }?.let { b.setTitle(it) }
        build(b, finish)
        b.setOnDismissListener { if (!done) finish(prompt.dismiss()) }
        activity.runOnUiThread { b.show() }
        return result
    }

    private fun box(vararg views: View) = LinearLayout(activity.ui).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(22), dp(8), dp(22), 0)
        views.forEach { addView(it, LinearLayout.LayoutParams(-1, -2)) }
    }

    override fun onAlertPrompt(session: GeckoSession, prompt: PromptDelegate.AlertPrompt): GeckoResult<PromptResponse> =
        ask(prompt) { b, done -> b.setMessage(prompt.message).setPositiveButton("OK") { _, _ -> done(prompt.dismiss()) } }

    override fun onButtonPrompt(session: GeckoSession, prompt: PromptDelegate.ButtonPrompt): GeckoResult<PromptResponse> =
        ask(prompt) { b, done ->
            b.setMessage(prompt.message)
                .setPositiveButton("OK") { _, _ -> done(prompt.confirm(PromptDelegate.ButtonPrompt.Type.POSITIVE)) }
                .setNegativeButton("Cancelar") { _, _ -> done(prompt.confirm(PromptDelegate.ButtonPrompt.Type.NEGATIVE)) }
        }

    override fun onTextPrompt(session: GeckoSession, prompt: PromptDelegate.TextPrompt): GeckoResult<PromptResponse> =
        ask(prompt) { b, done ->
            val input = EditText(activity.ui).apply { setText(prompt.defaultValue ?: ""); setSelectAllOnFocus(true) }
            b.setView(box(TextView(activity.ui).apply { text = prompt.message ?: "" }, input))
                .setPositiveButton("OK") { _, _ -> done(prompt.confirm(input.text.toString())) }
                .setNegativeButton("Cancelar") { _, _ -> done(prompt.dismiss()) }
        }

    override fun onAuthPrompt(session: GeckoSession, prompt: PromptDelegate.AuthPrompt): GeckoResult<PromptResponse> =
        ask(prompt) { b, done ->
            val onlyPassword = prompt.authOptions.flags and PromptDelegate.AuthPrompt.AuthOptions.Flags.ONLY_PASSWORD != 0
            val user = EditText(activity.ui).apply { hint = "Usuário"; setText(prompt.authOptions.username ?: ""); isSingleLine = true }
            val pass = EditText(activity.ui).apply {
                hint = "Senha"; isSingleLine = true
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
                setText(prompt.authOptions.password ?: "")
            }
            val views = listOfNotNull(TextView(activity.ui).apply { text = prompt.message ?: "" }, user.takeIf { !onlyPassword }, pass)
            b.setView(box(*views.toTypedArray()))
                .setPositiveButton("Entrar") { _, _ ->
                    done(if (onlyPassword) prompt.confirm(pass.text.toString()) else prompt.confirm(user.text.toString(), pass.text.toString()))
                }
                .setNegativeButton("Cancelar") { _, _ -> done(prompt.dismiss()) }
        }

    /** <select> (um ou vários), menus de contexto da página. Grupos (<optgroup>) viram títulos. */
    override fun onChoicePrompt(session: GeckoSession, prompt: PromptDelegate.ChoicePrompt): GeckoResult<PromptResponse> {
        val flat = mutableListOf<Pair<PromptDelegate.ChoicePrompt.Choice, Boolean>>() // (opção, é título de grupo)
        fun walk(items: Array<PromptDelegate.ChoicePrompt.Choice>) {
            for (c in items) {
                if (c.separator) continue
                val group = c.items != null
                flat += c to group
                c.items?.let { walk(it) }
            }
        }
        walk(prompt.choices)
        val labels = flat.map { (c, group) -> if (group) "— ${c.label} —" else c.label }.toTypedArray()
        return ask(prompt) { b, done ->
            prompt.message?.takeIf { it.isNotBlank() }?.let { b.setTitle(it) }
            if (prompt.type == PromptDelegate.ChoicePrompt.Type.MULTIPLE) {
                val checked = flat.map { it.first.selected }.toBooleanArray()
                b.setMultiChoiceItems(labels, checked) { d, i, on ->
                    if (flat[i].second || flat[i].first.disabled) (d as AlertDialog).listView.setItemChecked(i, false) else checked[i] = on
                }
                    .setPositiveButton("OK") { _, _ ->
                        done(prompt.confirm(flat.filterIndexed { i, (c, g) -> checked[i] && !g && !c.disabled }.map { it.first }.toTypedArray()))
                    }
                    .setNegativeButton("Cancelar") { _, _ -> done(prompt.dismiss()) }
            } else {
                val selected = flat.indexOfFirst { it.first.selected && !it.second }
                b.setSingleChoiceItems(labels, selected) { d, i ->
                    val (c, group) = flat[i]
                    if (group || c.disabled) return@setSingleChoiceItems
                    done(prompt.confirm(c))
                    d.dismiss()
                }
            }
        }
    }

    override fun onColorPrompt(session: GeckoSession, prompt: PromptDelegate.ColorPrompt): GeckoResult<PromptResponse> {
        val colors = (prompt.predefinedValues?.toList().orEmpty() + listOf(
            "#000000", "#ffffff", "#e74c3c", "#e67e22", "#f1c40f", "#2ecc71", "#1abc9c", "#3498db", "#7c5cff", "#9b59b6", "#95a5a6",
        )).distinct()
        return ask(prompt) { b, done ->
            val input = EditText(activity.ui).apply { setText(prompt.defaultValue ?: "#000000"); isSingleLine = true }
            b.setTitle(prompt.title ?: "Cor")
                .setItems(colors.toTypedArray()) { _, i -> done(prompt.confirm(colors[i])) }
                .setView(box(input))
                .setPositiveButton("OK") { _, _ ->
                    val v = input.text.toString().trim()
                    done(if (Regex("^#[0-9a-fA-F]{6}$").matches(v)) prompt.confirm(v.lowercase()) else prompt.dismiss())
                }
                .setNegativeButton("Cancelar") { _, _ -> done(prompt.dismiss()) }
        }
    }

    /** Data, hora, mês, semana: os seletores do Android; o valor volta no formato do HTML. */
    override fun onDateTimePrompt(session: GeckoSession, prompt: PromptDelegate.DateTimePrompt): GeckoResult<PromptResponse> {
        val result = GeckoResult<PromptResponse>()
        val type = prompt.type
        val now = Calendar.getInstance()
        val initial = DateValues.parse(type, prompt.defaultValue) ?: DateValues.Parts(now.get(Calendar.YEAR), now.get(Calendar.MONTH) + 1,
            now.get(Calendar.DAY_OF_MONTH), now.get(Calendar.HOUR_OF_DAY), now.get(Calendar.MINUTE))
        var done = false
        fun finish(r: () -> PromptResponse) { if (!done) { done = true; result.complete(r()) } }
        fun pickTime(p: DateValues.Parts) {
            TimePickerDialog(activity.ui, { _, h, m -> finish { prompt.confirm(DateValues.format(type, p.copy(hour = h, minute = m))) } },
                p.hour, p.minute, true).apply {
                setOnCancelListener { finish { prompt.dismiss() } }
                setButton(android.content.DialogInterface.BUTTON_NEUTRAL, "Limpar") { _, _ -> finish { prompt.confirm("") } }
            }.show()
        }
        activity.runOnUiThread {
            if (type == PromptDelegate.DateTimePrompt.Type.TIME) { pickTime(initial); return@runOnUiThread }
            DatePickerDialog(activity.ui, { _, y, m, d ->
                val p = initial.copy(year = y, month = m + 1, day = d)
                if (type == PromptDelegate.DateTimePrompt.Type.DATETIME_LOCAL) pickTime(p)
                else finish { prompt.confirm(DateValues.format(type, p)) }
            }, initial.year, initial.month - 1, initial.day).apply {
                setOnCancelListener { finish { prompt.dismiss() } }
                setButton(android.content.DialogInterface.BUTTON_NEUTRAL, "Limpar") { _, _ -> finish { prompt.confirm("") } }
            }.show()
        }
        return result
    }

    /** <input type=file>: o seletor do Android (vários arquivos quando a página aceita). */
    override fun onFilePrompt(session: GeckoSession, prompt: PromptDelegate.FilePrompt): GeckoResult<PromptResponse> {
        val result = GeckoResult<PromptResponse>()
        val mimes = prompt.mimeTypes?.filter { it.contains('/') }.orEmpty()
        val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = if (mimes.size == 1) mimes[0] else "*/*"
            if (mimes.size > 1) putExtra(Intent.EXTRA_MIME_TYPES, mimes.toTypedArray())
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, prompt.type == PromptDelegate.FilePrompt.Type.MULTIPLE)
        }
        activity.pickForResult(Intent.createChooser(intent, "Escolher arquivo")) { data ->
            val uris = buildList<Uri> {
                data?.clipData?.let { c -> for (i in 0 until c.itemCount) add(c.getItemAt(i).uri) }
                if (isEmpty()) data?.data?.let { add(it) }
            }
            if (uris.isEmpty()) { result.complete(prompt.dismiss()); return@pickForResult }
            // O GeckoView só envia arquivos locais (content:// dá "Unrecognized path"):
            // copia para o cache, com o nome original, fora da thread da interface.
            Thread {
                val files = uris.mapIndexedNotNull { i, uri -> copyToCache(uri, i) }
                activity.runOnUiThread {
                    result.complete(when {
                        files.isEmpty() -> prompt.dismiss()
                        prompt.type == PromptDelegate.FilePrompt.Type.MULTIPLE -> prompt.confirm(activity, files.toTypedArray())
                        else -> prompt.confirm(activity, files[0])
                    })
                }
            }.start()
        }
        return result
    }

    private fun copyToCache(uri: Uri, index: Int): Uri? = try {
        val name = activity.contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { c -> if (c.moveToFirst()) c.getString(0) else null }
        val dir = java.io.File(activity.cacheDir, "uploads/${System.currentTimeMillis()}-$index").apply { mkdirs() }
        val file = java.io.File(dir, DownloadNames.safe(name ?: uri.lastPathSegment ?: "arquivo"))
        activity.contentResolver.openInputStream(uri)!!.use { input -> file.outputStream().use { input.copyTo(it) } }
        Uri.fromFile(file)
    } catch (e: Exception) {
        android.util.Log.w("Apollo", "Não deu para ler o arquivo escolhido", e)
        null
    }

    /** Pop-up que a página abriu sem toque do usuário: pergunta, como os navegadores. */
    override fun onPopupPrompt(session: GeckoSession, prompt: PromptDelegate.PopupPrompt): GeckoResult<PromptResponse> =
        ask(prompt) { b, done ->
            b.setTitle("Abrir pop-up?").setMessage(prompt.targetUri ?: "A página quer abrir uma janela.")
                .setPositiveButton("Abrir") { _, _ -> done(prompt.confirm(AllowOrDeny.ALLOW)) }
                .setNegativeButton("Bloquear") { _, _ -> done(prompt.confirm(AllowOrDeny.DENY)) }
        }

    override fun onBeforeUnloadPrompt(session: GeckoSession, prompt: PromptDelegate.BeforeUnloadPrompt): GeckoResult<PromptResponse> =
        ask(prompt) { b, done ->
            b.setTitle("Sair da página?").setMessage("O que você escreveu pode não ser salvo.")
                .setPositiveButton("Sair") { _, _ -> done(prompt.confirm(AllowOrDeny.ALLOW)) }
                .setNegativeButton("Ficar") { _, _ -> done(prompt.confirm(AllowOrDeny.DENY)) }
        }

    override fun onRepostConfirmPrompt(session: GeckoSession, prompt: PromptDelegate.RepostConfirmPrompt): GeckoResult<PromptResponse> =
        ask(prompt) { b, done ->
            b.setTitle("Enviar o formulário de novo?").setMessage("A página vai repetir o que foi enviado (ex.: uma compra).")
                .setPositiveButton("Enviar") { _, _ -> done(prompt.confirm(AllowOrDeny.ALLOW)) }
                .setNegativeButton("Cancelar") { _, _ -> done(prompt.confirm(AllowOrDeny.DENY)) }
        }

    /** navigator.share(): o compartilhar do Android. */
    override fun onSharePrompt(session: GeckoSession, prompt: PromptDelegate.SharePrompt): GeckoResult<PromptResponse> {
        val text = listOfNotNull(prompt.text, prompt.uri).joinToString("\n").ifBlank { return GeckoResult.fromValue(prompt.dismiss()) }
        activity.runOnUiThread {
            activity.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"; putExtra(Intent.EXTRA_TEXT, text); prompt.title?.let { putExtra(Intent.EXTRA_SUBJECT, it) }
            }, "Compartilhar"))
        }
        return GeckoResult.fromValue(prompt.confirm(PromptDelegate.SharePrompt.Result.SUCCESS))
    }
}
