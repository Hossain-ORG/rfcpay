import { z } from "zod";
import { toEnglishDigits } from "@/lib/utils";
import { MFS_METHODS, isValidBdNumber, normalizeBdNumber, normalizeReceiverNumber, type MfsMethod } from "./parser";

const bdNumber = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const n = normalizeBdNumber(v);
    if (!n || !isValidBdNumber(n)) {
      ctx.addIssue({ code: "custom", message: "Must be an 11-digit Bangladeshi mobile number (01XXXXXXXXX)." });
      return z.NEVER;
    }
    return n;
  });

const amount = z.coerce
  .number("amount must be a number")
  .positive("amount must be positive")
  .max(1_000_000, "amount is too large")
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "amount can have at most 2 decimal places");

const httpUrl = z
  .string()
  .trim()
  .url("Must be a valid http(s) URL")
  .max(500)
  .refine((u) => /^https?:\/\//i.test(u), "Must be an http(s) URL");

export const createPaymentSchema = z.object({
  orderId: z.string().trim().min(1, "Order ID is required").max(100),
  amount,
  /** Optional: when left out, the customer picks the method and types the number on the checkout page. */
  method: z.enum(MFS_METHODS).optional(),
  senderNumber: bdNumber.optional(),
  customerName: z.string().trim().max(100).optional(),
  webhookUrl: httpUrl.optional(),
  returnUrl: httpUrl.optional(),
  /** Look of the checkout page; only changes the returned checkoutUrl. An unknown value must not stop a payment. */
  theme: z.enum(["light", "dark"]).optional().catch(undefined),
  /** Language the checkout page opens in; same rules as theme. */
  lang: z.enum(["bn", "en"]).optional().catch(undefined),
});

/** Order IDs made by the admin "Test order" button start with this. */
export const TEST_ORDER_PREFIX = "TEST-";

/** Like a real order, the method and sender number are picked on the checkout page. */
export const testPaymentSchema = z.object({ amount });

const trxId = z
  .string()
  .trim()
  .min(6, "TrxID looks too short")
  .max(20, "TrxID looks too long")
  .regex(/^[A-Za-z0-9]+$/, "TrxID must be letters and digits only");

export const approvePaymentSchema = z.object({ trxId, note: z.string().trim().max(200).optional() });

export const verifyPaymentSchema = z.object({
  paymentId: z.string().trim().min(1).max(64),
  trxId,
  senderNumber: bdNumber.optional(),
});

export const ingestSmsSchema = z.object({
  rawMessage: z.string().min(1, "SMS message is required").max(2000),
  senderId: z.string().trim().min(1, "Sender ID is required").max(64),
  receivedAt: z
    .union([z.string(), z.number()])
    .pipe(z.coerce.date())
    .refine((d) => !Number.isNaN(d.getTime()), "invalid receivedAt"),
  deviceId: z.string().trim().max(128).optional(),
});

export const loginSchema = z.object({
  username: z.string().trim().min(1, "Username is required").max(64),
  password: z.string().min(1, "Password is required").max(256),
});

export const simulateSmsSchema = z.object({
  rawMessage: z.string().min(1, "Raw message is required").max(2000),
  senderId: z.string().trim().min(1, "Sender ID is required").max(64),
  receivedAt: z.string().optional(),
  deviceId: z.string().max(128).optional(),
  tamper: z.enum(["none", "bad_api_key", "bad_signature", "stale_timestamp", "replay"]).default("none"),
});

export const paymentIdParamSchema = z
  .string()
  .trim()
  .min(1, "Invalid payment ID")
  .max(64, "Invalid payment ID")
  .regex(/^[A-Za-z0-9_-]+$/, "Invalid payment ID format");

/** Optional: a number that is not sent stays as it is, an empty one is cleared. */
function receiverField(method: MfsMethod, label: string) {
  return z
    .string()
    .transform((v, ctx) => {
      const normalized = normalizeReceiverNumber(v, method);
      if (normalized === null) {
        const hint =
          method === "rocket"
            ? "12-digit Rocket A/C number (with or without +88)"
            : "11-digit Bangladeshi mobile number (with or without +88)";
        ctx.addIssue({ code: "custom", message: `${label} must be a valid ${hint}.` });
        return z.NEVER;
      }
      return normalized;
    })
    .optional();
}

export const updateSettingsSchema = z.object({
  bkashNumber: receiverField("bkash", "bKash number"),
  nagadNumber: receiverField("nagad", "Nagad number"),
  rocketNumber: receiverField("rocket", "Rocket number"),
  paymentTtlMinutes: z.coerce
    .number("Payment expiry must be a number")
    .int("Payment expiry must be a whole number")
    .min(1, "Payment expiry must be at least 1 minute")
    .max(1440, "Payment expiry cannot exceed 1440 minutes (24 hours)"),
  matchWindowMinutes: z.coerce
    .number("Match window must be a number")
    .int("Match window must be a whole number")
    .min(1, "Match window must be at least 1 minute")
    .max(1440, "Match window cannot exceed 1440 minutes (24 hours)"),
});

/** Bangladeshi mobile as 01XXXXXXXXX; anything else (hotline, foreign number) as plain digits with an optional +. */
function contactNumber(v: string, minDigits: number): string | null {
  const raw = toEnglishDigits(v).replace(/[\s().-]/g, "");
  if (!new RegExp(`^\\+?\\d{${minDigits},15}$`).test(raw)) return null;
  const mobile = normalizeBdNumber(raw);
  // 01… is always a Bangladeshi mobile, so a short one is a typing mistake and not a hotline.
  return mobile ?? (/^(\+?88)?01/.test(raw) ? null : raw);
}

function contactField(normalize: (v: string) => string | null, message: string) {
  return z
    .string()
    .trim()
    .max(100)
    .default("")
    .transform((v, ctx) => {
      const n = v ? normalize(v) : "";
      if (n === null) {
        ctx.addIssue({ code: "custom", message });
        return z.NEVER;
      }
      return n;
    });
}

/** A foreign number needs its + and country code, or the link would open the wrong account. */
function chatNumber(v: string): string | null {
  const n = contactNumber(v, 10);
  return n && (n.startsWith("+") || normalizeBdNumber(n)) ? n : null;
}

/** Accepts @name, name, a t.me link or a phone number. */
function telegramContact(v: string): string | null {
  const name = v.replace(/^(https?:\/\/)?(www\.)?(t|telegram)\.me\//i, "").replace(/^@/, "").replace(/\/$/, "");
  return /^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(name) ? name : chatNumber(name);
}

/** Accepts a phone number or a wa.me link, whose number has a country code but no +. */
function whatsappContact(v: string): string | null {
  const link = /^(?:https?:\/\/)?wa\.me\/\+?(\d+)\/?$/i.exec(v);
  return chatNumber(link ? `+${link[1]}` : v);
}

/** Accepts a Facebook page link, an m.me link or the page's username; returns what goes after m.me/. */
function messengerContact(v: string): string | null {
  const page = v
    .replace(/^(https?:\/\/)?((www|m|web)\.)?(facebook\.com|fb\.com|m\.me|messenger\.com\/t)\//i, "")
    .replace(/^profile\.php\?id=(\d+).*$/i, "$1")
    .replace(/^@/, "")
    .replace(/\/?([?#].*)?$/, "");
  return /^[A-Za-z0-9.]{3,50}$/.test(page) ? page : null; // any other link still has a "/"
}

function emailContact(v: string): string | null {
  const parsed = z.email().safeParse(v.toLowerCase());
  return parsed.success ? parsed.data : null;
}

export const SUPPORT_TYPES = ["phone", "whatsapp", "telegram", "email", "messenger"] as const;
export type SupportType = (typeof SUPPORT_TYPES)[number];
export interface SupportContact {
  type: SupportType;
  value: string;
}
export const MAX_SUPPORT_CONTACTS = 8;

const CONTACT_RULES: Record<SupportType, { normalize: (v: string) => string | null; message: string }> = {
  phone: { normalize: (v) => contactNumber(v, 3), message: "Enter a valid phone number" },
  whatsapp: { normalize: whatsappContact, message: "Enter a valid WhatsApp number (foreign numbers need + and country code)" },
  telegram: { normalize: telegramContact, message: "Enter a Telegram username (e.g. @rfcpay) or phone number" },
  email: { normalize: emailContact, message: "Enter a valid email address" },
  messenger: { normalize: messengerContact, message: "Enter your Facebook page link or username" },
};

export const supportContactSchema = z
  .object({ type: z.enum(SUPPORT_TYPES), value: z.string().trim().max(100) })
  .transform((c, ctx): SupportContact => {
    const { normalize, message } = CONTACT_RULES[c.type];
    const value = normalize(c.value);
    if (value) return { type: c.type, value };
    ctx.addIssue({ code: "custom", path: ["value"], message });
    return z.NEVER;
  });

const supportContactsField = z
  .array(supportContactSchema)
  .max(MAX_SUPPORT_CONTACTS, `At most ${MAX_SUPPORT_CONTACTS} support contacts`)
  .superRefine((list, ctx) => {
    const seen = new Set<string>();
    list.forEach((c, i) => {
      const key = `${c.type}:${c.value}`;
      if (seen.has(key)) ctx.addIssue({ code: "custom", path: [i, "value"], message: "Already added" });
      seen.add(key);
    });
  });

/** Contacts as stored on a website; anything unreadable counts as none, so a checkout never breaks over them. */
export function readSupportContacts(json: unknown): SupportContact[] {
  const parsed = supportContactsField.safeParse(json);
  return parsed.success ? parsed.data : [];
}

export const brandSchema = z.object({
  brandName: z.string().trim().min(1, "Name is required").max(60, "Name is too long"),
  supportPhone: contactField((v) => contactNumber(v, 3), "Enter a valid phone number"),
  supportWhatsapp: contactField(
    whatsappContact,
    "Enter a valid WhatsApp number",
  ),
  supportTelegram: contactField(telegramContact, "Enter a Telegram username (e.g. @rfcpay) or phone number"),
  supportEmail: contactField(emailContact, "Enter a valid email address"),
  supportMessenger: contactField(messengerContact, "Enter your Facebook page link or username"),
});
export type BrandInput = z.infer<typeof brandSchema>;

const websiteName = z.string().trim().min(2, "Website name must be at least 2 characters").max(80);
const websiteDomain = z.string().trim().max(200);
const websiteLogoUrl = z
  .string()
  .trim()
  .max(1000)
  .refine(
    (v) => !v || /^https?:\/\//i.test(v) || v.startsWith("/") || v.startsWith("data:image/"),
    "Logo URL must start with https://, http://, /, or data:image/",
  );
const websiteWebhookUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => !v || httpUrl.safeParse(v).success, "Webhook URL must be a valid http(s) URL");

const emptyToUndefined = (v: string | undefined) => v || undefined;

export const createWebsiteSchema = z.object({
  name: websiteName,
  domain: websiteDomain.optional().transform(emptyToUndefined),
  logoUrl: websiteLogoUrl.optional().transform(emptyToUndefined),
  supportContacts: supportContactsField.default([]),
  webhookUrl: websiteWebhookUrl.optional().transform(emptyToUndefined),
});

/** A field that is not sent (undefined) stays as it is; an empty one is cleared (null). */
const emptyToNull = (v: string | null | undefined) => (v === undefined ? undefined : v || null);

export const updateWebsiteSchema = z.object({
  name: websiteName.optional(),
  domain: websiteDomain.nullish().transform(emptyToNull),
  logoUrl: websiteLogoUrl.nullish().transform(emptyToNull),
  supportContacts: supportContactsField.optional(),
  webhookUrl: websiteWebhookUrl.nullish().transform(emptyToNull),
  isActive: z.boolean().optional(),
});

export const createWalletSchema = z
  .object({
    websiteId: z
      .string()
      .trim()
      .nullable()
      .optional()
      .or(z.literal(""))
      .transform((v) => v || null),
    method: z.enum(MFS_METHODS, "Please select a provider"),
    number: z.string().trim().min(1, "Number is required"),
    label: z.string().trim().min(1, "Label is required").max(40).default("Personal"),
    isActive: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (!data.number) return;
    const normalized = normalizeReceiverNumber(data.number, data.method);
    if (!normalized) {
      ctx.addIssue({ code: "custom", path: ["number"], message: "Enter a valid Bangladeshi number" });
    }
  })
  .transform((data) => ({
    ...data,
    number: normalizeReceiverNumber(data.number, data.method)!,
  }));

export const updateWalletSchema = z
  .object({
    method: z.enum(MFS_METHODS).optional(),
    number: z.string().trim().min(1, "Number is required").optional(),
    label: z.string().trim().min(1, "Label is required").max(40).optional(),
    isActive: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.number !== undefined && data.method !== undefined) {
      const normalized = normalizeReceiverNumber(data.number, data.method);
      if (!normalized) {
        ctx.addIssue({ code: "custom", path: ["number"], message: "Enter a valid Bangladeshi number" });
      }
    }
  })
  .transform((data) => ({
    ...data,
    ...(data.number !== undefined && data.method !== undefined
      ? { number: normalizeReceiverNumber(data.number, data.method)! }
      : {}),
  }));

export type UpdateSettingsInput = z.infer<typeof updateSettingsSchema>;
export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;
export type IngestSmsInput = z.infer<typeof ingestSmsSchema>;

export function zodErrorResponse(error: z.ZodError) {
  const fieldErrors: Record<string, string> = {};
  const issues = error.issues.map((i) => {
    const path = i.path.join(".");
    if (path && !fieldErrors[path]) fieldErrors[path] = i.message;
    return { path, message: i.message };
  });
  return {
    error: issues[0]?.message || "Validation failed",
    fieldErrors,
    issues,
  };
}

export function extractFieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (key && !out[key]) out[key] = issue.message;
  }
  return out;
}
