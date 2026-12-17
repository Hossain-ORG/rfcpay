package com.rfcpay.smsbridge

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.provider.Telephony
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequest
import androidx.work.PeriodicWorkRequest
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/** Safety net behind SmsReceiver: finds missed messages and retries until everything is sent. */
class SyncWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        scanInbox(applicationContext)
        SmsQueue.get(applicationContext).prune(System.currentTimeMillis() - TimeUnit.DAYS.toMillis(90))
        return when (Uploader.sendPending(applicationContext)) {
            Outcome.Ok, Outcome.NotConfigured -> Result.success()
            else -> Result.retry()
        }
    }

    companion object {
        private val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

        /** WorkManager keeps both jobs across reboots. */
        fun schedulePeriodic(context: Context) {
            val request = PeriodicWorkRequest.Builder(SyncWorker::class.java, 15, TimeUnit.MINUTES)
                .setConstraints(online)
                .build()
            WorkManager.getInstance(context)
                .enqueueUniquePeriodicWork("sync-periodic", ExistingPeriodicWorkPolicy.KEEP, request)
        }

        fun runSoon(context: Context, delaySeconds: Long = 0) {
            val request = OneTimeWorkRequest.Builder(SyncWorker::class.java)
                .setConstraints(online)
                .setInitialDelay(delaySeconds, TimeUnit.SECONDS)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork("sync-now", ExistingWorkPolicy.REPLACE, request)
        }

        /** MFS messages of the last 3 days, never from before the app was set up. Known ones are ignored. */
        private fun scanInbox(context: Context) {
            val config = Config.load(context) ?: return
            if (context.checkSelfPermission(Manifest.permission.READ_SMS) != PackageManager.PERMISSION_GRANTED) return
            val since = maxOf(config.savedAt, System.currentTimeMillis() - TimeUnit.DAYS.toMillis(3))
            val senders = MfsMessages.SENDERS.toList()
            context.contentResolver.query(
                Telephony.Sms.Inbox.CONTENT_URI,
                arrayOf(Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE),
                "${Telephony.Sms.DATE} >= ? AND ${Telephony.Sms.ADDRESS} IN (${senders.joinToString { "?" }})",
                (listOf(since.toString()) + senders).toTypedArray(),
                "${Telephony.Sms.DATE} ASC",
            )?.use { c ->
                while (c.moveToNext()) {
                    val sender = c.getString(0) ?: continue
                    val body = c.getString(1) ?: continue
                    if (MfsMessages.shouldForward(sender, body)) SmsQueue.get(context).add(sender, body, c.getLong(2))
                }
            }
        }
    }
}
