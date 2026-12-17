/**
 * Edge- and Node-compatible admin session helpers using Web Crypto HMAC-SHA256.
 * Cookie: `mfs_admin_session` = `<expiresAtMs>.<hexSignature>`
 */

export const ADMIN_USERNAME = "rfcpayadmin";
export const SESSION_COOKIE = "mfs_admin_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function getSessionSecret(): string {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  // SMS_HMAC_SECRET also lives on the Android phone, so it must never be enough on its own to
  // forge an admin cookie. Mixing in ADMIN_PASSWORD also logs everyone out when it changes.
  return `mfs-session:${process.env.ADMIN_PASSWORD ?? ""}:${process.env.SMS_HMAC_SECRET ?? "dev"}`;
}

async function signValue(secret: string, value: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(value));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function constantTimeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export async function createSessionToken(nowMs = Date.now()): Promise<{ token: string; expiresAt: Date }> {
  const exp = nowMs + SESSION_TTL_MS;
  const sig = await signValue(getSessionSecret(), `admin:${exp}`);
  return { token: `${exp}.${sig}`, expiresAt: new Date(exp) };
}

export async function verifySessionToken(token: string | undefined | null, nowMs = Date.now()): Promise<boolean> {
  if (!token) return false;
  const dot = token.indexOf(".");
  if (dot <= 0) return false;
  const expStr = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!/^\d{10,15}$/.test(expStr) || !/^[a-f0-9]{64}$/.test(sig)) return false;

  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp <= nowMs) return false;

  const expected = await signValue(getSessionSecret(), `admin:${expStr}`);
  return constantTimeEqual(sig, expected);
}

export function verifyBasicAuthHeader(header: string | null, expectedPassword: string): boolean {
  if (!header || !header.startsWith("Basic ")) return false;
  try {
    const decoded = atob(header.slice(6));
    const idx = decoded.indexOf(":");
    if (idx <= 0) return false;
    const user = decoded.slice(0, idx);
    const pass = decoded.slice(idx + 1);
    return user === ADMIN_USERNAME && constantTimeEqual(pass, expectedPassword);
  } catch {
    return false;
  }
}
