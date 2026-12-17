package com.talkdraft.android

import android.content.Context
import org.json.JSONArray

/** Settings, the session token and recent dictations, shared by the app and the keyboard. */
class Store(context: Context) {
    // shortcut: the bearer token sits in app-private SharedPreferences, not the Keystore;
    // encrypt it before shipping to users on rooted or shared devices.
    private val prefs = context.applicationContext.getSharedPreferences("talkdraft", Context.MODE_PRIVATE)

    var authUrl: String
        get() = prefs.getString("authUrl", null) ?: DEFAULT_AUTH_URL
        set(v) = prefs.edit().putString("authUrl", v.trim().trimEnd('/')).apply()

    var apiUrl: String
        get() = prefs.getString("apiUrl", null) ?: DEFAULT_API_URL
        set(v) = prefs.edit().putString("apiUrl", v.trim().trimEnd('/')).apply()

    var token: String?
        get() = prefs.getString("token", null)
        set(v) = prefs.edit().putString("token", v).apply()

    var email: String?
        get() = prefs.getString("email", null)
        set(v) = prefs.edit().putString("email", v).apply()

    var cleanup: Boolean
        get() = prefs.getBoolean("cleanup", true)
        set(v) = prefs.edit().putBoolean("cleanup", v).apply()

    val history: List<String>
        get() {
            val arr = JSONArray(prefs.getString("history", "[]"))
            return List(arr.length()) { arr.getString(it) }
        }

    fun addHistory(text: String) {
        val next = (listOf(text) + history).take(MAX_HISTORY)
        prefs.edit().putString("history", JSONArray(next).toString()).apply()
    }

    fun signOut() {
        prefs.edit().remove("token").remove("email").apply()
    }

    companion object {
        const val DEFAULT_AUTH_URL = "https://auth.openwhispr.com"
        const val DEFAULT_API_URL = "https://api.openwhispr.com"
        const val MAX_HISTORY = 50
    }
}
