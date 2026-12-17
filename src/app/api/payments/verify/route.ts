import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/http";
import { verifyByTrxId } from "@/lib/payments/matcher";
import { serializePayment } from "@/lib/payments/serialize";
import { verifyPaymentSchema } from "@/lib/payments/validation";
import { RateLimiter } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Stops TrxID guessing; a real customer needs only a few tries.
const limiter = new RateLimiter(15, 60_000);

export async function POST(req: Request) {
  try {
    const { paymentId, trxId, senderNumber } = verifyPaymentSchema.parse(await readJson(req));
    if (limiter.isBlocked(paymentId)) {
      return NextResponse.json(
        { error: "Too many attempts. Please wait a minute and try again.", code: "RATE_LIMITED" },
        { status: 429 },
      );
    }
    limiter.hit(paymentId);
    const payment = await verifyByTrxId(paymentId, trxId, senderNumber);
    return NextResponse.json({ ok: true, message: "Payment verified successfully.", payment: serializePayment(payment) });
  } catch (e) {
    return jsonError(e);
  }
}
