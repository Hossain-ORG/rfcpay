package com.rfcpay.smsbridge

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

data class QueuedSms(
    val id: Long,
    val sender: String,
    val body: String,
    val receivedAt: Long,
    val state: String,
    /** Server's answer ("matched", "parsed", …), or the error for FAILED. */
    val result: String?,
)

/** Every message is stored here before it is sent, so nothing is lost without internet. */
class SmsQueue private constructor(context: Context) : SQLiteOpenHelper(context, "queue.db", null, 1) {
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """CREATE TABLE sms (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                message_key TEXT NOT NULL UNIQUE,
                sender TEXT NOT NULL,
                body TEXT NOT NULL,
                received_at INTEGER NOT NULL,
                state TEXT NOT NULL DEFAULT '$PENDING',
                result TEXT
            )""",
        )
        db.execSQL("CREATE INDEX sms_state ON sms(state, received_at)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

    /** Returns false if this message is already known. */
    fun add(sender: String, body: String, receivedAt: Long): Boolean {
        val values = ContentValues().apply {
            put("message_key", MfsMessages.key(sender, body))
            put("sender", sender.trim())
            put("body", body)
            put("received_at", receivedAt)
        }
        return writableDatabase.insertWithOnConflict("sms", null, values, SQLiteDatabase.CONFLICT_IGNORE) != -1L
    }

    fun pending(): List<QueuedSms> = query("state = '$PENDING'", "received_at ASC", 200)

    fun recent(): List<QueuedSms> = query(null, "received_at DESC", 30)

    fun finish(id: Long, state: String, result: String?) {
        val values = ContentValues().apply {
            put("state", state)
            put("result", result)
        }
        writableDatabase.update("sms", values, "id = ?", arrayOf(id.toString()))
    }

    fun prune(olderThan: Long) {
        writableDatabase.delete("sms", "state != '$PENDING' AND received_at < ?", arrayOf(olderThan.toString()))
    }

    private fun query(where: String?, order: String, limit: Int): List<QueuedSms> =
        readableDatabase.query(
            "sms", arrayOf("id", "sender", "body", "received_at", "state", "result"),
            where, null, null, null, order, limit.toString(),
        ).use { c ->
            buildList {
                while (c.moveToNext()) {
                    add(QueuedSms(c.getLong(0), c.getString(1), c.getString(2), c.getLong(3), c.getString(4), c.getString(5)))
                }
            }
        }

    companion object {
        const val PENDING = "PENDING"
        const val SENT = "SENT"
        const val FAILED = "FAILED"

        @Volatile
        private var instance: SmsQueue? = null

        fun get(context: Context): SmsQueue =
            instance ?: synchronized(this) {
                instance ?: SmsQueue(context.applicationContext).also { instance = it }
            }
    }
}
