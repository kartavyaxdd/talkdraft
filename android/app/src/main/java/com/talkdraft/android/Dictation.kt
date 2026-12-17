package com.talkdraft.android

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.Looper
import java.io.File

/** Record → /api/transcribe → optional cleanup. Used by the keyboard and the app's "Try it". */
class Dictation(private val context: Context) {
    private val store = Store(context)
    private val cloud = Cloud(store)
    private val main = Handler(Looper.getMainLooper())
    private val file = File(context.cacheDir, "dictation.webm")
    private var recorder: MediaRecorder? = null

    val isRecording get() = recorder != null

    fun canRecord() =
        context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    fun isSignedIn() = store.token != null

    fun start() {
        file.delete()
        val r = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(context) else @Suppress("DEPRECATION") MediaRecorder()
        r.setAudioSource(MediaRecorder.AudioSource.VOICE_RECOGNITION)
        r.setOutputFormat(MediaRecorder.OutputFormat.WEBM)
        r.setAudioEncoder(MediaRecorder.AudioEncoder.OPUS)
        r.setAudioChannels(1)
        r.setAudioEncodingBitRate(32_000)
        r.setOutputFile(file.absolutePath)
        r.prepare()
        r.start()
        recorder = r
    }

    /** Drops the recording without uploading it. */
    fun cancel() {
        stopRecorder()
        file.delete()
    }

    /** Stops, uploads and calls back on the main thread with the text or the error. */
    fun finish(onResult: (Result<String>) -> Unit) {
        if (!stopRecorder()) {
            onResult(Result.failure(CloudError(CloudError.Kind.NO_SPEECH, "No speech detected")))
            return
        }
        Thread {
            val result = runCatching {
                val raw = cloud.transcribe(file)
                (if (store.cleanup) cloud.cleanup(raw) else raw).also { store.addHistory(it) }
            }
            file.delete()
            // An expired session goes back to the app's sign-in form.
            if ((result.exceptionOrNull() as? CloudError)?.kind == CloudError.Kind.AUTH_EXPIRED) store.signOut()
            main.post { onResult(result) }
        }.start()
    }

    /** False when nothing usable was recorded (MediaRecorder throws on a stop with no data). */
    private fun stopRecorder(): Boolean {
        val r = recorder ?: return false
        recorder = null
        val ok = runCatching { r.stop() }.isSuccess
        r.release()
        return ok && file.length() > 0
    }

    companion object {
        fun errorText(context: Context, e: Throwable): String = when ((e as? CloudError)?.kind) {
            CloudError.Kind.NO_SPEECH -> context.getString(R.string.no_speech)
            CloudError.Kind.LIMIT_REACHED -> context.getString(R.string.limit_reached)
            CloudError.Kind.AUTH_EXPIRED -> context.getString(R.string.session_expired)
            else -> context.getString(R.string.failed, e.message ?: e.javaClass.simpleName)
        }
    }
}
