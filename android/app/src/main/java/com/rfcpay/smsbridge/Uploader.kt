package com.rfcpay.smsbridge

import android.content.Context
import android.os.Build
import android.util.Log
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant

sealed interface Outcome {
    data object Ok : Outcome
    data object NotConfigured : Outcome
    data object NoNetwork : Outcome
    data class Refused(val message: String) : Outcome
    data class ServerError(val code: Int) : Outcome
}

object Uploader {
    private const val TIMEOUT_MS = 4_000

    private class Response(val code: Int, val json: JSONObject)

    /**
     * Sends all waiting messages, oldest first, and stops at the first problem that affects all of them.
     * Synchronized: the SMS receiver and the background worker may run at the same time.
     */
    @Synchronized
    fun sendPending(context: Context): Outcome {
        val config = Config.load(context) ?: return Outcome.NotConfigured
        val queue = SmsQueue.get(context)
        for (sms in queue.pending()) {
            val body = JSONObject()
                .put("rawMessage", sms.body.take(2000))
                .put("senderId", sms.sender)
                .put("receivedAt", Instant.ofEpochMilli(sms.receivedAt).toString())
                .put("deviceId", "${Build.MANUFACTURER} ${Build.MODEL}".take(128))
            val response = post(config, body) ?: return Outcome.NoNetwork
            when (response.code) {
                200 -> queue.finish(sms.id, SmsQueue.SENT, response.json.optString("status"))
                // This one message is unacceptable; don't let it block the others.
                400, 413 -> queue.finish(sms.id, SmsQueue.FAILED, response.json.optString("error"))
                else -> return problem(response)
            }
        }
        return Outcome.Ok
    }

    fun testConnection(config: Config): Outcome {
        val response = post(config, JSONObject().put("ping", true)) ?: return Outcome.NoNetwork
        return if (response.code == 200 && response.json.optString("status") == "pong") Outcome.Ok else problem(response)
    }

    private fun problem(r: Response): Outcome =
        if (r.code == 401) Outcome.Refused(r.json.optString("error")) else Outcome.ServerError(r.code)

    /** Null when the server can't be reached. */
    private fun post(config: Config, json: JSONObject): Response? {
        val body = json.toString()
        // Signed at send time: the server refuses timestamps older than a few minutes.
        val timestamp = (System.currentTimeMillis() / 1000).toString()
        var connection: HttpURLConnection? = null
        return try {
            connection = URL("${config.url}/api/sms/ingest").openConnection() as HttpURLConnection
            connection.run {
                requestMethod = "POST"
                connectTimeout = TIMEOUT_MS
                readTimeout = TIMEOUT_MS
                instanceFollowRedirects = false
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("x-api-key", config.apiKey)
                setRequestProperty("x-timestamp", timestamp)
                setRequestProperty("x-signature", MfsMessages.sign(config.secret, timestamp, body))
                outputStream.use { it.write(body.toByteArray()) }
                val text = (if (responseCode < 400) inputStream else errorStream)?.bufferedReader()?.use { it.readText() }
                Response(responseCode, runCatching { JSONObject(text.orEmpty()) }.getOrDefault(JSONObject()))
            }
        } catch (e: IOException) {
            Log.w("Uploader", "server not reachable", e)
            null
        } finally {
            connection?.disconnect()
        }
    }
}
