package com.talkdraft.android

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.graphics.Typeface
import android.os.Bundle
import android.provider.Settings
import android.text.InputType
import android.view.View
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast

/** Companion app: setup, sign-in, a place to try dictation, and recent dictations. */
class MainActivity : Activity() {
    private lateinit var store: Store
    private lateinit var dictation: Dictation
    private lateinit var root: LinearLayout
    private var tryResult: String? = null
    private var signingIn = false
    private var transcribing = false
    private var signInError: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = Store(this)
        dictation = Dictation(this)
        val pad = dp(20)
        root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(pad, pad, pad, pad) }
        setContentView(ScrollView(this).apply { addView(root); fitsSystemWindows = true })
    }

    override fun onResume() {
        super.onResume()
        render()
    }

    override fun onPause() {
        if (dictation.isRecording) dictation.cancel()
        super.onPause()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<String>, grantResults: IntArray) = render()

    private fun render() {
        root.removeAllViews()

        heading(R.string.setup_title)
        if (dictation.canRecord()) text(getString(R.string.mic_granted))
        else button(R.string.grant_mic) { requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 1) }
        button(R.string.enable_keyboard) { startActivity(Intent(Settings.ACTION_INPUT_METHOD_SETTINGS)) }
        button(R.string.choose_keyboard) { getSystemService(InputMethodManager::class.java).showInputMethodPicker() }

        heading(R.string.account_title)
        val email = store.email
        if (store.token != null && email != null) {
            text(getString(R.string.signed_in_as, email))
            button(R.string.sign_out) { background({ Cloud(store).signOut() }) { render() } }
        } else {
            val emailField = field(R.string.email, InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS)
            val passwordField = field(R.string.password, InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
            signInError?.let { text(it) }
            button(if (signingIn) R.string.signing_in else R.string.sign_in, enabled = !signingIn) {
                signingIn = true
                signInError = null
                render()
                val e = emailField.text.toString().trim()
                val p = passwordField.text.toString()
                background({ Cloud(store).signIn(e, p) }) { err ->
                    signingIn = false
                    signInError = err?.let { Dictation.errorText(this, it) }
                    render()
                }
            }
        }
        root.addView(CheckBox(this).apply {
            setText(R.string.cleanup)
            isChecked = store.cleanup
            setOnCheckedChangeListener { _, on -> store.cleanup = on }
        })

        heading(R.string.servers)
        val authField = field(R.string.auth_url, InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI, store.authUrl)
        val apiField = field(R.string.api_url, InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI, store.apiUrl)
        button(R.string.save) {
            store.authUrl = authField.text.toString()
            store.apiUrl = apiField.text.toString()
            render()
        }

        heading(R.string.try_title)
        text(tryResult ?: getString(R.string.try_hint))
        val tryLabel = when {
            transcribing -> R.string.transcribing
            dictation.isRecording -> R.string.listening
            else -> R.string.tap_to_speak
        }
        button(tryLabel, enabled = !transcribing) { toggleTry() }

        heading(R.string.history_title)
        val history = store.history
        if (history.isEmpty()) text(getString(R.string.history_empty))
        for (item in history) {
            text(item).apply {
                setPadding(0, dp(8), 0, dp(8))
                setOnClickListener {
                    getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("TalkDraft", item))
                    Toast.makeText(this@MainActivity, R.string.copied, Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    private fun toggleTry() {
        when {
            !dictation.canRecord() -> tryResult = getString(R.string.need_mic)
            !dictation.isSignedIn() -> tryResult = getString(R.string.need_sign_in)
            dictation.isRecording -> {
                transcribing = true
                dictation.finish { result ->
                    transcribing = false
                    tryResult = result.fold({ it }, { Dictation.errorText(this, it) })
                    render()
                }
            }
            else -> runCatching { dictation.start() }.onFailure { tryResult = Dictation.errorText(this, it) }
        }
        render()
    }

    /** Runs [work] off the main thread, then [done] on it with the error, if any. */
    private fun background(work: () -> Unit, done: (Throwable?) -> Unit) {
        Thread {
            val err = runCatching(work).exceptionOrNull()
            runOnUiThread { if (!isDestroyed) done(err) }
        }.start()
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private fun heading(res: Int) = text(getString(res)).apply {
        textSize = 20f
        setTypeface(typeface, Typeface.BOLD)
        setPadding(0, dp(24), 0, dp(8))
    }

    private fun text(s: String) = TextView(this).apply {
        text = s
        textSize = 16f
        setTextColor(getColor(R.color.on_surface))
        root.addView(this)
    }

    private fun button(res: Int, enabled: Boolean = true, onClick: () -> Unit) = Button(this).apply {
        setText(res)
        isAllCaps = false
        isEnabled = enabled
        setOnClickListener { onClick() }
        root.addView(this)
    }

    private fun field(hint: Int, type: Int, value: String = "") = EditText(this).apply {
        setHint(hint)
        inputType = type
        setText(value)
        importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_YES
        root.addView(this)
    }
}
