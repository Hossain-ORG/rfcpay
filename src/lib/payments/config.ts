import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/db";
import { getEnv } from "@/lib/env";
import type { MfsMethod } from "./parser";

export const qrUploadUrl = (id: string) => `/api/qr/${id}`;

/**
 * Public URL of the QR image for a receiver number, or null when none was uploaded.
 * An image uploaded in Admin → Wallets wins, then `public/qr/<method>-<number>.png`,
 * then the shared `public/qr/<method>.png`.
 */
export async function qrImageFor(method: MfsMethod, receiverNumber: string): Promise<string | null> {
  const uploaded = await prisma.qrImage.findUnique({
    where: { method_number: { method, number: receiverNumber } },
    select: { id: true },
  });
  if (uploaded) return qrUploadUrl(uploaded.id);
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
