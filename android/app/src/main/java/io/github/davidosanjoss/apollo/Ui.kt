package io.github.davidosanjoss.apollo

import android.app.Activity
import android.app.Dialog
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/** Cores do computador (src/renderer/styles.css), claro e escuro. */
class Palette(val dark: Boolean) {
    private fun c(light: String, darkHex: String) = Color.parseColor(if (dark) darkHex else light)
    val bg = c("#f4f4f2", "#1b1c1f")
    val side = c("#ededea", "#202125")
    val panel = c("#fbfbfa", "#26272b")
    val panel2 = c("#ececea", "#34353a")
    val page = c("#ffffff", "#1e1f22")
    val pop = c("#ffffff", "#2a2b30")
    val line = c("#e2e2df", "#3a3b41")
    val sel = c("#e0e0dc", "#33353b")
    val off = c("#d3d4d0", "#55565c")
    val text = c("#1f2023", "#ececee")
    val body = c("#3a3b40", "#c9cacf")
    val muted = c("#6b6c72", "#9c9da3")
    val icon = c("#45464c", "#d4d5da")
    val accent = c("#2f6feb", "#4c86f5")
    val danger = c("#c9453a", "#ef6b5f")
    val ok = c("#2e9e5b", "#4cc27f")
    val scrim = Color.parseColor("#61141416")
    /** Fundo suave de uma cor (grupo de abas, aviso). */
    fun tint(color: Int, alpha: Int = if (dark) 46 else 31) = Color.argb(alpha, Color.red(color), Color.green(color), Color.blue(color))
}

/** Peças da tela no visual do computador (botões de ícone, folhas de baixo, linhas). */
class Ui(val ctx: Context, val p: Palette) {
    val density = ctx.resources.displayMetrics.density
    fun dp(v: Int) = (v * density).toInt()
    fun dpf(v: Float) = v * density

    fun round(color: Int, radiusDp: Int, stroke: Int? = null, strokeDp: Float = 1f) = GradientDrawable().apply {
        setColor(color); cornerRadius = dpf(radiusDp.toFloat())
        if (stroke != null) setStroke(dpf(strokeDp).toInt(), stroke)
    }

    /** Toque com onda, contida no formato (cantos arredondados). */
    fun ripple(base: Drawable?, radiusDp: Int = 10): Drawable =
        RippleDrawable(ColorStateList.valueOf(p.tint(p.text, 36)), base, round(Color.WHITE, radiusDp))

    fun icon(res: Int, tint: Int = p.icon, sizeDp: Int = 22) = ImageView(ctx).apply {
        setImageResource(res); imageTintList = ColorStateList.valueOf(tint)
        scaleType = ImageView.ScaleType.CENTER_INSIDE
        layoutParams = LinearLayout.LayoutParams(dp(sizeDp), dp(sizeDp))
    }

    /** [padDp] > 0 encolhe o ícone dentro do botão (ex.: o × dos cartões). */
    fun iconButton(res: Int, desc: String, tint: Int = p.icon, padDp: Int = 0, click: (View) -> Unit) = ImageView(ctx).apply {
        setImageResource(res); imageTintList = ColorStateList.valueOf(tint)
        scaleType = if (padDp > 0) ImageView.ScaleType.FIT_CENTER else ImageView.ScaleType.CENTER
        if (padDp > 0) setPadding(dp(padDp), dp(padDp), dp(padDp), dp(padDp))
        background = ripple(null, 12)
        contentDescription = desc
        isClickable = true; isFocusable = true
        setOnClickListener(click)
    }

    fun text(s: CharSequence, sizeSp: Float = 15f, color: Int = p.text, bold: Boolean = false, lines: Int = 0) = TextView(ctx).apply {
        text = s; textSize = sizeSp; setTextColor(color)
        if (bold) typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        if (lines > 0) { maxLines = lines; ellipsize = TextUtils.TruncateAt.END }
    }

    /** Botão de texto: cheio (azul) ou contornado. */
    fun button(label: String, filled: Boolean = false, color: Int = if (filled) Color.WHITE else p.text, click: () -> Unit) = TextView(ctx).apply {
        text = label; textSize = 15f; gravity = Gravity.CENTER
        typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        setTextColor(color)
        setPadding(dp(16), 0, dp(16), 0)
        minHeight = dp(46)
        background = ripple(if (filled) round(p.accent, 12) else round(p.pop, 12, p.line), 12)
        isClickable = true
        setOnClickListener { click() }
    }

    /** Linha de lista: ícone, texto, detalhe à direita. */
    fun row(iconRes: Int?, label: CharSequence, hint: CharSequence? = null, labelColor: Int = p.text, click: (() -> Unit)?) = LinearLayout(ctx).apply {
        orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
        minimumHeight = dp(48); setPadding(dp(10), 0, dp(10), 0)
        if (iconRes != null) addView(icon(iconRes, sizeDp = 22).apply { (layoutParams as LinearLayout.LayoutParams).marginEnd = dp(14) })
        addView(text(label, 15f, labelColor, lines = 2), LinearLayout.LayoutParams(0, -2, 1f))
        if (hint != null) addView(text(hint, 13f, p.muted, lines = 1).apply { setPadding(dp(8), 0, 0, 0) })
        if (click != null) { background = ripple(null, 10); isClickable = true; setOnClickListener { click() } }
    }

    fun divider() = View(ctx).apply {
        setBackgroundColor(p.line)
        layoutParams = LinearLayout.LayoutParams(-1, dp(1)).apply { setMargins(dp(4), dp(4), dp(4), dp(4)) }
    }

    fun caption(s: String) = text(s, 12f, p.muted, bold = true).apply { setPadding(dp(10), dp(10), dp(10), dp(4)) }

    /** Cartão branco com borda, para agrupar linhas (como as listas do computador). */
    fun card() = LinearLayout(ctx).apply {
        orientation = LinearLayout.VERTICAL
        background = round(p.pop, 12, p.line)
        clipToOutline = true
    }

    /** Marca quadrada arredondada (workspace, favicon): cor + letras. */
    fun mark(letters: String, color: Int, sizeDp: Int = 28, radiusDp: Int = 8, textSp: Float = 13f, dashed: Boolean = false) = TextView(ctx).apply {
        text = letters; gravity = Gravity.CENTER; textSize = textSp
        typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        setTextColor(Color.WHITE)
        background = round(color, radiusDp).apply { if (dashed) setStroke(dp(1), p.muted, dpf(3f), dpf(2f)) }
        layoutParams = LinearLayout.LayoutParams(dp(sizeDp), dp(sizeDp))
    }

    // ------------------------------------------------------------ folhas

    /** Folha de baixo (menu, proteção, senhas, permissões) ou gaveta da esquerda (workspaces). */
    class Sheet(val activity: Activity, val ui: Ui, val fromLeft: Boolean = false) {
        val dialog = Dialog(activity)
        val body = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }

        fun show(): Sheet {
            val p = ui.p
            dialog.requestWindowFeature(Window.FEATURE_NO_TITLE)
            val scroll = ScrollView(activity).apply { isFillViewport = false; addView(body) }
            val frame = LinearLayout(activity).apply {
                orientation = LinearLayout.VERTICAL
                if (fromLeft) {
                    background = ColorDrawable(p.side)
                    setPadding(ui.dp(12), ui.dp(16), ui.dp(12), ui.dp(16))
                } else {
                    background = GradientDrawable().apply {
                        setColor(p.panel)
                        val r = ui.dpf(22f)
                        cornerRadii = floatArrayOf(r, r, r, r, 0f, 0f, 0f, 0f)
                    }
                    setPadding(ui.dp(14), ui.dp(8), ui.dp(14), ui.dp(18))
                    addView(FrameLayout(activity).apply {
                        addView(View(activity).apply { background = ui.round(p.off, 2) }, FrameLayout.LayoutParams(ui.dp(36), ui.dp(4), Gravity.CENTER))
                    }, LinearLayout.LayoutParams(-1, ui.dp(16)))
                }
                addView(scroll, LinearLayout.LayoutParams(-1, -2))
            }
            // Gaveta da esquerda vai até o topo: o conteúdo começa abaixo da barra de status.
            frame.setOnApplyWindowInsetsListener { v, insets ->
                val bars = insets.getInsets(android.view.WindowInsets.Type.systemBars())
                if (fromLeft) v.setPadding(ui.dp(12), ui.dp(16) + bars.top, ui.dp(12), ui.dp(16) + bars.bottom)
                else v.setPadding(ui.dp(14), ui.dp(8), ui.dp(14), ui.dp(18) + bars.bottom)
                insets
            }
            dialog.setContentView(frame)
            dialog.window?.apply {
                setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
                setDimAmount(0.38f)
                addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
                if (fromLeft) {
                    setGravity(Gravity.START or Gravity.FILL_VERTICAL)
                    setLayout(ui.dp(300), ViewGroup.LayoutParams.MATCH_PARENT)
                    setWindowAnimations(android.R.style.Animation_Translucent)
                } else {
                    setGravity(Gravity.BOTTOM)
                    setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                    setWindowAnimations(android.R.style.Animation_InputMethod)
                }
                // Folha alta (lista grande) não passa de 85% da tela.
                frame.post {
                    val max = (activity.resources.displayMetrics.heightPixels * 0.85).toInt()
                    if (!fromLeft && frame.height > max) setLayout(ViewGroup.LayoutParams.MATCH_PARENT, max)
                }
            }
            dialog.show()
            return this
        }

        fun dismiss() = dialog.dismiss()
    }
}
