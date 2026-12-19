import type { MfsWallet, Payment, SmsLog, WebhookDelivery, Website } from "@prisma/client";
import { readSupportContacts } from "./validation";

export type PaymentWithWebsite = Payment & {
  website?: Pick<Website, "id" | "name" | "domain" | "logoUrl"> | null;
};

export function serializePayment(p: PaymentWithWebsite) {
  return {
    id: p.id,
    websiteId: p.websiteId,
    websiteName: p.website?.name ?? null,
    websiteDomain: p.website?.domain ?? null,
    websiteLogoUrl: p.website?.logoUrl ?? null,
    orderId: p.orderId,
    amount: p.amount.toFixed(2),
    method: p.method,
    senderNumber: p.senderNumber,
    receiverNumber: p.receiverNumber,
    customerName: p.customerName,
    returnUrl: p.returnUrl,
    manual: p.manual,
    trxId: p.trxId,
    status: p.status.toLowerCase() as "pending" | "paid" | "expired",
    expiresAt: p.expiresAt.toISOString(),
    paidAt: p.paidAt?.toISOString() ?? null,
    createdAt: p.createdAt.toISOString(),
  };
}

export function serializeSmsLog(s: SmsLog) {
  return {
    id: s.id,
    rawMessage: s.rawMessage,
    senderId: s.senderId,
    deviceId: s.deviceId,
    method: s.method,
    amount: s.amount?.toFixed(2) ?? null,
    trxId: s.trxId,
    fromNumber: s.fromNumber,
    receivedAt: s.receivedAt.toISOString(),
    isUsed: s.isUsed,
    matchedPaymentId: s.matchedPaymentId,
    status: s.status,
    reason: s.reason,
    createdAt: s.createdAt.toISOString(),
  };
}

export function serializeWebsite(
  w: Website & { _count?: { payments?: number; wallets?: number } },
) {
  return {
    id: w.id,
    name: w.name,
    domain: w.domain,
    logoUrl: w.logoUrl,
    supportContacts: readSupportContacts(w.supportContacts),
    apiKey: w.apiKey,
    webhookUrl: w.webhookUrl,
    /** Admin only. Null = signed with the shared WEBHOOK_SECRET. */
    webhookSecret: w.webhookSecret,
    isActive: w.isActive,
    paymentsCount: w._count?.payments ?? 0,
    walletsCount: w._count?.wallets ?? 0,
    createdAt: w.createdAt.toISOString(),
  };
}

export interface WalletQrDTO {
  id: string;
  /** "500.00", or null = shown for any amount without its own QR. */
  amount: string | null;
  url: string;
}

export function serializeWallet(
  w: MfsWallet & { website?: Pick<Website, "id" | "name"> | null },
  qrs: WalletQrDTO[] = [],
) {
  return {
    id: w.id,
    websiteId: w.websiteId,
    websiteName: w.website?.name ?? null,
    method: w.method,
    number: w.number,
    label: w.label,
    /** Amount-specific QRs by amount, then the one for any amount (amount null) last. */
    qrs,
    isActive: w.isActive,
    createdAt: w.createdAt.toISOString(),
  };
}

export function serializeDelivery(d: WebhookDelivery) {
  return {
    id: d.id,
    url: d.url,
    status: d.status,
    attempts: d.attempts,
    nextAttemptAt: d.status === "PENDING" ? d.nextAttemptAt.toISOString() : null,
    lastAttemptAt: d.lastAttemptAt?.toISOString() ?? null,
    lastError: d.lastError,
    deliveredAt: d.deliveredAt?.toISOString() ?? null,
    createdAt: d.createdAt.toISOString(),
  };
}

export type DeliveryDTO = ReturnType<typeof serializeDelivery>;
export type PaymentDTO = ReturnType<typeof serializePayment>;
export type SmsLogDTO = ReturnType<typeof serializeSmsLog>;
export type WebsiteDTO = ReturnType<typeof serializeWebsite>;
export type WalletDTO = ReturnType<typeof serializeWallet>;
