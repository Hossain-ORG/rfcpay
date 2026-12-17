import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { prisma } from "@/lib/db";

export type AdminEventType = "payment" | "sms" | "wallet" | "website" | "settings";

export interface AdminNotificationMeta {
  titleEn?: string;
  titleBn?: string;
  bodyEn?: string;
  bodyBn?: string;
  href?: string;
}

export interface AdminUpdatePayload {
  id: string;
  type: AdminEventType;
  paymentId?: string;
  titleEn: string;
  titleBn: string;
  bodyEn: string;
  bodyBn: string;
  href: string;
  at: number;
}

export interface PaymentStatusEvent {
  status: "pending" | "paid" | "expired";
  trxId: string | null;
  paidAt: string | null;
  expiresAt: string;
  serverTime: string;
}

const RETENTION_DAYS = 90;
const RETENTION_MS = RETENTION_DAYS * 24 * 60 * 60 * 1000;

const DEFAULT_NOTIF_TEXT: Record<
  AdminEventType,
  { titleEn: string; titleBn: string; bodyEn: string; bodyBn: string; href: string }
> = {
  payment: {
    titleEn: "Payment Updated",
    titleBn: "পেমেন্ট আপডেট হয়েছে",
    bodyEn: "A payment session status changed.",
    bodyBn: "একটি পেমেন্ট সেশনের অবস্থা পরিবর্তিত হয়েছে।",
    href: "/admin/payments",
  },
  sms: {
    titleEn: "New SMS Event",
    titleBn: "নতুন এসএমএস এসেছে",
    bodyEn: "An incoming SMS was logged.",
    bodyBn: "একটি নতুন এসএমএস লগ হয়েছে।",
    href: "/admin/sms-logs",
  },
  wallet: {
    titleEn: "Wallet Updated",
    titleBn: "ওয়ালেট আপডেট হয়েছে",
    bodyEn: "Receiver wallet configuration changed.",
    bodyBn: "রিসিভার নম্বর কনফিগারেশন আপডেট হয়েছে।",
    href: "/admin/wallets",
  },
  website: {
    titleEn: "API Key / Brand Updated",
    titleBn: "এপিআই কী / ব্র্যান্ড আপডেট",
    bodyEn: "Merchant API key or brand changed.",
    bodyBn: "মার্চেন্ট এপিআই কী বা ব্র্যান্ড আপডেট হয়েছে।",
    href: "/admin/api-keys",
  },
  settings: {
    titleEn: "Settings Updated",
    titleBn: "সেটিংস আপডেট হয়েছে",
    bodyEn: "System payment settings saved.",
    bodyBn: "সিস্টেম পেমেন্ট সেটিংস সেভ করা হয়েছে।",
    href: "/admin/settings",
  },
};

const globalForBus = globalThis as unknown as {
  __mfsRealtimeBus?: EventEmitter;
};

function getBus(): EventEmitter {
  if (!globalForBus.__mfsRealtimeBus) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(0); // one listener per open browser tab
    globalForBus.__mfsRealtimeBus = emitter;
  }
  return globalForBus.__mfsRealtimeBus;
}

const PRUNE_EVERY_MS = 60 * 60 * 1000;
let lastPrunedAt = 0;

/** Deletes notifications older than 90 days from the database (at most once an hour). */
export async function pruneOldNotifications(): Promise<number> {
  if (Date.now() - lastPrunedAt < PRUNE_EVERY_MS) return 0;
  lastPrunedAt = Date.now();
  const cutoff = new Date(Date.now() - RETENTION_MS);
  const res = await prisma.adminNotification.deleteMany({
    where: { createdAt: { lt: cutoff } },
  });
  return res.count;
}

export function emitAdminUpdate(
  type: AdminEventType,
  paymentId?: string,
  meta?: AdminNotificationMeta,
) {
  const fb = DEFAULT_NOTIF_TEXT[type];
  const now = Date.now();
  const payload: AdminUpdatePayload = {
    id: randomUUID(),
    type,
    paymentId,
    at: now,
    titleEn: meta?.titleEn || fb.titleEn,
    titleBn: meta?.titleBn || fb.titleBn,
    bodyEn: meta?.bodyEn || fb.bodyEn,
    bodyBn: meta?.bodyBn || fb.bodyBn,
    href: meta?.href || fb.href,
  };

  getBus().emit("admin:update", payload);

  // Persist to PostgreSQL and opportunistically prune >90-day rows.
  void prisma.adminNotification
    .create({
      data: {
        id: payload.id,
        type: payload.type,
        titleEn: payload.titleEn,
        titleBn: payload.titleBn,
        bodyEn: payload.bodyEn,
        bodyBn: payload.bodyBn,
        href: payload.href,
        seen: false,
        createdAt: new Date(now),
      },
    })
    .then(() => pruneOldNotifications())
    .catch((e) => console.error("[notifications] could not be saved", e));
}

export function onAdminUpdate(listener: (payload: AdminUpdatePayload) => void) {
  const bus = getBus();
  bus.on("admin:update", listener);
  return () => {
    bus.off("admin:update", listener);
  };
}

export function emitPaymentUpdate(
  paymentId: string,
  payload: PaymentStatusEvent,
  meta?: AdminNotificationMeta,
) {
  getBus().emit(`payment:${paymentId}`, payload);
  emitAdminUpdate("payment", paymentId, meta);
}

export function onPaymentUpdate(
  paymentId: string,
  listener: (payload: PaymentStatusEvent) => void,
) {
  const bus = getBus();
  const channel = `payment:${paymentId}`;
  bus.on(channel, listener);
  return () => {
    bus.off(channel, listener);
  };
}
