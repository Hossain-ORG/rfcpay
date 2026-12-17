import { randomBytes } from "node:crypto";
import type { Payment, Prisma, WebhookDelivery } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { emitAdminUpdate } from "@/lib/realtime/bus";
import { hmacHex } from "./security";

/**
 * Merchant webhook, sent when a payment becomes PAID.
 * Header `x-signature` = hex(HMAC_SHA256(secret, `${x-timestamp}.${body}`)), where secret is the website's own
 * `webhookSecret`, or WEBHOOK_SECRET for websites that have none.
 *
 * Deliveries are rows in WebhookDelivery, so retries survive a restart (`src/instrumentation.ts`
 * resumes them). The receiver may see the same paymentId twice.
 */

/** Wait after the 1st, 2nd, … failed attempt. */
const RETRY_DELAYS_MS = [10_000, 30_000, 2 * 60_000, 10 * 60_000, 60 * 60_000, 6 * 60 * 60_000];
export const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;
const BATCH = 20;

export const newWebhookSecret = () => `whsec_${randomBytes(24).toString("hex")}`;

/** Looked up for every attempt, so a retry is signed with the secret that is valid now. */
async function secretFor(paymentId: string): Promise<string> {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    select: { website: { select: { webhookSecret: true } } },
  });
  const env = getEnv();
  return payment?.website?.webhookSecret || env.WEBHOOK_SECRET || env.SMS_HMAC_SECRET;
}

export async function queuePaidWebhook(
  db: Prisma.TransactionClient,
  payment: Payment,
): Promise<WebhookDelivery | null> {
  if (!payment.webhookUrl) return null;
  const payload = JSON.stringify({
    event: "payment.paid",
    paymentId: payment.id,
    orderId: payment.orderId,
    amount: payment.amount.toFixed(2),
    method: payment.method,
    senderNumber: payment.senderNumber,
    trxId: payment.trxId,
    paidAt: payment.paidAt?.toISOString() ?? null,
    manual: payment.manual,
  });
  return db.webhookDelivery.create({ data: { paymentId: payment.id, url: payment.webhookUrl, payload } });
}

/**
 * Takes the next attempt of a delivery, or returns false if someone else has it. The next attempt is
 * scheduled up front, so a crash while sending simply means it is tried again later.
 */
async function takeAttempt(d: WebhookDelivery): Promise<boolean> {
  const now = Date.now();
  const taken = await prisma.webhookDelivery.updateMany({
    where: { id: d.id, status: "PENDING", attempts: d.attempts },
    data:
      d.attempts >= MAX_ATTEMPTS
        ? { status: "FAILED" }
        : {
            attempts: d.attempts + 1,
            lastAttemptAt: new Date(now),
            nextAttemptAt: new Date(now + (RETRY_DELAYS_MS[d.attempts] ?? 60_000)),
          },
  });
  return taken.count === 1 && d.attempts < MAX_ATTEMPTS;
}

async function post(d: WebhookDelivery): Promise<string | null> {
  try {
    const secret = await secretFor(d.paymentId);
    const ts = Math.floor(Date.now() / 1000).toString();
    const signature = hmacHex(secret, `${ts}.${d.payload}`);
    const r = await fetch(d.url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-timestamp": ts, "x-signature": signature },
      body: d.payload,
      signal: AbortSignal.timeout(5000),
    });
    return r.ok ? null : `HTTP ${r.status}`;
  } catch (e) {
    const err = e as Error & { cause?: { code?: string } };
    return (err.cause?.code ?? err.message ?? String(e)).slice(0, 300);
  }
}

/** Sends an attempt taken with `takeAttempt` and records the outcome. */
async function send(d: WebhookDelivery): Promise<void> {
  const error = await post(d);
  const failedForGood = error !== null && d.attempts + 1 >= MAX_ATTEMPTS;
  await prisma.webhookDelivery.update({
    where: { id: d.id },
    data:
      error === null
        ? { status: "DELIVERED", deliveredAt: new Date(), lastError: null }
        : { lastError: error, ...(failedForGood ? { status: "FAILED" } : {}) },
  });
  if (error) console.warn(`[webhook] payment ${d.paymentId} attempt ${d.attempts + 1} failed (${error})`);
  if (failedForGood) {
    emitAdminUpdate("payment", d.paymentId, {
      titleEn: "Webhook Delivery Failed",
      titleBn: "ওয়েবহুক পাঠানো যায়নি",
      bodyEn: `Your website did not accept the payment notice (${error}).`,
      bodyBn: `আপনার ওয়েবসাইট পেমেন্টের খবর গ্রহণ করেনি (${error})।`,
      href: "/admin/payments",
    });
  }
}

// On globalThis because Next.js bundles instrumentation and route handlers separately.
const globalForPump = globalThis as unknown as {
  __mfsWebhookPump?: { running: boolean; again: boolean; timer?: ReturnType<typeof setTimeout> };
};
const pump = (globalForPump.__mfsWebhookPump ??= { running: false, again: false });

function wakeIn(ms: number) {
  clearTimeout(pump.timer);
  pump.timer = setTimeout(pumpWebhooks, Math.max(ms, 0));
}

/** Sends everything that is due, then sleeps until the next retry. Cheap to call at any time. */
export function pumpWebhooks(): void {
  if (pump.running) {
    pump.again = true;
    return;
  }
  pump.running = true;
  void (async () => {
    try {
      do {
        pump.again = false;
        const due = await prisma.webhookDelivery.findMany({
          where: { status: "PENDING", nextAttemptAt: { lte: new Date() } },
          orderBy: { nextAttemptAt: "asc" },
          take: BATCH,
        });
        for (const d of due) {
          // Not awaited: one slow website must not hold up the others.
          if (await takeAttempt(d)) void send(d).catch((e) => console.error("[webhook] could not save result", e));
        }
        if (due.length === BATCH) {
          pump.again = true;
          continue;
        }
        const next = await prisma.webhookDelivery.findFirst({
          where: { status: "PENDING" },
          orderBy: { nextAttemptAt: "asc" },
          select: { nextAttemptAt: true },
        });
        clearTimeout(pump.timer);
        if (next) wakeIn(next.nextAttemptAt.getTime() - Date.now() + 50);
      } while (pump.again);
    } catch (e) {
      console.error("[webhook] queue unavailable, retrying in 30s", e);
      wakeIn(30_000);
    } finally {
      pump.running = false;
    }
  })();
}

/** "Send again" in the admin panel: tries right now and returns the updated delivery. */
export async function resendPaidWebhook(payment: Payment): Promise<WebhookDelivery | null> {
  const open = await prisma.webhookDelivery.findFirst({ where: { paymentId: payment.id, status: "PENDING" } });
  const delivery = open
    ? await prisma.webhookDelivery.update({ where: { id: open.id }, data: { attempts: 0 } })
    : await queuePaidWebhook(prisma, payment);
  if (!delivery) return null;
  if (await takeAttempt(delivery)) await send(delivery);
  pumpWebhooks(); // schedules the next retry if this one failed
  return prisma.webhookDelivery.findUnique({ where: { id: delivery.id } });
}
