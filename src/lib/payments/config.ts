import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/db";
import { getEnv } from "@/lib/env";
import type { MfsMethod } from "./parser";

/** Where a stored QR is shown: its Cloudinary URL, or for an older row kept in the database, /api/qr/<id>. */
export const qrPublicUrl = (qr: { id: string; url: string | null }) => qr.url ?? `/api/qr/${qr.id}`;

/** Same amount whether it arrives as a Decimal, a number or a string ("500" = "500.00"). */
const sameAmount = (a: { toString(): string } | null, b: { toString(): string }) => a !== null && Number(a) === Number(b);

/**
 * Public URL of the QR image for a receiver number, or null when none was uploaded.
 * An upload for exactly this amount wins, then the upload without an amount,
 * then `public/qr/<method>-<number>.png`, then the shared `public/qr/<method>.png`.
 */
export async function qrImageFor(
  method: MfsMethod,
  receiverNumber: string,
  amount?: { toString(): string },
): Promise<string | null> {
  const uploads = await prisma.qrImage.findMany({
    where: { method, number: receiverNumber },
    select: { id: true, url: true, amount: true },
  });
  const pick =
    (amount !== undefined ? uploads.find((q) => sameAmount(q.amount, amount)) : undefined) ??
    uploads.find((q) => q.amount === null);
  if (pick) return qrPublicUrl(pick);
  for (const name of [`${method}-${receiverNumber}.png`, `${method}.png`]) {
    if (fs.existsSync(path.join(process.cwd(), "public", "qr", name))) return `/qr/${name}`;
  }
  return null;
}

export function appBaseUrl(requestUrl?: string): string {
  const env = getEnv();
  if (env.APP_URL) return env.APP_URL.replace(/\/+$/, "");
  if (requestUrl) return new URL(requestUrl).origin;
  return "http://localhost:3000";
}
