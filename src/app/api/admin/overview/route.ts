import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { expireAllDue } from "@/lib/payments/matcher";
import { MFS_METHODS } from "@/lib/payments/parser";
import {
  serializePayment,
  serializeSmsLog,
  serializeWallet,
  serializeWebsite,
} from "@/lib/payments/serialize";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const querySchema = z.object({
  paymentStatus: z.enum(["PENDING", "PAID", "EXPIRED"]).optional(),
  smsStatus: z.enum(["PARSED", "MATCHED", "UNPARSED", "REJECTED"]).optional(),
  method: z.enum(MFS_METHODS).optional(),
  websiteId: z.string().trim().min(1).max(64).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(60),
});

export async function GET(req: Request) {
  try {
    const sp = Object.fromEntries([...new URL(req.url).searchParams].filter(([, v]) => v !== ""));
    const q = querySchema.parse(sp);
    await expireAllDue();

    const paymentWhere: Prisma.PaymentWhereInput = {
      status: q.paymentStatus,
      method: q.method,
      websiteId: q.websiteId,
    };
    const smsWhere: Prisma.SmsLogWhereInput = {
      status: q.smsStatus,
      method: q.method,
    };

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [
      payments,
      smsLogs,
      websites,
      wallets,
      counts,
      smsCounts,
      totalPaidAgg,
      todayPaidAgg,
      methodPaidAgg,
    ] = await Promise.all([
      prisma.payment.findMany({
        where: paymentWhere,
        orderBy: { createdAt: "desc" },
        take: q.limit,
        include: { website: { select: { id: true, name: true, domain: true, logoUrl: true, supportNumber: true } } },
      }),
      prisma.smsLog.findMany({ where: smsWhere, orderBy: { createdAt: "desc" }, take: q.limit }),
      prisma.website.findMany({
        orderBy: { createdAt: "desc" },
        include: { _count: { select: { payments: true, wallets: true } } },
      }),
      prisma.mfsWallet.findMany({
        orderBy: [{ isActive: "desc" }, { createdAt: "desc" }],
        include: { website: { select: { id: true, name: true } } },
      }),
      prisma.payment.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.smsLog.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.payment.aggregate({ where: { status: "PAID" }, _sum: { amount: true }, _count: { _all: true } }),
      prisma.payment.aggregate({
        where: { status: "PAID", paidAt: { gte: startOfToday } },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      prisma.payment.groupBy({
        by: ["method"],
        where: { status: "PAID" },
        _sum: { amount: true },
        _count: { _all: true },
      }),
    ]);

    const methodBreakdown = {
      bkash: { amount: "0.00", count: 0 },
      nagad: { amount: "0.00", count: 0 },
      rocket: { amount: "0.00", count: 0 },
    };
    for (const row of methodPaidAgg) {
      methodBreakdown[row.method] = {
        amount: (row._sum.amount ?? 0).toFixed(2),
        count: row._count._all,
      };
    }

    return NextResponse.json(
      {
        payments: payments.map(serializePayment),
        smsLogs: smsLogs.map(serializeSmsLog),
        websites: websites.map(serializeWebsite),
        wallets: wallets.map(serializeWallet),
        counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])),
        smsCounts: Object.fromEntries(smsCounts.map((c) => [c.status, c._count._all])),
        stats: {
          totalPaidVolume: (totalPaidAgg._sum.amount ?? 0).toFixed(2),
          totalPaidCount: totalPaidAgg._count._all,
          todayPaidVolume: (todayPaidAgg._sum.amount ?? 0).toFixed(2),
          todayPaidCount: todayPaidAgg._count._all,
          methodBreakdown,
        },
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    return jsonError(e);
  }
}
