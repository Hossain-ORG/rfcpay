import fs from "node:fs";
import path from "node:path";
import { getEnv } from "@/lib/env";
import type { MfsMethod } from "./parser";

export function receiverNumber(method: MfsMethod): string {
  const env = getEnv();
  return { bkash: env.BKASH_PERSONAL_NUMBER, nagad: env.NAGAD_PERSONAL_NUMBER, rocket: env.ROCKET_PERSONAL_NUMBER }[method];
}

export function qrImagePath(method: MfsMethod): string {
  return `/qr/${method}.png`;
}

export function qrImageExists(method: MfsMethod): boolean {
  try {
    return fs.existsSync(path.join(process.cwd(), "public", "qr", `${method}.png`));
  } catch {
    return false;
  }
}

export function appBaseUrl(requestUrl?: string): string {
  const env = getEnv();
  if (env.APP_URL) return env.APP_URL.replace(/\/+$/, "");
  if (requestUrl) return new URL(requestUrl).origin;
  return "http://localhost:3000";
}
