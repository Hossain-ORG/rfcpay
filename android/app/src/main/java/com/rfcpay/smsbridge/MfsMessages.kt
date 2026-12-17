package com.rfcpay.smsbridge

import java.security.MessageDigest
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/** What leaves the phone, and how it is signed. No Android classes, so it is unit tested. */
object MfsMessages {
    /** Same list, same exact case as SENDER_WHITELIST in the server's parser.ts. */
    val SENDERS = setOf("bKash", "BKASH", "NAGAD", "Nagad", "16216", "ROCKET", "Rocket")

    private val TRANSACTION_ID = Regex("""\b(trx|txn)\s*id\b""", RegexOption.IGNORE_CASE)

    /** MFS transaction messages only. OTPs and promotions have no TrxID and stay on the phone. */
    fun shouldForward(sender: String?, body: String): Boolean =
        sender?.trim() in SENDERS && TRANSACTION_ID.containsMatchIn(body)

    /** Identifies a message whether it came from the live broadcast or from the inbox. */
    fun key(sender: String, body: String): String =
        hex(MessageDigest.getInstance("SHA-256").digest("${sender.trim()}\n${body.trim()}".toByteArray()))

    /** hex(HMAC_SHA256(secret, "<timestamp>.<body>")), see verifyIngestSignature in security.ts. */
    fun sign(secret: String, timestamp: String, body: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(secret.toByteArray(), "HmacSHA256"))
        return hex(mac.doFinal("$timestamp.$body".toByteArray()))
    }

    private fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it) }
}
