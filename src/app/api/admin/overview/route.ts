import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { checkoutBrand } from "@/lib/payments/brand";
import { qrUploadUrl } from "@/lib/payments/config";
import { BUCKET_FORMAT, DASH_PERIODS, bdDate, periodRange, type DashRow } from "@/lib/payments/dashboard";
import { expireAllDue } from "@/lib/payments/matcher";
import { MFS_METHODS } from "@/lib/payments/parser";
import { paymentSearch, smsSearch } from "@/lib/payments/search";
import {
  serializePayment,
  serializeSmsLog,
  serializeWallet,
  serializeWebsite,
  type PaymentWithWebsite,
} from "@/lib/payments/serialize";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const querySchema = z.object({
  paymentStatus: z.enum(["PENDING", "PAID", "EXPIRED"]).optional(),
  smsStatus: z.enum(["PARSED", "MATCHED", "UNPARSED", "REJECTED"]).optional(),
  method: z.enum(MFS_METHODS).optional(),
  websiteId: z.string().trim().min(1).max(64).optional(),
  period: z.enum(DASH_PERIODS).default("month"),
  date: z.string().max(10).optional(),
  /** Search text and page of the payment list and of the SMS list. */
  q: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  smsQ: z.string().max(100).optional(),
  smsPage: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(10),
});

/** `skip` for a page. A page past the end (the list got shorter) becomes the last one. */
const skipTo = (page: number, limit: number, total: number) =>
  (Math.min(page, Math.max(1, Math.ceil(total / limit))) - 1) * limit;

export async function GET(req: Request) {
  try {
    const sp = Object.fromEntries([...new URL(req.url).searchParams].filter(([, v]) => v !== ""));
    const q = querySchema.parse(sp);
    await expireAllDue();

    const paymentWhere: Prisma.PaymentWhereInput = {
      status: q.paymentStatus,
      method: q.method,
      websiteId: q.websiteId,
      ...paymentSearch(q.q),
    };
    const smsWhere: Prisma.SmsLogWhereInput = {
      status: q.smsStatus,
      method: q.method,
      ...smsSearch(q.smsQ),
    };

    const startOfToday = periodRange("day", bdDate())!.from;

    // Dashboard figures are aggregated here: the lists above are filtered and hold one page.
    const range = periodRange(q.period, q.date ?? bdDate().slice(0, { day: 10, month: 7, year: 4, all: 10 }[q.period]));
    if (!range) return NextResponse.json({ error: "Invalid date for this period." }, { status: 400 });
    const inRange = range.from ? { createdAt: { gte: range.from, lt: range.to } } : {};
    const rangeSql =
      range.from && range.to
        ? Prisma.sql`WHERE "createdAt" >= CAST(${range.from.toISOString()}::text AS timestamp) AND "createdAt" < CAST(${range.to.toISOString()}::text AS timestamp)`
        : Prisma.empty;

    const [paymentsTotal, smsTotal] = await Promise.all([
      prisma.payment.count({ where: paymentWhere }),
      prisma.smsLog.count({ where: smsWhere }),
    ]);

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
      dashRows,
      dashSms,
      recentPayments,
      recentSms,
      qrImages,
      brand,
      nextExpiry,
    ] = await Promise.all([
      prisma.payment.findMany({
        where: paymentWhere,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: skipTo(q.page, q.limit, paymentsTotal),
        take: q.limit,
        include: { website: { select: { id: true, name: true, domain: true, logoUrl: true } } },
      }),
      prisma.smsLog.findMany({
        where: smsWhere,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: skipTo(q.smsPage, q.limit, smsTotal),
        take: q.limit,
      }),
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
      prisma.$queryRaw<DashRow[]>`
        SELECT to_char("createdAt" + interval '6 hours', ${BUCKET_FORMAT[q.period]}::text) AS bucket,
               lower(status::text) AS status,
               method::text AS method,
               count(*)::int AS count,
               sum(amount)::float8 AS amount
        FROM "Payment" ${rangeSql}
        GROUP BY 1, 2, 3
        ORDER BY 1`,
      prisma.smsLog.groupBy({ by: ["status"], where: inRange, _count: { _all: true } }),
      prisma.payment.findMany({
        where: inRange,
        orderBy: { createdAt: "desc" },
        take: 5,
        include: { website: { select: { id: true, name: true, domain: true, logoUrl: true } } },
      }),
      prisma.smsLog.findMany({ where: inRange, orderBy: { createdAt: "desc" }, take: 5 }),
      prisma.qrImage.findMany({ select: { id: true, method: true, number: true } }),
      checkoutBrand(null),
      prisma.payment.aggregate({ where: { status: "PENDING" }, _min: { expiresAt: true } }),
    ]);

    // A website without its own logo shows the general one, the same as on its checkout page.
    const paymentRow = (p: PaymentWithWebsite) => {
      const dto = serializePayment(p);
      return dto.websiteId ? { ...dto, websiteLogoUrl: dto.websiteLogoUrl || brand.logoUrl } : dto;
    };

    const qrIds = new Map(qrImages.map((q) => [`${q.method}:${q.number}`, q.id]));

    const methodBreakdown = {
      bkash: { amount: "0.00", count: 0 },
      nagad: { amount: "0.00", count: 0 },
      rocket: { amount: "0.00", count: 0 },
    };
    for (const row of methodPaidAgg) {
      if (!row.method) continue;
      methodBreakdown[row.method] = {
        amount: (row._sum.amount ?? 0).toFixed(2),
        count: row._count._all,
      };
    }

    return NextResponse.json(
      {
        payments: payments.map(paymentRow),
        paymentsTotal,
        smsLogs: smsLogs.map(serializeSmsLog),
        smsTotal,
        nextExpiryAt: nextExpiry._min.expiresAt?.toISOString() ?? null,
        websites: websites.map(serializeWebsite),
        wallets: wallets.map((w) => {
          const qrId = qrIds.get(`${w.method}:${w.number}`);
          return serializeWallet(w, qrId ? qrUploadUrl(qrId) : null);
        }),
        counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])),
        smsCounts: Object.fromEntries(smsCounts.map((c) => [c.status, c._count._all])),
        stats: {
          totalPaidVolume: (totalPaidAgg._sum.amount ?? 0).toFixed(2),
          totalPaidCount: totalPaidAgg._count._all,
          todayPaidVolume: (todayPaidAgg._sum.amount ?? 0).toFixed(2),
          todayPaidCount: todayPaidAgg._count._all,
          methodBreakdown,
        },
        dashboard: {
          period: q.period,
          rows: dashRows,
          smsCounts: Object.fromEntries(dashSms.map((c) => [c.status, c._count._all])),
          recentPayments: recentPayments.map(paymentRow),
          recentSms: recentSms.map(serializeSmsLog),
        },
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    return jsonError(e);
  }
}
