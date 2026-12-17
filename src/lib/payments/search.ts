import type { Prisma } from "@prisma/client";
import { toEnglishDigits } from "@/lib/utils";

/** Postgres reads % and _ in a LIKE pattern as wildcards, and order IDs often contain _. */
const literal = (s: string) => s.replace(/[\\%_]/g, "\\$&");

/** "+880 1712-345678" → "01712345678". Part of a number works too. Null when the text is not a number. */
function phoneDigits(text: string): string | null {
  const digits = text.replace(/[\s()-]/g, "");
  return /^\+?\d+$/.test(digits) ? digits.replace(/^\+?88(?=0)/, "").replace(/^\+/, "") : null;
}

/** Finds payments by order ID, TrxID, sender number, customer name or payment ID. */
export function paymentSearch(q: string | undefined): Prisma.PaymentWhereInput {
  const text = toEnglishDigits(q ?? "").trim();
  if (!text) return {};
  const part = { contains: literal(text), mode: "insensitive" as const };
  const phone = phoneDigits(text);
  return {
    OR: [
      { orderId: part },
      { trxId: part },
      { customerName: { contains: literal((q ?? "").trim()), mode: "insensitive" } },
      { id: text },
      ...(phone ? [{ senderNumber: { contains: phone } }] : []),
    ],
  };
}

/** Finds SMS by TrxID, sender number or any words in the message. */
export function smsSearch(q: string | undefined): Prisma.SmsLogWhereInput {
  const text = toEnglishDigits(q ?? "").trim();
  if (!text) return {};
  const part = { contains: literal(text), mode: "insensitive" as const };
  const phone = phoneDigits(text);
  return {
    OR: [{ trxId: part }, { senderId: part }, { rawMessage: part }, ...(phone ? [{ fromNumber: { contains: phone } }] : [])],
  };
}
