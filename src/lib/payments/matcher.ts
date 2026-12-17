import { Prisma, type Payment } from "@prisma/client";
import { prisma } from "@/lib/db";
import { emitPaymentUpdate } from "@/lib/realtime/bus";
import { METHOD_LABEL, normalizeTrxId } from "./parser";
import { getPaymentSettings } from "./settings";
import { firePaidWebhook } from "./webhook";

/**
 * Matching engine. Every claim of an SmsLog by a Payment happens inside a single
 * DB transaction using *conditional* updates:
 *
 *   UPDATE payment SET status='PAID'  WHERE id=? AND status='PENDING' AND expiresAt > now
 *   UPDATE sms_log SET isUsed=true    WHERE id=? AND isUsed=false
 *
 * Postgres row locks make concurrent transactions wait and then re-evaluate the
 * WHERE clause, so only one transaction can ever see count === 1 for each row.
 * If the SMS claim fails after the payment claim succeeded we throw, rolling back
 * the payment update too. Payment.trxId and SmsLog.trxId are also UNIQUE as a
 * final safety net.
 */

export class PaymentError extends Error {
  constructor(
    public code: string,
    message: string,
    public httpStatus: number,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

class ClaimConflict extends Error {}

type Tx = Prisma.TransactionClient;

const TX_OPTIONS = { maxWait: 5000, timeout: 10000 } as const;

/** Attempts to claim (payment, sms). Returns the paid payment, or null if the payment was no longer claimable. */
async function claim(tx: Tx, paymentId: string, smsLogId: string, trxId: string, now: Date): Promise<Payment | null> {
  const paid = await tx.payment.updateMany({
    where: { id: paymentId, status: "PENDING", expiresAt: { gt: now } },
    data: { status: "PAID", trxId, paidAt: now },
  });
  if (paid.count !== 1) return null;

  const used = await tx.smsLog.updateMany({
    where: { id: smsLogId, isUsed: false },
    data: { isUsed: true, matchedPaymentId: paymentId, status: "MATCHED" },
  });
  if (used.count !== 1) throw new ClaimConflict("SMS already claimed by a concurrent request");

  return tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
}

function isUniqueViolation(e: unknown) {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

/** Marks a single pending payment as EXPIRED if its deadline passed. */
export async function expireIfDue(paymentId: string): Promise<void> {
  await prisma.payment.updateMany({
    where: { id: paymentId, status: "PENDING", expiresAt: { lte: new Date() } },
    data: { status: "EXPIRED" },
  });
}

/** Bulk expiry, used by listing endpoints. */
export async function expireAllDue(): Promise<number> {
  const r = await prisma.payment.updateMany({
    where: { status: "PENDING", expiresAt: { lte: new Date() } },
    data: { status: "EXPIRED" },
  });
  return r.count;
}

/**
 * Auto-match a freshly ingested SMS against active pending payments by
 * method + amount + senderNumber (oldest matching payment wins).
 */
export async function autoMatchSms(smsLogId: string): Promise<Payment | null> {
  const settings = await getPaymentSettings();
  try {
    const payment = await prisma.$transaction(async (tx) => {
      const sms = await tx.smsLog.findUnique({ where: { id: smsLogId } });
      if (!sms || sms.isUsed || sms.status !== "PARSED" || !sms.method || !sms.amount || !sms.fromNumber || !sms.trxId) {
        return null;
      }

      const now = new Date();
      const windowStart = new Date(now.getTime() - settings.matchWindowMinutes * 60_000);
      // The SMS must not pre-date the payment session (5 min slack for phone clock skew).
      const latestCreatedAt = new Date(sms.receivedAt.getTime() + 5 * 60_000);

      const candidates = await tx.payment.findMany({
        where: {
          status: "PENDING",
          method: sms.method,
          amount: sms.amount,
          senderNumber: sms.fromNumber,
          expiresAt: { gt: now },
          createdAt: { gte: windowStart, lte: latestCreatedAt },
        },
        orderBy: { createdAt: "asc" },
        take: 5,
      });

      for (const c of candidates) {
        const result = await claim(tx, c.id, sms.id, sms.trxId, now);
        if (result) return result;
      }
      return null;
    }, TX_OPTIONS);

    if (payment) {
      firePaidWebhook(payment);
      emitPaymentUpdate(
        payment.id,
        {
          status: "paid",
          trxId: payment.trxId ?? null,
          paidAt: payment.paidAt ? payment.paidAt.toISOString() : null,
          serverTime: new Date().toISOString(),
        },
        {
          titleEn: "Payment Auto-Verified",
          titleBn: "পেমেন্ট অটো-ভেরিফাই হয়েছে",
          bodyEn: `৳${payment.amount.toFixed(2)} (${payment.method.toUpperCase()}) · TrxID ${payment.trxId ?? ""}`,
          bodyBn: `৳${payment.amount.toFixed(2)} (${payment.method.toUpperCase()}) · TrxID ${payment.trxId ?? ""}`,
          href: "/admin/payments",
        },
      );
    }
    return payment;
  } catch (e) {
    // Lost a race (SMS claimed via quick-verify at the same moment, or trxId unique clash): not an error.
    if (e instanceof ClaimConflict || isUniqueViolation(e)) return null;
    throw e;
  }
}

/** Customer-initiated "Quick Verify with TrxID". Throws PaymentError with a user-friendly message. */
export async function verifyByTrxId(paymentId: string, rawTrxId: string, confirmSenderNumber?: string): Promise<Payment> {
  const trxId = normalizeTrxId(rawTrxId);
  await expireIfDue(paymentId);

  let payment: Payment;
  let justPaid = false;
  try {
    payment = await prisma.$transaction(async (tx) => {
      const p = await tx.payment.findUnique({ where: { id: paymentId } });
      if (!p) throw new PaymentError("PAYMENT_NOT_FOUND", "Payment session not found.", 404);

      if (p.status === "PAID") {
        if (p.trxId === trxId) return p; // idempotent re-submit
        throw new PaymentError("ALREADY_PAID", "This payment is already completed.", 409);
      }
      const now = new Date();
      if (p.status === "EXPIRED" || p.expiresAt <= now) {
        throw new PaymentError("PAYMENT_EXPIRED", "This payment session has expired. Please start a new payment.", 410);
      }

      if (confirmSenderNumber && confirmSenderNumber !== p.senderNumber) {
        throw new PaymentError(
          "SENDER_MISMATCH",
          `The sender number you entered does not match the number on this order (${p.senderNumber}).`,
          422,
        );
      }

      const sms = await tx.smsLog.findUnique({ where: { trxId } });
      if (!sms) {
        throw new PaymentError(
          "TRX_NOT_FOUND",
          "We haven't received the confirmation SMS for this TrxID yet. Please wait a few seconds and try again, and double-check the TrxID.",
          404,
          { retryable: true },
        );
      }
      if (sms.isUsed) {
        if (sms.matchedPaymentId === p.id) return p;
        throw new PaymentError("TRX_ALREADY_USED", "This TrxID has already been used for another order.", 409);
      }
      if (sms.status !== "PARSED" || !sms.amount || !sms.method) {
        throw new PaymentError("TRX_INVALID", "This TrxID cannot be used for verification.", 422);
      }
      if (sms.method !== p.method) {
        throw new PaymentError(
          "METHOD_MISMATCH",
          `This TrxID is from ${METHOD_LABEL[sms.method]}, but this payment expects ${METHOD_LABEL[p.method]}.`,
          422,
        );
      }
      if (!sms.amount.equals(p.amount)) {
        throw new PaymentError(
          "AMOUNT_MISMATCH",
          `Amount mismatch: we received ৳${sms.amount.toFixed(2)} for this TrxID, but this order requires exactly ৳${p.amount.toFixed(2)}.`,
          422,
          { received: sms.amount.toFixed(2), expected: p.amount.toFixed(2) },
        );
      }
      if (sms.fromNumber && sms.fromNumber !== p.senderNumber) {
        throw new PaymentError(
          "SENDER_MISMATCH",
          "This TrxID was sent from a different number than the one on this order.",
          422,
        );
      }

      const result = await claim(tx, p.id, sms.id, sms.trxId!, now);
      if (!result) throw new ClaimConflict("payment no longer pending");
      justPaid = true;
      return result;
    }, TX_OPTIONS);
  } catch (e) {
    if (e instanceof ClaimConflict || isUniqueViolation(e)) {
      // Someone else (auto-match or a parallel request) won. Report the final state.
      const fresh = await prisma.payment.findUnique({ where: { id: paymentId } });
      if (fresh?.status === "PAID" && fresh.trxId === trxId) return fresh;
      throw new PaymentError("CONFLICT", "This payment or TrxID was just claimed by another request. Please refresh.", 409);
    }
    throw e;
  }

  if (justPaid) {
    firePaidWebhook(payment);
    emitPaymentUpdate(
      payment.id,
      {
        status: "paid",
        trxId: payment.trxId ?? null,
        paidAt: payment.paidAt ? payment.paidAt.toISOString() : null,
        serverTime: new Date().toISOString(),
      },
      {
        titleEn: "Payment Verified (TrxID)",
        titleBn: "পেমেন্ট ভেরিফাই হয়েছে",
        bodyEn: `৳${payment.amount.toFixed(2)} (${payment.method.toUpperCase()}) · TrxID ${payment.trxId ?? ""}`,
        bodyBn: `৳${payment.amount.toFixed(2)} (${payment.method.toUpperCase()}) · TrxID ${payment.trxId ?? ""}`,
        href: "/admin/payments",
      },
    );
  }
  return payment;
}
