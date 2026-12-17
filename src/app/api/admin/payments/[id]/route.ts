import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { serializeDelivery, serializePayment, serializeSmsLog } from "@/lib/payments/serialize";
import { paymentIdParamSchema } from "@/lib/payments/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DAY_MS = 24 * 60 * 60_000;

/** Everything the payment details dialog needs: webhook history and unused SMS that may belong to it. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const id = paymentIdParamSchema.parse((await ctx.params).id);
    const p = await prisma.payment.findUnique({
      where: { id },
      include: {
        website: { select: { id: true, name: true, domain: true, logoUrl: true, supportNumber: true } },
        webhookDeliveries: { orderBy: { createdAt: "desc" }, take: 20 },
      },
    });
    if (!p) return NextResponse.json({ error: "Payment not found." }, { status: 404 });

    const unused =
      p.status === "PAID"
        ? []
        : await prisma.smsLog.findMany({
            where: { status: "PARSED", isUsed: false, receivedAt: { gte: new Date(p.createdAt.getTime() - DAY_MS) } },
            orderBy: { receivedAt: "desc" },
            take: 50,
          });
    const score = (s: (typeof unused)[number]) =>
      (s.fromNumber === p.senderNumber ? 2 : 0) + (s.amount?.equals(p.amount) ? 2 : 0) + (s.method === p.method ? 1 : 0);

    return NextResponse.json(
      {
        payment: serializePayment(p),
        adminNote: p.adminNote,
        hasWebhook: !!p.webhookUrl,
        deliveries: p.webhookDeliveries.map(serializeDelivery),
        suggestions: unused
          .sort((a, b) => score(b) - score(a))
          .slice(0, 6)
          .map(serializeSmsLog),
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    return jsonError(e);
  }
}
