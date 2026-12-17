import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { serializeDelivery } from "@/lib/payments/serialize";
import { paymentIdParamSchema } from "@/lib/payments/validation";
import { resendPaidWebhook } from "@/lib/payments/webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** "Send again": delivers the payment.paid webhook now and returns the result. */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const id = paymentIdParamSchema.parse((await ctx.params).id);
    const payment = await prisma.payment.findUnique({ where: { id } });
    if (!payment) return NextResponse.json({ error: "Payment not found." }, { status: 404 });
    if (payment.status !== "PAID") return NextResponse.json({ error: "This payment is not paid yet." }, { status: 409 });

    const delivery = await resendPaidWebhook(payment);
    if (!delivery) return NextResponse.json({ error: "This payment has no webhook URL." }, { status: 409 });
    return NextResponse.json({ ok: true, delivery: serializeDelivery(delivery) });
  } catch (e) {
    return jsonError(e);
  }
}
