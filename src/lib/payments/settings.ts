import { prisma } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { normalizeReceiverNumber, type MfsMethod } from "./parser";
import { updateSettingsSchema, type UpdateSettingsInput } from "./validation";

export { updateSettingsSchema, type UpdateSettingsInput };

export interface PaymentSettingsDTO {
  bkashNumber: string;
  nagadNumber: string;
  rocketNumber: string;
  paymentTtlMinutes: number;
  matchWindowMinutes: number;
  updatedAt: string | null;
  source: "database" | "env";
}

const SETTINGS_ID = "default";

/** Reads runtime settings from DB; falls back to .env values until saved from the admin panel. */
export async function getPaymentSettings(): Promise<PaymentSettingsDTO> {
  const row = await prisma.paymentSettings.findUnique({ where: { id: SETTINGS_ID } });
  if (row) {
    return {
      bkashNumber: row.bkashNumber,
      nagadNumber: row.nagadNumber,
      rocketNumber: row.rocketNumber,
      paymentTtlMinutes: row.paymentTtlMinutes,
      matchWindowMinutes: row.matchWindowMinutes,
      updatedAt: row.updatedAt.toISOString(),
      source: "database",
    };
  }

  const env = getEnv();
  return {
    bkashNumber: normalizeReceiverNumber(env.BKASH_PERSONAL_NUMBER, "bkash") ?? env.BKASH_PERSONAL_NUMBER,
    nagadNumber: normalizeReceiverNumber(env.NAGAD_PERSONAL_NUMBER, "nagad") ?? env.NAGAD_PERSONAL_NUMBER,
    rocketNumber: normalizeReceiverNumber(env.ROCKET_PERSONAL_NUMBER, "rocket") ?? env.ROCKET_PERSONAL_NUMBER,
    paymentTtlMinutes: env.PAYMENT_TTL_MINUTES,
    matchWindowMinutes: env.MATCH_WINDOW_MINUTES,
    updatedAt: null,
    source: "env",
  };
}

export async function savePaymentSettings(input: UpdateSettingsInput): Promise<PaymentSettingsDTO> {
  const current = await getPaymentSettings();
  const bkashNumber = input.bkashNumber ?? current.bkashNumber;
  const nagadNumber = input.nagadNumber ?? current.nagadNumber;
  const rocketNumber = input.rocketNumber ?? current.rocketNumber;

  const row = await prisma.paymentSettings.upsert({
    where: { id: SETTINGS_ID },
    create: {
      id: SETTINGS_ID,
      bkashNumber,
      nagadNumber,
      rocketNumber,
      paymentTtlMinutes: input.paymentTtlMinutes,
      matchWindowMinutes: input.matchWindowMinutes,
    },
    update: {
      bkashNumber,
      nagadNumber,
      rocketNumber,
      paymentTtlMinutes: input.paymentTtlMinutes,
      matchWindowMinutes: input.matchWindowMinutes,
    },
  });

  return {
    bkashNumber: row.bkashNumber,
    nagadNumber: row.nagadNumber,
    rocketNumber: row.rocketNumber,
    paymentTtlMinutes: row.paymentTtlMinutes,
    matchWindowMinutes: row.matchWindowMinutes,
    updatedAt: row.updatedAt.toISOString(),
    source: "database",
  };
}

export function receiverNumberFor(settings: Pick<PaymentSettingsDTO, "bkashNumber" | "nagadNumber" | "rocketNumber">, method: MfsMethod): string {
  return {
    bkash: settings.bkashNumber,
    nagad: settings.nagadNumber,
    rocket: settings.rocketNumber,
  }[method];
}
