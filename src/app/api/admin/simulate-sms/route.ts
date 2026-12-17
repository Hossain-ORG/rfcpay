import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { jsonError, readJson } from "@/lib/http";
import { signPayload } from "@/lib/payments/security";
import { simulateSmsSchema } from "@/lib/payments/validation";
import { POST as ingestPOST } from "@/app/api/sms/ingest/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Admin-only test helper: signs the payload exactly like the Android app would and
 * pushes it through the REAL /api/sms/ingest handler (auth, replay, parsing, matching).
 * `tamper` lets you prove the security checks reject bad requests.
 */
export async function POST(req: Request) {
  try {
    const input = simulateSmsSchema.parse(await readJson(req));
    const env = getEnv();

    const body = JSON.stringify({
      rawMessage: input.rawMessage,
      senderId: input.senderId,
      receivedAt: input.receivedAt || new Date().toISOString(),
      deviceId: input.deviceId || "admin-simulator",
    });

    let ts = Math.floor(Date.now() / 1000);
    if (input.tamper === "stale_timestamp") ts -= env.SMS_MAX_SKEW_SECONDS + 60;
    let signature = signPayload(env.SMS_HMAC_SECRET, ts, body);
    if (input.tamper === "bad_signature") signature = signPayload("attacker-guessed-secret", ts, body);
    const apiKey = input.tamper === "bad_api_key" ? "wrong-api-key" : env.SMS_INGEST_API_KEY;

    const makeRequest = () =>
      new Request(new URL("/api/sms/ingest", req.url), {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": apiKey, "x-timestamp": String(ts), "x-signature": signature },
        body,
      });

    const send = async () => {
      const res = await ingestPOST(makeRequest());
      return { httpStatus: res.status, body: await res.json() };
    };

    const first = await send();
    if (input.tamper === "replay") {
      const second = await send();
      return NextResponse.json({ first, replay: second });
    }
    return NextResponse.json(first);
  } catch (e) {
    return jsonError(e);
  }
}
