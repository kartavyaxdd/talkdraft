package com.talkdraft.android

import android.graphics.drawable.GradientDrawable
import android.inputmethodservice.InputMethodService
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.TextView

/** A voice keyboard: tap the mic, speak, tap again, and the cleaned-up text is typed at the caret. */
class VoiceKeyboardService : InputMethodService() {
    private lateinit var dictation: Dictation
    private lateinit var status: TextView
    private lateinit var mic: ImageButton
    private var busy = false

    override fun onCreate() {
        super.onCreate()
        dictation = Dictation(this)
    }

    override fun onCreateInputView(): View {
        val dp = resources.displayMetrics.density
        val pad = (12 * dp).toInt()
        status = TextView(this).apply {
            gravity = Gravity.CENTER
            setTextColor(getColor(R.color.on_surface))
            textSize = 14f
            setPadding(pad, pad, pad, 0)
        }
        mic = ImageButton(this).apply {
            setImageResource(R.drawable.ic_mic)
            contentDescription = getString(R.string.mic_button)
            background = GradientDrawable().apply { shape = GradientDrawable.OVAL }
            setOnClickListener { toggle() }
        }
        val micSize = (72 * dp).toInt()

        fun key(label: String, desc: Int, onClick: () -> Unit) = Button(this).apply {
            text = label
            contentDescription = getString(desc)
            isAllCaps = false
            textSize = 18f
            setTextColor(getColor(R.color.on_surface))
            background = GradientDrawable().apply {
                cornerRadius = 10 * dp
                setColor(getColor(R.color.key))
            }
            setOnClickListener { onClick() }
        }

        val row = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(pad, pad, pad, pad)
            val keyParams = { LinearLayout.LayoutParams(0, (52 * dp).toInt(), 1f).apply { marginEnd = pad / 2; marginStart = pad / 2 } }
            addView(key("🌐", R.string.switch_keyboard) { switchKeyboard() }, keyParams())
            addView(key("␣", R.string.space) { currentInputConnection?.commitText(" ", 1) }, keyParams())
            addView(mic, LinearLayout.LayoutParams(micSize, micSize).apply { marginStart = pad; marginEnd = pad })
            addView(key("⌫", R.string.backspace) { sendDownUpKeyEvents(KeyEvent.KEYCODE_DEL) }, keyParams())
            addView(key("⏎", R.string.enter) { enter() }, keyParams())
        }

        render()
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(getColor(R.color.surface))
            addView(status)
            addView(row)
        }
    }

    override fun onStartInputView(info: EditorInfo?, restarting: Boolean) {
        super.onStartInputView(info, restarting)
        render()
    }

    override fun onFinishInputView(finishingInput: Boolean) {
        // Never keep the mic open once the keyboard is gone.
        if (dictation.isRecording) dictation.cancel()
        render()
        super.onFinishInputView(finishingInput)
    }

    private fun toggle() {
        if (busy) return
        when {
            !dictation.canRecord() -> return render(getString(R.string.need_mic))
            !dictation.isSignedIn() -> return render(getString(R.string.need_sign_in))
            dictation.isRecording -> {
                busy = true
                render(getString(R.string.transcribing))
                dictation.finish { result ->
                    busy = false
                    result.onSuccess { type(it); render() }
                        .onFailure { render(Dictation.errorText(this, it)) }
                }
            }
            else -> {
                runCatching { dictation.start() }
                    .onSuccess { render() }
                    .onFailure { render(Dictation.errorText(this, it)) }
            }
        }
    }

    private fun type(text: String) {
        val ic = currentInputConnection ?: return
        val before = ic.getTextBeforeCursor(1, 0)
        val spacer = if (!before.isNullOrEmpty() && !before.last().isWhitespace()) " " else ""
        ic.commitText(spacer + text, 1)
    }

    private fun enter() {
        val ic = currentInputConnection ?: return
        val action = (currentInputEditorInfo?.imeOptions ?: 0) and EditorInfo.IME_MASK_ACTION
        val multiLine = ((currentInputEditorInfo?.inputType ?: 0) and EditorInfo.TYPE_TEXT_FLAG_MULTI_LINE) != 0
        if (!multiLine && action != EditorInfo.IME_ACTION_NONE && action != EditorInfo.IME_ACTION_UNSPECIFIED) {
            ic.performEditorAction(action)
        } else {
            sendDownUpKeyEvents(KeyEvent.KEYCODE_ENTER)
        }
    }

    private fun switchKeyboard() {
        if (!switchToNextInputMethod(false)) {
            getSystemService(InputMethodManager::class.java).showInputMethodPicker()
        }
    }

    private fun render(message: String? = null) {
        if (!::status.isInitialized) return
        status.text = message ?: getString(
            when {
                busy -> R.string.transcribing
                dictation.isRecording -> R.string.listening
                else -> R.string.tap_to_speak
            }
        )
        (mic.background as GradientDrawable).setColor(
            getColor(if (dictation.isRecording) android.R.color.holo_red_dark else R.color.brand_fixed)
        )
        mic.isEnabled = !busy
        mic.alpha = if (busy) 0.5f else 1f
    }
}
