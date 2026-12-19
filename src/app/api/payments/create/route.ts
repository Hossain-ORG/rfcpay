import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { jsonError, readJson } from "@/lib/http";
import { appBaseUrl, qrImageFor } from "@/lib/payments/config";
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

    // Only your own sites may create payments. Otherwise anyone could open a ৳1 session for someone
    // else's orderId and your site would receive a correctly signed "paid" webhook for it.
    const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
    const websiteKey = (req.headers.get("x-website-key") || req.headers.get("x-api-key") || bearer)?.trim();
    const website = websiteKey ? await prisma.website.findUnique({ where: { apiKey: websiteKey } }) : null;
    if (!website || !website.isActive) {
      return NextResponse.json(
        { error: "Missing, invalid or paused x-api-key. Create one in Admin → API Keys & Brands.", code: "INVALID_API_KEY" },
        { status: 401 },
      );
    }

    // Method and sender number are optional: left out, the customer chooses them on the checkout page.
    // A value left out does not clear what the customer already chose on a reused session.
    const receiver = input.method ? await resolveReceiverNumber(input.method, website.id) : null;
    const amount = new Prisma.Decimal(input.amount.toFixed(2));
    const data = {
      ...(input.method ? { method: input.method, receiverNumber: receiver || null } : {}),
      ...(input.senderNumber ? { senderNumber: input.senderNumber } : {}),
      customerName: input.customerName,
      webhookUrl: input.webhookUrl ?? website.webhookUrl ?? null,
      returnUrl: input.returnUrl ?? null,
      expiresAt,
    };

    // One open session per order. With two, the SMS would pay the older one while the customer
    // keeps waiting on the newer page.
    const { payment, reused } = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${website.id}:${input.orderId}`}))`;
      const now = new Date();
      const open = { websiteId: website.id, orderId: input.orderId, status: "PENDING" as const, expiresAt: { gt: now } };

      const current = await tx.payment.findFirst({ where: { ...open, amount }, orderBy: { createdAt: "desc" } });
      if (current) {
        const updated = await tx.payment.updateMany({ where: { id: current.id, status: "PENDING" }, data });
        if (updated.count === 1) {
          return { payment: await tx.payment.findUniqueOrThrow({ where: { id: current.id } }), reused: true };
        }
      }
      // The order total changed: close the session with the old amount.
      await tx.payment.updateMany({ where: open, data: { status: "EXPIRED", expiresAt: now } });
      return {
        payment: await tx.payment.create({ data: { ...data, websiteId: website.id, orderId: input.orderId, amount } }),
        reused: false,
      };
    });

    if (!reused) {
      emitAdminUpdate("payment", payment.id, {
        titleEn: "New Payment Created",
        titleBn: "নতুন পেমেন্ট তৈরি হয়েছে",
        bodyEn: `Order ${payment.orderId} · ৳${payment.amount.toFixed(2)} (${payment.method?.toUpperCase() ?? "-"})`,
        bodyBn: `অর্ডার ${payment.orderId} · ৳${payment.amount.toFixed(2)} (${payment.method?.toUpperCase() ?? "-"})`,
        href: "/admin/payments",
      });
    }

    const look = new URLSearchParams();
    if (input.theme) look.set("theme", input.theme);
    if (input.lang) look.set("lang", input.lang);

    return NextResponse.json(
      {
        paymentId: payment.id,
        websiteId: payment.websiteId,
        orderId: payment.orderId,
        amount: payment.amount.toFixed(2),
        method: payment.method,
        senderNumber: payment.senderNumber,
        status: "pending",
        checkoutUrl: `${appBaseUrl(req.url)}/pay/${payment.id}${look.size ? `?${look}` : ""}`,
        receiverNumber: payment.receiverNumber,
        qrImage: payment.method && payment.receiverNumber ? await qrImageFor(payment.method, payment.receiverNumber, payment.amount) : null,
        expiresAt: payment.expiresAt.toISOString(),
      },
      { status: reused ? 200 : 201 },
    );
  } catch (e) {
    return jsonError(e);
  }
}
