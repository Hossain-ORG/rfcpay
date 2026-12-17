import type { Payment } from "@prisma/client";
import { getEnv } from "@/lib/env";
import { hmacHex } from "./security";

/**
 * Best-effort merchant webhook fired when a payment becomes PAID.
 * Header `x-signature` = hex(HMAC_SHA256(WEBHOOK_SECRET, `${x-timestamp}.${body}`)).
 * Never throws; failures are logged only (your site can always poll the status API).
 */
export function firePaidWebhook(payment: Payment): void {
  if (!payment.webhookUrl) return;
  const env = getEnv();
  const secret = env.WEBHOOK_SECRET || env.SMS_HMAC_SECRET;
  const body = JSON.stringify({
    event: "payment.paid",
    paymentId: payment.id,
    orderId: payment.orderId,
    amount: payment.amount.toFixed(2),
    method: payment.method,
    senderNumber: payment.senderNumber,
    trxId: payment.trxId,
    paidAt: payment.paidAt?.toISOString() ?? null,
  });
  const ts = Math.floor(Date.now() / 1000).toString();

  void fetch(payment.webhookUrl, {
    method: "POST",
    headers: { "content-type": "application/json", "x-timestamp": ts, "x-signature": hmacHex(secret, `${ts}.${body}`) },
    body,
    signal: AbortSignal.timeout(5000),
  })
    .then((r) => {
      if (!r.ok) console.warn(`[webhook] ${payment.webhookUrl} responded ${r.status} for payment ${payment.id}`);
    })
    .catch((e) => console.warn(`[webhook] delivery failed for payment ${payment.id}:`, e?.message ?? e));
}
