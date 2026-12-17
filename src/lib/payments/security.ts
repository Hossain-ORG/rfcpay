import { createHmac, timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getEnv } from "@/lib/env";

/**
 * SMS ingest request authentication.
 *
 * Required headers:
 *   x-api-key    : SMS_INGEST_API_KEY
 *   x-timestamp  : unix time (seconds or milliseconds)
 *   x-signature  : hex(HMAC_SHA256(SMS_HMAC_SECRET, `${x-timestamp}.${rawBody}`)), optional "sha256=" prefix
 *
 * Replay protection: timestamp must be within ±SMS_MAX_SKEW_SECONDS, and every
 * signature can be used only once (stored in IngestNonce).
 */

export function hmacHex(secret: string, data: string): string {
  return createHmac("sha256", secret).update(data, "utf8").digest("hex");
}

export function signPayload(secret: string, timestamp: string | number, rawBody: string): string {
  return hmacHex(secret, `${timestamp}.${rawBody}`);
}

/** Constant-time string comparison (hashes first so lengths never leak). */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHmac("sha256", "cmp").update(a).digest();
  const hb = createHmac("sha256", "cmp").update(b).digest();
  return timingSafeEqual(ha, hb) && a.length === b.length;
}

export type AuthResult =
  | { ok: true; signature: string }
  | { ok: false; status: number; error: string };

export function verifyIngestSignature(headers: Headers, rawBody: string, nowMs = Date.now()): AuthResult {
  const env = getEnv();

  const apiKey = headers.get("x-api-key");
  if (!apiKey || !safeEqual(apiKey, env.SMS_INGEST_API_KEY)) {
    return { ok: false, status: 401, error: "Invalid or missing x-api-key." };
  }

  const tsHeader = headers.get("x-timestamp");
  if (!tsHeader || !/^\d{9,13}$/.test(tsHeader)) {
    return { ok: false, status: 401, error: "Missing or malformed x-timestamp." };
  }
  const tsNum = Number(tsHeader);
  const tsMs = tsNum < 1e12 ? tsNum * 1000 : tsNum;
  if (Math.abs(nowMs - tsMs) > env.SMS_MAX_SKEW_SECONDS * 1000) {
    return { ok: false, status: 401, error: "Stale or future x-timestamp (possible replay)." };
  }

  const sigHeader = headers.get("x-signature")?.trim().replace(/^sha256=/i, "").toLowerCase();
  if (!sigHeader || !/^[a-f0-9]{64}$/.test(sigHeader)) {
    return { ok: false, status: 401, error: "Missing or malformed x-signature." };
  }
  const expected = signPayload(env.SMS_HMAC_SECRET, tsHeader, rawBody);
  if (!safeEqual(sigHeader, expected)) {
    return { ok: false, status: 401, error: "Invalid x-signature." };
  }

  return { ok: true, signature: sigHeader };
}

/** Returns false if this signature was already used (replay). */
export async function consumeNonce(signature: string): Promise<boolean> {
  try {
    await prisma.ingestNonce.create({ data: { signature } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return false;
    throw e;
  }
  // Opportunistic cleanup (~1% of requests): nonces older than 1 day are useless
  // because their timestamps would fail the skew check anyway.
  if (Math.random() < 0.01) {
    await prisma.ingestNonce
      .deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 86_400_000) } } })
      .catch(() => undefined);
  }
  return true;
}

/** Forgets a nonce whose request failed on our side, so the phone's retry isn't refused as a replay. */
export async function releaseNonce(signature: string): Promise<void> {
  await prisma.ingestNonce.deleteMany({ where: { signature } }).catch(() => undefined);
}
