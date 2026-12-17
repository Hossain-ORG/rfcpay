package com.rfcpay.smsbridge

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class MfsMessagesTest {
    private val received = "You have received Tk 500.00 from 01712345678. Fee Tk 0.00. TrxID 9BC7D8E6F5 at 17/12/2026 09:30"

    @Test
    fun forwardsTransactionsFromOfficialSenders() {
        assertTrue(MfsMessages.shouldForward("bKash", received))
        assertTrue(MfsMessages.shouldForward("NAGAD", "Money Received.\nAmount: Tk 500.00\nTxnID: 73A1B2C3"))
        assertTrue(MfsMessages.shouldForward("16216", "Tk500.00 received from A/C:017123456789 TxnId:1234567890"))
    }

    @Test
    fun keepsEverythingElseOnThePhone() {
        assertFalse("personal", MfsMessages.shouldForward("+8801712345678", "Kemon acho?"))
        assertFalse("spoofed", MfsMessages.shouldForward("+8801712345678", received))
        assertFalse("look-alike", MfsMessages.shouldForward("bkash", received))
        assertFalse("OTP", MfsMessages.shouldForward("bKash", "Your bKash verification code is 123456. Never share this code."))
        assertFalse("no sender", MfsMessages.shouldForward(null, received))
    }

    @Test
    fun keyIgnoresSurroundingSpaceOnly() {
        assertEquals(MfsMessages.key("bKash", received), MfsMessages.key("bKash ", "$received\n"))
        assertNotEquals(MfsMessages.key("bKash", received), MfsMessages.key("bKash", received.replace("500", "600")))
    }

    /** Expected value computed with Node's crypto, the library the server verifies with. */
    @Test
    fun signatureMatchesTheServer() {
        assertEquals("e4798201bee46cba68941a250c10c3af79291dad47854e9a1e668335d1eef383", MfsMessages.sign("secret", "1766000000", """{"rawMessage":"৳ test"}"""))
    }
}
