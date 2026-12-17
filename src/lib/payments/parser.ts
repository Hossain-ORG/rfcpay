/**
 * Parser for Bangladeshi MFS "money received" SMS (bKash, Nagad, Rocket).
 *
 * Pure module: no DB / env access, so it is trivially unit-testable.
 *
 * Security model:
 *  1. The *sender ID* decides which provider the SMS belongs to (strict, case-sensitive
 *     whitelist). Anything else — including normal phone numbers — is REJECTED.
 *  2. Only that provider's *incoming* templates are tried. Outgoing ("Send Money ... to"),
 *     promotional, OTP or other-provider texts come back as UNPARSED and are never usable.
 */

export const MFS_METHODS = ["bkash", "nagad", "rocket"] as const;
export type MfsMethod = (typeof MFS_METHODS)[number];

export const METHOD_LABEL: Record<MfsMethod, string> = {
  bkash: "bKash",
  nagad: "Nagad",
  rocket: "Rocket",
};

/** Strict, case-sensitive sender-ID whitelist → provider. */
export const SENDER_WHITELIST: Readonly<Record<string, MfsMethod>> = Object.freeze({
  bKash: "bkash",
  BKASH: "bkash",
  NAGAD: "nagad",
  Nagad: "nagad",
  "16216": "rocket",
  ROCKET: "rocket",
  Rocket: "rocket",
});

export function methodForSender(senderId: string): MfsMethod | null {
  const key = senderId.trim();
  return Object.prototype.hasOwnProperty.call(SENDER_WHITELIST, key) ? SENDER_WHITELIST[key] : null;
}

const BD_MOBILE_RE = /^01[3-9]\d{8}$/;
const BD_ROCKET_AC_RE = /^01[3-9]\d{9}$/;

/**
 * Normalises Bangladeshi mobile numbers to `01XXXXXXXXX`.
 * Accepts +8801…, 8801…, 01…, dashes/spaces, and Rocket's 12-digit account
 * numbers (11-digit mobile + 1 check digit).
 */
export function normalizeBdNumber(input: string | null | undefined): string | null {
  if (!input) return null;
  let digits = input.replace(/\D/g, "");
  if (digits.startsWith("8801") && (digits.length === 13 || digits.length === 14)) digits = digits.slice(2);
  if (digits.length === 12 && digits.startsWith("01")) digits = digits.slice(0, 11); // Rocket A/C
  return BD_MOBILE_RE.test(digits) ? digits : null;
}

/**
 * Normalises a receiver (merchant personal) MFS number.
 * Allows both `+88` / `88` prefix and local `01…` format (plus spaces/dashes).
 * For Rocket, preserves the optional 12th check digit (e.g. `019000000001`).
 * Returns `""` for empty input, or `null` if invalid.
 */
export function normalizeReceiverNumber(input: string | null | undefined, method: MfsMethod): string | null {
  if (input == null) return "";
  const trimmed = input.trim();
  if (trimmed === "") return "";
  let digits = trimmed.replace(/\D/g, "");
  if (digits.startsWith("8801") && (digits.length === 13 || (method === "rocket" && digits.length === 14))) {
    digits = digits.slice(2);
  }
  const re = method === "rocket" ? BD_ROCKET_AC_RE : BD_MOBILE_RE;
  return re.test(digits) ? digits : null;
}

export function isValidBdNumber(input: string): boolean {
  return BD_MOBILE_RE.test(input);
}

/** "1,500.5" → "1500.50"; returns null for non-positive / malformed values. */
export function normalizeAmount(input: string | number): string | null {
  const n = typeof input === "number" ? input : Number(String(input).replace(/,/g, "").trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  return (Math.round(n * 100) / 100).toFixed(2);
}

export function normalizeTrxId(input: string): string {
  return input.trim().toUpperCase();
}

export type SmsKind = "send_money_received" | "cash_in";

export type ParseResult =
  | {
      status: "parsed";
      method: MfsMethod;
      kind: SmsKind;
      amount: string;
      trxId: string;
      fromNumber: string;
    }
  | { status: "rejected"; reason: string }
  | { status: "unparsed"; method: MfsMethod; reason: string };

// Shared regex fragments
const AMT = String.raw`([\d,]+(?:\.\d{1,2})?)`;
const TK = String.raw`(?:tk\.?|bdt|৳)`;
const PHONE = String.raw`(\+?[\d][\d\s-]{9,16}\d)`;

interface Template {
  kind: SmsKind;
  re: RegExp; // group 1 = amount, group 2 = number
}

const TEMPLATES: Record<MfsMethod, { templates: Template[]; trx: RegExp }> = {
  bkash: {
    templates: [
      // "You have received Tk 500.00 from 01712345678. Fee Tk 0.00. Balance Tk 1,500.00. TrxID 9BC7D8E6F5 at 17/12/2026 09:30"
      { kind: "send_money_received", re: new RegExp(String.raw`you have received\s*${TK}\s*${AMT}\s*from\s*${PHONE}`, "i") },
      // "Cash In Tk 1,000.00 from 01712345678 successful. Fee Tk 0.00. Balance Tk 2,000.00. TrxID 9BC7D8E6F5 at ..."
      { kind: "cash_in", re: new RegExp(String.raw`cash\s*in\s*${TK}\s*${AMT}\s*from\s*${PHONE}`, "i") },
    ],
    trx: /\btrx\s*id\s*[:#]?\s*([A-Z0-9]{8,12})\b/gi,
  },
  nagad: {
    templates: [
      // "Money Received.\nAmount: Tk 500.00\nSender: 01712345678\nRef: N/A\nTxnID: 73A1B2C3\nBalance: Tk 1,500.00\n17/12/2026 09:30"
      { kind: "send_money_received", re: new RegExp(String.raw`money received\.?\s*amount\s*:\s*${TK}\s*${AMT}\s*sender\s*:\s*${PHONE}`, "i") },
      // "Cash In Received.\nAmount: Tk 1000.00\nUddokta: 01712345678\nTxnID: 73A1B2C3\n..."
      { kind: "cash_in", re: new RegExp(String.raw`cash\s*in received\.?\s*amount\s*:\s*${TK}\s*${AMT}\s*(?:uddokta|agent)\s*:\s*${PHONE}`, "i") },
    ],
    trx: /\btxn\s*id\s*[:#]?\s*([A-Z0-9]{6,14})\b/gi,
  },
  rocket: {
    templates: [
      // "Tk500.00 received from A/C:017123456789 Fee:Tk0.00, Your A/C Balance: Tk1,500.00 TxnId:1234567890 Date:17-DEC-26 09:30:12 am."
      { kind: "send_money_received", re: new RegExp(String.raw`${TK}\s*${AMT}\s*received\s*from\s*a\/c\s*[:#]?\s*${PHONE}`, "i") },
      // "Cash-In Tk1,000.00 from A/C:017123456789 successful. ... TxnId:1234567890 ..."
      { kind: "cash_in", re: new RegExp(String.raw`cash[\s-]*in\s*${TK}\s*${AMT}\s*from\s*a\/c\s*[:#]?\s*${PHONE}`, "i") },
    ],
    trx: /\btxn\s*id\s*[:#]?\s*([A-Z0-9]{6,14})\b/gi,
  },
};

export function parseSms(rawMessage: string, senderId: string): ParseResult {
  const method = methodForSender(senderId);
  if (!method) {
    const looksLikePhone = /^\+?\d{10,14}$/.test(senderId.trim());
    return {
      status: "rejected",
      reason: looksLikePhone
        ? `Sender "${senderId}" is a regular phone number — possible spoofed SMS. Only official MFS sender IDs are trusted.`
        : `Sender ID "${senderId}" is not in the whitelist (${Object.keys(SENDER_WHITELIST).join(", ")}).`,
    };
  }

  const text = rawMessage.replace(/\s+/g, " ").trim();
  const spec = TEMPLATES[method];

  for (const tpl of spec.templates) {
    const m = tpl.re.exec(text);
    if (!m) continue;

    const amount = normalizeAmount(m[1]);
    const fromNumber = normalizeBdNumber(m[2]);
    // The real ID comes last; a "Ref" typed by the sender may itself contain "TrxID …".
    const trxMatch = [...text.matchAll(spec.trx)].at(-1);

    if (!amount) return { status: "unparsed", method, reason: "Could not read a valid amount." };
    if (!fromNumber) return { status: "unparsed", method, reason: `Could not read a valid sender number from "${m[2]}".` };
    if (!trxMatch) return { status: "unparsed", method, reason: "Could not find a TrxID / TxnID." };

    return { status: "parsed", method, kind: tpl.kind, amount, trxId: normalizeTrxId(trxMatch[1]), fromNumber };
  }

  return {
    status: "unparsed",
    method,
    reason: `Not a recognised ${METHOD_LABEL[method]} incoming-money template (outgoing, promo, OTP, or another provider's text).`,
  };
}
