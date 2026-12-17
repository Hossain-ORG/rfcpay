import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { ingestSms } from "@/lib/payments/ingest";
import { consumeNonce, releaseNonce, verifyIngestSignature } from "@/lib/payments/security";
import { ingestSmsSchema, zodErrorResponse } from "@/lib/payments/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 16 * 1024;

/**
 * POST /api/sms/ingest — called by the Android companion app for every incoming SMS.
 * Headers: x-api-key, x-timestamp, x-signature (see src/lib/payments/security.ts).
 * Body: { rawMessage, senderId, receivedAt, deviceId }
 */
export async function POST(req: Request) {
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY_BYTES) return NextResponse.json({ error: "Payload too large" }, { status: 413 });

    const auth = verifyIngestSignature(req.headers, raw);
    if (!auth.ok) {
      console.warn(`[sms] auth failed: ${auth.error}`);
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    if (!(await consumeNonce(auth.signature))) {
      return NextResponse.json({ error: "Replayed request (signature already used)." }, { status: 409 });
    }

    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return NextResponse.json({ error: "Body must be valid JSON." }, { status: 400 });
    }
    // "Test connection" in the Android app: everything above passed, nothing to store.
    if (body && typeof body === "object" && (body as { ping?: unknown }).ping === true) {
      return NextResponse.json({ ok: true, status: "pong" });
    }
    const parsed = ingestSmsSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json(zodErrorResponse(parsed.error), { status: 400 });

    let result;
    try {
      result = await ingestSms(parsed.data);
    } catch (e) {
      await releaseNonce(auth.signature);
      throw e;
    }
    // 200 for every *processed* SMS (incl. rejected/unparsed/duplicate) so the app doesn't retry forever.
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return jsonError(e);
  }
}
