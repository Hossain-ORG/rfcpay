import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/http";
import { verifyByTrxId } from "@/lib/payments/matcher";
import { serializePayment } from "@/lib/payments/serialize";
import { verifyPaymentSchema } from "@/lib/payments/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const { paymentId, trxId, senderNumber } = verifyPaymentSchema.parse(await readJson(req));
    const payment = await verifyByTrxId(paymentId, trxId, senderNumber);
    return NextResponse.json({ ok: true, message: "Payment verified successfully.", payment: serializePayment(payment) });
  } catch (e) {
    return jsonError(e);
  }
}
