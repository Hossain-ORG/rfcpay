import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { emitAdminUpdate } from "@/lib/realtime/bus";
import { autoMatchSms } from "./matcher";
import { parseSms } from "./parser";
import { serializePayment } from "./serialize";
import type { IngestSmsInput } from "./validation";

export type IngestResult =
  | { status: "rejected"; smsLogId: string; reason: string }
  | { status: "unparsed"; smsLogId: string; reason: string }
  | { status: "duplicate"; smsLogId: string; trxId: string; matchedPaymentId: string | null }
  | {
      status: "parsed" | "matched";
      smsLogId: string;
      parsed: { method: string; amount: string; trxId: string; fromNumber: string; kind: string };
      payment: ReturnType<typeof serializePayment> | null;
    };

/** Parse → store → auto-match an incoming SMS. Idempotent on TrxID. */
export async function ingestSms(input: IngestSmsInput): Promise<IngestResult> {
  const base = {
    rawMessage: input.rawMessage,
    senderId: input.senderId,
    deviceId: input.deviceId ?? null,
    receivedAt: input.receivedAt,
  };
  const parsed = parseSms(input.rawMessage, input.senderId);

  if (parsed.status === "rejected") {
    // Note: trxId deliberately NOT stored so a spoofed SMS can never reserve a real TrxID.
    const log = await prisma.smsLog.create({ data: { ...base, status: "REJECTED", reason: parsed.reason } });
    console.warn(`[sms] REJECTED ${log.id}: ${parsed.reason}`);
    emitAdminUpdate("sms", undefined, {
      titleEn: "Spoofed SMS Rejected",
      titleBn: "স্পুফড এসএমএস রিজেক্টেড",
      bodyEn: `${input.senderId}: ${parsed.reason}`,
      bodyBn: `${input.senderId}: ${parsed.reason}`,
      href: "/admin/sms-logs",
    });
    return { status: "rejected", smsLogId: log.id, reason: parsed.reason };
  }

  if (parsed.status === "unparsed") {
    const log = await prisma.smsLog.create({ data: { ...base, method: parsed.method, status: "UNPARSED", reason: parsed.reason } });
    emitAdminUpdate("sms", undefined, {
      titleEn: "Unparsed SMS Received",
      titleBn: "আনপার্সড এসএমএস এসেছে",
      bodyEn: `${input.senderId}: ${parsed.reason}`,
      bodyBn: `${input.senderId}: ${parsed.reason}`,
      href: "/admin/sms-logs",
    });
    return { status: "unparsed", smsLogId: log.id, reason: parsed.reason };
  }

  const existing = await prisma.smsLog.findUnique({ where: { trxId: parsed.trxId } });
  if (existing) {
    // A retry after a crash between "store" and "match" lands here, so finish the match now.
    const late = existing.isUsed ? null : await autoMatchSms(existing.id);
    return {
      status: "duplicate",
      smsLogId: existing.id,
      trxId: parsed.trxId,
      matchedPaymentId: late?.id ?? existing.matchedPaymentId,
    };
  }

  let logId: string;
  try {
    const log = await prisma.smsLog.create({
      data: {
        ...base,
        method: parsed.method,
        amount: new Prisma.Decimal(parsed.amount),
        trxId: parsed.trxId,
        fromNumber: parsed.fromNumber,
        status: "PARSED",
      },
    });
    logId = log.id;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const dup = await prisma.smsLog.findUnique({ where: { trxId: parsed.trxId } });
      return { status: "duplicate", smsLogId: dup?.id ?? "", trxId: parsed.trxId, matchedPaymentId: dup?.matchedPaymentId ?? null };
    }
    throw e;
  }

  const payment = await autoMatchSms(logId);
  if (!payment) {
    emitAdminUpdate("sms", undefined, {
      titleEn: "New SMS Logged",
      titleBn: "নতুন এসএমএস লগ হয়েছে",
      bodyEn: `৳${parsed.amount} (${parsed.method.toUpperCase()}) · TrxID ${parsed.trxId}`,
      bodyBn: `৳${parsed.amount} (${parsed.method.toUpperCase()}) · TrxID ${parsed.trxId}`,
      href: "/admin/sms-logs",
    });
  }
  return {
    status: payment ? "matched" : "parsed",
    smsLogId: logId,
    parsed: { method: parsed.method, amount: parsed.amount, trxId: parsed.trxId, fromNumber: parsed.fromNumber, kind: parsed.kind },
    payment: payment ? serializePayment(payment) : null,
  };
}
