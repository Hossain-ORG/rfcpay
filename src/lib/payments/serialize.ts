import type { MfsWallet, Payment, SmsLog, Website } from "@prisma/client";

export type PaymentWithWebsite = Payment & {
  website?: Pick<Website, "id" | "name" | "domain" | "logoUrl" | "supportNumber"> | null;
};

export function serializePayment(p: PaymentWithWebsite) {
  return {
    id: p.id,
    websiteId: p.websiteId,
    websiteName: p.website?.name ?? null,
    websiteDomain: p.website?.domain ?? null,
    websiteLogoUrl: p.website?.logoUrl ?? null,
    websiteSupportNumber: p.website?.supportNumber ?? null,
    orderId: p.orderId,
    amount: p.amount.toFixed(2),
    method: p.method,
    senderNumber: p.senderNumber,
    receiverNumber: p.receiverNumber,
    customerName: p.customerName,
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
    supportNumber: w.supportNumber,
    apiKey: w.apiKey,
    webhookUrl: w.webhookUrl,
    isActive: w.isActive,
    paymentsCount: w._count?.payments ?? 0,
    walletsCount: w._count?.wallets ?? 0,
    createdAt: w.createdAt.toISOString(),
  };
}

export function serializeWallet(
  w: MfsWallet & { website?: Pick<Website, "id" | "name"> | null },
) {
  return {
    id: w.id,
    websiteId: w.websiteId,
    websiteName: w.website?.name ?? null,
    method: w.method,
    number: w.number,
    label: w.label,
    isActive: w.isActive,
    createdAt: w.createdAt.toISOString(),
  };
}

export type PaymentDTO = ReturnType<typeof serializePayment>;
export type SmsLogDTO = ReturnType<typeof serializeSmsLog>;
export type WebsiteDTO = ReturnType<typeof serializeWebsite>;
export type WalletDTO = ReturnType<typeof serializeWallet>;
