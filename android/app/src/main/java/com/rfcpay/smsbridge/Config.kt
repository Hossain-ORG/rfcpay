package com.rfcpay.smsbridge

import android.content.Context
import android.util.Base64
import org.json.JSONObject

data class Config(val url: String, val apiKey: String, val secret: String, val savedAt: Long) {
    companion object {
        private fun prefs(context: Context) = context.getSharedPreferences("config", Context.MODE_PRIVATE)

        fun load(context: Context): Config? {
            val p = prefs(context)
            return Config(
                url = p.getString("url", null) ?: return null,
                apiKey = p.getString("apiKey", null) ?: return null,
                secret = p.getString("secret", null) ?: return null,
                savedAt = p.getLong("savedAt", 0),
            )
        }

        /** Reads the "setup code" from Admin → Settings; null when it isn't one. */
        fun parse(code: String): Config? = try {
            val json = JSONObject(String(Base64.decode(code.trim(), Base64.DEFAULT)))
            Config(
                url = json.getString("url").trimEnd('/'),
                apiKey = json.getString("apiKey"),
                secret = json.getString("secret"),
                savedAt = System.currentTimeMillis(),
            ).takeIf { it.url.startsWith("http") && it.apiKey.isNotEmpty() && it.secret.isNotEmpty() }
        } catch (_: Exception) {
            null
        }

        fun save(context: Context, config: Config) {
            // Keep the first date: it marks from when inbox messages may be picked up.
            val savedAt = load(context)?.savedAt ?: config.savedAt
            prefs(context).edit()
                .putString("url", config.url)
                .putString("apiKey", config.apiKey)
                .putString("secret", config.secret)
                .putLong("savedAt", savedAt)
                .apply()
        }
    }
}
