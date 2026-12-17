import { z } from "zod";

const numberish = (def: number) =>
  z.coerce.number().int().positive().default(def);

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  SMS_INGEST_API_KEY: z.string().min(16, "SMS_INGEST_API_KEY must be at least 16 chars"),
  SMS_HMAC_SECRET: z.string().min(16, "SMS_HMAC_SECRET must be at least 16 chars"),
  SMS_MAX_SKEW_SECONDS: numberish(300),
  BKASH_PERSONAL_NUMBER: z.string().default(""),
  NAGAD_PERSONAL_NUMBER: z.string().default(""),
  ROCKET_PERSONAL_NUMBER: z.string().default(""),
  PAYMENT_TTL_MINUTES: numberish(15),
  MATCH_WINDOW_MINUTES: numberish(30),
  APP_URL: z.string().optional(),
  ADMIN_PASSWORD: z.string().optional(),
  WEBHOOK_SECRET: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | null = null;

/** Lazily validated env (so `next build` doesn't require secrets). */
export function getEnv(): Env {
  if (cached) return cached;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  cached = parsed.data;
  return cached;
}
