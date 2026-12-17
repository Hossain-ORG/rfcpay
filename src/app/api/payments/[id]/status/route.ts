import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { expireIfDue } from "@/lib/payments/matcher";
import { paymentIdParamSchema } from "@/lib/payments/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const paymentId = paymentIdParamSchema.parse(id);

    await expireIfDue(paymentId);
    const p = await prisma.payment.findUnique({ where: { id: paymentId } });
    if (!p) return NextResponse.json({ error: "Payment not found" }, { status: 404 });

    return NextResponse.json(
      {
        paymentId: p.id,
        orderId: p.orderId,
        status: p.status.toLowerCase(),
        amount: p.amount.toFixed(2),
        method: p.method,
        trxId: p.trxId,
        paidAt: p.paidAt?.toISOString() ?? null,
        expiresAt: p.expiresAt.toISOString(),
        serverTime: new Date().toISOString(),
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    return jsonError(e);
  }
}
