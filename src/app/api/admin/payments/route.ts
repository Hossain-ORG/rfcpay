import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { jsonError, readJson } from "@/lib/http";
import { appBaseUrl } from "@/lib/payments/config";
import { PaymentError } from "@/lib/payments/matcher";
import { getPaymentSettings } from "@/lib/payments/settings";
import { TEST_ORDER_PREFIX, testPaymentSchema } from "@/lib/payments/validation";
import { resolveReceiverNumber } from "@/lib/payments/wallets";
import { emitAdminUpdate } from "@/lib/realtime/bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Admin-only: opens a real checkout session that belongs to no website, so no webhook is sent. */
export async function POST(req: Request) {
  try {
    const input = testPaymentSchema.parse(await readJson(req));
    const receiverNumber = await resolveReceiverNumber(input.method, null);
    if (!receiverNumber) {
      throw new PaymentError("NO_RECEIVER", `Add an active ${input.method} number in Wallets first.`, 409);
    }
    const settings = await getPaymentSettings();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + settings.paymentTtlMinutes * 60_000);
    // Back to the admin address in use, even if APP_URL is wrong.
    const returnUrl = `${req.headers.get("origin") ?? appBaseUrl(req.url)}/admin/payments`;
    const data = {
      websiteId: null,
      method: input.method,
      senderNumber: input.senderNumber,
      amount: new Prisma.Decimal(input.amount.toFixed(2)),
      receiverNumber,
    };

    // Reuse an identical open test order. With two, the SMS could pay the one nobody is looking at.
    const open = await prisma.payment.findFirst({
      where: { ...data, orderId: { startsWith: TEST_ORDER_PREFIX }, status: "PENDING", expiresAt: { gt: now } },
      orderBy: { createdAt: "asc" },
    });
    if (open) {
      const extended = await prisma.payment.updateMany({ where: { id: open.id, status: "PENDING" }, data: { expiresAt, returnUrl } });
      if (extended.count === 1) return NextResponse.json({ paymentId: open.id, orderId: open.orderId, receiverNumber });
    }

    const payment = await prisma.payment.create({
      data: { ...data, orderId: `${TEST_ORDER_PREFIX}${now.getTime().toString(36).toUpperCase()}`, customerName: "Test", returnUrl, expiresAt },
    });
    emitAdminUpdate("payment", payment.id, {
      titleEn: "Test Order Created",
      titleBn: "টেস্ট অর্ডার তৈরি হয়েছে",
      bodyEn: `Order ${payment.orderId} · ৳${payment.amount.toFixed(2)} (${payment.method.toUpperCase()})`,
      bodyBn: `অর্ডার ${payment.orderId} · ৳${payment.amount.toFixed(2)} (${payment.method.toUpperCase()})`,
      href: "/admin/payments",
    });
    return NextResponse.json({ paymentId: payment.id, orderId: payment.orderId, receiverNumber }, { status: 201 });
  } catch (e) {
    return jsonError(e);
  }
}
