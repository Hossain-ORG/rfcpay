import { NextResponse } from "next/server";
import { z } from "zod";
import { getEnv } from "@/lib/env";
import { jsonError, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ origin: z.string().url().max(300) });

/**
 * Setup code for the Android app: base64 of { url, apiKey, secret }. It contains the SMS secrets, so
 * it is only produced on an explicit POST by a signed-in admin.
 */
export async function POST(req: Request) {
  try {
    const { origin } = schema.parse(await readJson(req));
    const env = getEnv();
    const config = { url: new URL(origin).origin, apiKey: env.SMS_INGEST_API_KEY, secret: env.SMS_HMAC_SECRET };
    return NextResponse.json(
      { code: Buffer.from(JSON.stringify(config)).toString("base64") },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    return jsonError(e);
  }
}
