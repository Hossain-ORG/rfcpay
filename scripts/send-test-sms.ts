/**
 * Send a signed SMS to /api/sms/ingest exactly like the Android app will.
 *
 *   npm run sms:send -- --sender bKash --msg "You have received Tk 500.00 from 01712345678. ... TrxID ABC1234567 at ..."
 *
 * Reads SMS_INGEST_API_KEY / SMS_HMAC_SECRET from .env (or the environment) and APP_URL (default http://localhost:3000).
 */
import { createHmac } from "node:crypto";
import fs from "node:fs";

function loadDotEnv() {
  if (!fs.existsSync(".env")) return;
  for (const line of fs.readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*"?(.*?)"?\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  loadDotEnv();
  const base = (arg("url") ?? process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  const apiKey = process.env.SMS_INGEST_API_KEY!;
  const secret = process.env.SMS_HMAC_SECRET!;
  const senderId = arg("sender") ?? "bKash";
  const rawMessage = arg("msg");
  if (!rawMessage) throw new Error('Missing --msg "<sms text>"');

  const body = JSON.stringify({ rawMessage, senderId, receivedAt: new Date().toISOString(), deviceId: "cli" });
  const ts = Math.floor(Date.now() / 1000).toString();
  const signature = createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");

  const res = await fetch(`${base}/api/sms/ingest`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": apiKey, "x-timestamp": ts, "x-signature": signature },
    body,
  });
  console.log(res.status, JSON.stringify(await res.json(), null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
