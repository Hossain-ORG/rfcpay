import { Prisma, type Payment } from "@prisma/client";
import { prisma } from "@/lib/db";
import { emitPaymentUpdate } from "@/lib/realtime/bus";
import { METHOD_LABEL, normalizeTrxId } from "./parser";
import { getPaymentSettings } from "./settings";
import { pumpWebhooks, queuePaidWebhook } from "./webhook";

/**
 * Matching engine. Every claim of an SmsLog by a Payment happens inside a single
 * DB transaction using *conditional* updates:
 *
 *   UPDATE payment SET status='PAID'  WHERE id=? AND <still claimable>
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

/**
 * Marks the payment PAID, uses up the SMS (if any) and queues the merchant webhook. Returns the paid payment, or null if the payment was no longer claimable.
 */
async function claim(
  tx: Tx,
  paymentId: string,
  smsLogId: string | null,
  trxId: string,
  now: Date,
  claimable: Prisma.PaymentWhereInput,
  extra: Pick<Prisma.PaymentUpdateManyMutationInput, "manual" | "adminNote"> = {},
): Promise<Payment | null> {
  const paid = await tx.payment.updateMany({
    where: { id: paymentId, AND: claimable },
    data: { status: "PAID", trxId, paidAt: now, ...extra },
  });
  if (paid.count !== 1) return null;

  if (smsLogId) {
    const used = await tx.smsLog.updateMany({
      where: { id: smsLogId, isUsed: false },
      data: { isUsed: true, matchedPaymentId: paymentId, status: "MATCHED" },
    });
    if (used.count !== 1) throw new ClaimConflict("SMS already claimed by a concurrent request");
  }

  const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
  await queuePaidWebhook(tx, payment);
  return payment;
}

/** Tells the merchant site (webhook), the open checkout page and the admin panel that a payment is PAID. */
function announcePaid(payment: Payment, title: { en: string; bn: string }) {
  pumpWebhooks();
  const body = `৳${payment.amount.toFixed(2)} (${payment.method?.toUpperCase() ?? "-"}) · TrxID ${payment.trxId ?? ""}`;
  emitPaymentUpdate(
    payment.id,
    {
      status: "paid",
      trxId: payment.trxId,
      paidAt: payment.paidAt?.toISOString() ?? null,
      expiresAt: payment.expiresAt.toISOString(),
      serverTime: new Date().toISOString(),
    },
    { titleEn: title.en, titleBn: title.bn, bodyEn: body, bodyBn: body, href: "/admin/payments" },
  );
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

/** A TrxID older than this (relative to the order) is not accepted by quick verify. */
const TRX_MAX_AGE_MS = 24 * 60 * 60_000;

/**
 * Auto-match an ingested SMS by method + amount + senderNumber.
 *
 * What counts is when the phone RECEIVED the SMS, not when it reached us: if the phone was offline,
 * money sent in time still pays a session that has expired meanwhile. Open sessions are
 * preferred over expired ones, then the oldest wins.
 */
export async function autoMatchSms(smsLogId: string): Promise<Payment | null> {
  const settings = await getPaymentSettings();
  try {
    const payment = await prisma.$transaction(async (tx) => {
      const sms = await tx.smsLog.findUnique({ where: { id: smsLogId } });
      if (!sms || sms.isUsed || sms.status !== "PARSED" || !sms.method || !sms.amount || !sms.fromNumber || !sms.trxId) {
        return null;
      }

      // The admin already approved a payment with this TrxID before the SMS got here: use the SMS up.
      const approved = await tx.payment.findUnique({ where: { trxId: sms.trxId }, select: { id: true } });
      if (approved) {
        await tx.smsLog.updateMany({
          where: { id: sms.id, isUsed: false },
          data: { isUsed: true, matchedPaymentId: approved.id, status: "MATCHED" },
        });
        return null;
      }

      const now = new Date();
      const receivedAt = sms.receivedAt < now ? sms.receivedAt : now;
      const windowMinutes = Math.max(settings.matchWindowMinutes, settings.paymentTtlMinutes);

      const candidates = await tx.payment.findMany({
        where: {
          method: sms.method,
          amount: sms.amount,
          senderNumber: sms.fromNumber,
          // The SMS must not pre-date the payment session (5 min slack for phone clock skew).
          createdAt: { lte: new Date(receivedAt.getTime() + 5 * 60_000) },
          OR: [
            { status: "PENDING", expiresAt: { gt: now } },
            {
              status: { in: ["PENDING", "EXPIRED"] },
              expiresAt: { gte: receivedAt },
              createdAt: { gte: new Date(receivedAt.getTime() - windowMinutes * 60_000) },
            },
          ],
        },
        orderBy: [{ status: "asc" }, { createdAt: "asc" }], // enum order: PENDING before EXPIRED
        take: 5,
      });

      for (const c of candidates) {
        const result = await claim(tx, c.id, sms.id, sms.trxId, now, { status: { in: ["PENDING", "EXPIRED"] } });
        if (result) return result;
      }
      return null;
    }, TX_OPTIONS);

    if (payment) announcePaid(payment, { en: "Payment Auto-Verified", bn: "পেমেন্ট অটো-ভেরিফাই হয়েছে" });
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
      if (!p.method || !p.senderNumber) {
        throw new PaymentError(
          "METHOD_NOT_CHOSEN",
          "Choose a payment method and enter your number on the checkout page first.",
          409,
        );
      }
      const method = p.method;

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
      if (sms.method !== method) {
        throw new PaymentError(
          "METHOD_MISMATCH",
          `This TrxID is from ${METHOD_LABEL[sms.method]}, but this payment expects ${METHOD_LABEL[method]}.`,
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

      // Money you received long before this order can't pay for it.
      if (sms.receivedAt.getTime() < p.createdAt.getTime() - TRX_MAX_AGE_MS) {
        throw new PaymentError("TRX_TOO_OLD", "This TrxID is too old for this order. Please contact support.", 422);
      }

      const result = await claim(tx, p.id, sms.id, sms.trxId!, now, { status: "PENDING", expiresAt: { gt: now } });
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

  if (justPaid) announcePaid(payment, { en: "Payment Verified (TrxID)", bn: "পেমেন্ট ভেরিফাই হয়েছে" });
  return payment;
}

/**
 * Admin override for what automation can't match: wrong sender number, wrong amount, expired session
 * or an SMS that never arrived. A TrxID is still required, so one transfer can't pay two orders.
 */
export async function approveManually(paymentId: string, rawTrxId: string, note?: string): Promise<Payment> {
  const trxId = normalizeTrxId(rawTrxId);
  const used = () => new PaymentError("TRX_ALREADY_USED", "This TrxID has already been used for another order.", 409);
  let payment: Payment;
  try {
    payment = await prisma.$transaction(async (tx) => {
      const p = await tx.payment.findUnique({ where: { id: paymentId } });
      if (!p) throw new PaymentError("PAYMENT_NOT_FOUND", "Payment not found.", 404);
      const sms = await tx.smsLog.findUnique({ where: { trxId } });
      if (p.status !== "PAID" && sms?.isUsed) throw used();

      const result = await claim(
        tx,
        p.id,
        sms?.id ?? null,
        trxId,
        new Date(),
        { status: { in: ["PENDING", "EXPIRED"] } },
        { manual: true, adminNote: note || null },
      );
      if (!result) throw new PaymentError("ALREADY_PAID", "This payment is already completed.", 409);
      return result;
    }, TX_OPTIONS);
  } catch (e) {
    if (e instanceof ClaimConflict || isUniqueViolation(e)) throw used();
    throw e;
  }
  announcePaid(payment, { en: "Payment Approved Manually", bn: "পেমেন্ট হাতে অনুমোদন করা হয়েছে" });
  return payment;
}
