import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { jsonError, readJson } from "@/lib/http";
import { appBaseUrl, qrImagePath } from "@/lib/payments/config";
import { getPaymentSettings } from "@/lib/payments/settings";
import { createPaymentSchema } from "@/lib/payments/validation";
import { resolveReceiverNumber } from "@/lib/payments/wallets";
import { emitAdminUpdate } from "@/lib/realtime/bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const input = createPaymentSchema.parse(await readJson(req));
    const settings = await getPaymentSettings();
    const expiresAt = new Date(Date.now() + settings.paymentTtlMinutes * 60_000);

    // Optional multi-tenant website/brand resolution via x-website-key, x-api-key, Bearer token, or websiteId
    const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
    const websiteKey = (req.headers.get("x-website-key") || req.headers.get("x-api-key") || bearer)?.trim();
    const website = websiteKey
      ? await prisma.website.findUnique({ where: { apiKey: websiteKey } })
      : input.websiteId
        ? await prisma.website.findUnique({ where: { id: input.websiteId } })
        : null;

    if ((websiteKey || input.websiteId) && (!website || !website.isActive)) {
      return NextResponse.json({ error: "Website not found or inactive." }, { status: 404 });
    }

    const receiver = await resolveReceiverNumber(input.method, website?.id);

    const payment = await prisma.payment.create({
      data: {
        websiteId: website?.id ?? null,
        orderId: input.orderId,
        amount: new Prisma.Decimal(input.amount.toFixed(2)),
        method: input.method,
        senderNumber: input.senderNumber,
        receiverNumber: receiver || null,
        customerName: input.customerName,
        webhookUrl: input.webhookUrl ?? website?.webhookUrl ?? null,
        expiresAt,
      },
    });

    emitAdminUpdate("payment", payment.id, {
      titleEn: "New Payment Created",
      titleBn: "নতুন পেমেন্ট তৈরি হয়েছে",
      bodyEn: `Order ${payment.orderId} · ৳${payment.amount.toFixed(2)} (${payment.method.toUpperCase()})`,
      bodyBn: `অর্ডার ${payment.orderId} · ৳${payment.amount.toFixed(2)} (${payment.method.toUpperCase()})`,
      href: "/admin/payments",
    });

    return NextResponse.json(
      {
        paymentId: payment.id,
        websiteId: payment.websiteId,
        orderId: payment.orderId,
        amount: payment.amount.toFixed(2),
        method: payment.method,
        senderNumber: payment.senderNumber,
        status: "pending",
        checkoutUrl: `${appBaseUrl(req.url)}/pay/${payment.id}`,
        receiverNumber: receiver,
        qrImage: qrImagePath(input.method),
        expiresAt: payment.expiresAt.toISOString(),
      },
      { status: 201 },
    );
  } catch (e) {
    return jsonError(e);
  }
}
