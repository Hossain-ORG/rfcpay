import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/http";
import { approveManually } from "@/lib/payments/matcher";
import { serializePayment } from "@/lib/payments/serialize";
import { approvePaymentSchema, paymentIdParamSchema } from "@/lib/payments/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const id = paymentIdParamSchema.parse((await ctx.params).id);
    const { trxId, note } = approvePaymentSchema.parse(await readJson(req));
    const payment = await approveManually(id, trxId, note);
    return NextResponse.json({ ok: true, payment: serializePayment(payment) });
  } catch (e) {
    return jsonError(e);
  }
}
