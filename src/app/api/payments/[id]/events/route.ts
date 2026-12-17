import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { expireIfDue } from "@/lib/payments/matcher";
import { paymentIdParamSchema } from "@/lib/payments/validation";
import { onPaymentUpdate, type PaymentStatusEvent } from "@/lib/realtime/bus";
import { sseResponse } from "@/lib/realtime/sse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function readStatus(id: string): Promise<PaymentStatusEvent | null> {
  await expireIfDue(id);
  const p = await prisma.payment.findUnique({ where: { id } });
  if (!p) return null;
  return {
    status: p.status.toLowerCase() as PaymentStatusEvent["status"],
    trxId: p.trxId,
    paidAt: p.paidAt?.toISOString() ?? null,
    expiresAt: p.expiresAt.toISOString(),
    serverTime: new Date().toISOString(),
  };
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const id = paymentIdParamSchema.parse((await ctx.params).id);
    // A 404 also tells EventSource to stop reconnecting.
    if (!(await prisma.payment.findUnique({ where: { id }, select: { id: true } }))) {
      return NextResponse.json({ error: "Payment not found" }, { status: 404 });
    }

    return sseResponse(req, (send) => {
      // Subscribe BEFORE reading the snapshot: a payment confirmed in between would otherwise be missed.
      let live = false;
      const unsubscribe = onPaymentUpdate(id, (payload) => {
        live = true;
        send("status", payload);
      });
      readStatus(id)
        .then((snapshot) => {
          // A live event is newer than the snapshot; never send the older state after it.
          if (snapshot && !live) send("status", snapshot);
        })
        .catch((e) => console.error("[events] snapshot failed", e));
      return unsubscribe;
    });
  } catch (e) {
    return jsonError(e);
  }
}
