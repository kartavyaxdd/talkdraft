package com.talkdraft.android

import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale

class CloudError(val kind: Kind, message: String) : Exception(message) {
    enum class Kind { AUTH_EXPIRED, LIMIT_REACHED, NO_SPEECH, NETWORK, SERVER }
}

/**
 * The same cloud calls desktop makes: Better Auth email sign-in (bearer plugin),
 * POST /api/transcribe (multipart "file") and POST /api/reason for cleanup.
 * Blocking; call off the main thread.
 */
class Cloud(private val store: Store) {

    fun signIn(email: String, password: String) {
        val body = JSONObject().put("email", email).put("password", password).toString()
        val conn = open("${store.authUrl}/api/auth/sign-in/email", auth = false)
        conn.setRequestProperty("Content-Type", "application/json")
        val (code, text) = send(conn, body.toByteArray())
        if (code !in 200..299) {
            val msg = runCatching { JSONObject(text).optString("message") }.getOrNull()
            throw CloudError(CloudError.Kind.SERVER, msg?.takeIf { it.isNotBlank() } ?: "HTTP $code")
        }
        val json = JSONObject(text)
        val token = conn.getHeaderField("set-auth-token") ?: json.optString("token").takeIf { it.isNotBlank() }
            ?: throw CloudError(CloudError.Kind.SERVER, "Sign-in returned no token")
        store.token = token
        store.email = json.optJSONObject("user")?.optString("email") ?: email
    }

    fun signOut() {
        runCatching {
            val conn = open("${store.authUrl}/api/auth/sign-out")
            conn.setRequestProperty("Content-Type", "application/json")
            send(conn, "{}".toByteArray())
        }
        store.signOut()
    }

    fun transcribe(audio: File): String {
        val boundary = "----TalkDraft${System.currentTimeMillis()}"
        val fields = mapOf("source" to "dictation", "clientType" to "android")
        val body = buildString {
            append("--$boundary\r\n")
            append("Content-Disposition: form-data; name=\"file\"; filename=\"audio.webm\"\r\n")
            append("Content-Type: audio/webm\r\n\r\n")
        }.toByteArray() + audio.readBytes() + buildString {
            append("\r\n")
            for ((k, v) in fields) append("--$boundary\r\nContent-Disposition: form-data; name=\"$k\"\r\n\r\n$v\r\n")
            append("--$boundary--\r\n")
        }.toByteArray()

        val conn = open("${store.apiUrl}/api/transcribe")
        conn.setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
        val (code, text) = send(conn, body)
        val json = runCatching { JSONObject(text) }.getOrNull()
        when {
            code == 401 -> throw CloudError(CloudError.Kind.AUTH_EXPIRED, "Session expired")
            code == 429 -> throw CloudError(CloudError.Kind.LIMIT_REACHED, "Weekly Cloud word limit reached")
            code == 422 && json?.optString("code") == "NO_SPEECH_DETECTED" ->
                throw CloudError(CloudError.Kind.NO_SPEECH, "No speech detected")
            code != 200 -> throw CloudError(CloudError.Kind.SERVER, json?.optString("error")?.ifBlank { null } ?: "HTTP $code")
        }
        val result = json?.optString("text").orEmpty().trim()
        if (result.isEmpty()) throw CloudError(CloudError.Kind.NO_SPEECH, "No speech detected")
        return result
    }

    /** Cleanup like desktop's cloud path; returns the raw text when cleanup fails, so a dictation is never lost. */
    fun cleanup(text: String): String = runCatching {
        val body = JSONObject()
            .put("text", text)
            .put("promptMode", "cleanup")
            .put("purpose", "cleanup")
            .put("clientType", "android")
            .put("locale", Locale.getDefault().language)
            .toString()
        val conn = open("${store.apiUrl}/api/reason")
        conn.setRequestProperty("Content-Type", "application/json")
        val (code, resp) = send(conn, body.toByteArray())
        if (code != 200) return text
        JSONObject(resp).optString("text").trim().ifEmpty { text }
    }.getOrDefault(text)

    private fun open(url: String, auth: Boolean = true): HttpURLConnection {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.requestMethod = "POST"
        conn.doOutput = true
        conn.connectTimeout = 15_000
        conn.readTimeout = 60_000
        conn.setRequestProperty("x-openwhispr-source", "android")
        if (auth) {
            val token = store.token ?: throw CloudError(CloudError.Kind.AUTH_EXPIRED, "Not signed in")
            conn.setRequestProperty("Authorization", "Bearer $token")
        }
        return conn
    }

    private fun send(conn: HttpURLConnection, body: ByteArray): Pair<Int, String> {
        try {
            conn.outputStream.use { it.write(body) }
            val code = conn.responseCode
            // Better Auth may rotate the session token on any response.
            conn.getHeaderField("set-auth-token")?.takeIf { it.isNotBlank() && store.token != null }?.let { store.token = it }
            val stream = if (code < 400) conn.inputStream else conn.errorStream
            return code to (stream?.bufferedReader()?.use { it.readText() } ?: "")
        } catch (e: java.io.IOException) {
            throw CloudError(CloudError.Kind.NETWORK, e.message ?: "Network error")
        } finally {
            conn.disconnect()
        }
    }
}
