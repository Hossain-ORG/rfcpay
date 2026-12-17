package com.rfcpay.smsbridge

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import android.util.Log
import kotlin.concurrent.thread

/** Android starts the app for every SMS, also when it isn't running, so no permanent service is needed. */
class SmsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
        val parts = Telephony.Sms.Intents.getMessagesFromIntent(intent)?.filterNotNull().orEmpty()
        val sender = parts.firstOrNull()?.displayOriginatingAddress ?: return
        val body = parts.joinToString("") { it.displayMessageBody.orEmpty() } // long SMS come in parts
        if (!MfsMessages.shouldForward(sender, body)) return

        val receivedAt = System.currentTimeMillis()
        val app = context.applicationContext
        val result = goAsync()
        thread {
            try {
                if (SmsQueue.get(app).add(sender, body, receivedAt)) {
                    SyncWorker.runSoon(app, delaySeconds = 15) // takes over if sending right now fails
                    Uploader.sendPending(app)
                }
            } catch (e: Exception) {
                Log.e("SmsReceiver", "could not process SMS", e)
            } finally {
                result.finish()
            }
        }
    }
}

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        SyncWorker.schedulePeriodic(context)
        SyncWorker.runSoon(context)
    }
}
