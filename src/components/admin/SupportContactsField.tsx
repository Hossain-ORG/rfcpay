"use client";

import { Plus, Trash2 } from "lucide-react";
import { CONTACT_LABEL, ContactIcon } from "@/components/SupportLinks";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  MAX_SUPPORT_CONTACTS,
  SUPPORT_TYPES,
  supportContactSchema,
  type SupportContact,
  type SupportType,
} from "@/lib/payments/validation";

const HINT: Record<SupportType, { placeholder: string; bn: string }> = {
  phone: { placeholder: "01712345678", bn: "সঠিক ফোন নম্বর দিন (যেমন 01712345678)" },
  whatsapp: { placeholder: "01712345678", bn: "সঠিক WhatsApp নম্বর দিন। বিদেশি নম্বর হলে + ও দেশের কোডসহ দিন।" },
  telegram: { placeholder: "@username", bn: "সঠিক Telegram ইউজারনেম (যেমন @rfcpay) বা নম্বর দিন" },
  email: { placeholder: "support@mystore.com", bn: "সঠিক ইমেইল দিন (যেমন support@mystore.com)" },
  messenger: { placeholder: "facebook.com/mystore", bn: "Facebook পেজের লিংক বা ইউজারনেম দিন" },
};

/** Error text for one contact, or "" when it is fine. `index` finds an exact repeat of an earlier row. */
export function contactProblem(contacts: SupportContact[], index: number, lang: "en" | "bn"): string {
  const parsed = supportContactSchema.safeParse(contacts[index]);
  if (!parsed.success) return lang === "bn" ? HINT[contacts[index].type].bn : parsed.error.issues[0].message;
  const repeated = contacts.slice(0, index).some((c) => {
    const other = supportContactSchema.safeParse(c);
    return other.success && other.data.type === parsed.data.type && other.data.value === parsed.data.value;
  });
  return repeated ? (lang === "bn" ? "এটি আগেই যোগ করা হয়েছে" : "Already added") : "";
}

/** Add as many contacts as needed, each with its own type. Errors are keyed by row. */
export function SupportContactsField({
  contacts,
  errors,
  lang,
  onChange,
}: {
  contacts: SupportContact[];
  errors: string[];
  lang: "en" | "bn";
  onChange: (contacts: SupportContact[], errors: string[]) => void;
}) {
  const t = (bn: string, en: string) => (lang === "bn" ? bn : en);
  const withError = (i: number, message: string) => contacts.map((_, n) => (n === i ? message : (errors[n] ?? "")));

  return (
    <div className="space-y-2">
      <Label>{t("সাপোর্ট", "Support")}</Label>

      {contacts.map((c, i) => {
        const label = CONTACT_LABEL[c.type][lang];
        return (
          <div key={i}>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <span className="pointer-events-none absolute left-3 top-1/2 flex w-[92px] -translate-y-1/2 items-center gap-2 text-xs font-semibold text-muted-foreground">
                  <ContactIcon type={c.type} />
                  {label}
                </span>
                <Input
                  autoFocus={!c.value}
                  aria-label={label}
                  aria-invalid={!!errors[i]}
                  value={c.value}
                  maxLength={100}
                  inputMode={c.type === "phone" || c.type === "whatsapp" ? "tel" : c.type === "email" ? "email" : "text"}
                  placeholder={HINT[c.type].placeholder}
                  className={`font-digits pl-[112px] ${errors[i] ? "input-invalid" : ""}`}
                  onChange={(e) =>
                    onChange(
                      contacts.map((o, n) => (n === i ? { ...o, value: e.target.value } : o)),
                      withError(i, ""),
                    )
                  }
                  onBlur={() => c.value.trim() && onChange(contacts, withError(i, contactProblem(contacts, i, lang)))}
                />
              </div>
              <button
                type="button"
                // Keeps focus in the input, so its blur does not redraw the row under the pointer.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() =>
                  onChange(
                    contacts.filter((_, n) => n !== i),
                    errors.filter((_, n) => n !== i),
                  )
                }
                className="inline-flex shrink-0 items-center justify-center p-1.5 text-red-500 transition-colors hover:text-red-400"
                aria-label={`${t("বাদ দিন", "Remove")}: ${label}`}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            {errors[i] && <p className="field-error">{errors[i]}</p>}
          </div>
        );
      })}

      {contacts.length < MAX_SUPPORT_CONTACTS && (
        <div className="flex flex-wrap gap-1.5">
          {SUPPORT_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onChange([...contacts, { type, value: "" }], [...contacts.map((_, n) => errors[n] ?? ""), ""])}
              className="inline-flex items-center gap-1 rounded-full border border-dashed border-border px-2.5 py-1 text-xs font-semibold text-muted-foreground transition-colors hover:border-[#0a7cff] hover:text-foreground"
            >
              <Plus className="h-3.5 w-3.5" />
              {CONTACT_LABEL[type][lang]}
            </button>
          ))}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        {t(
          "যেগুলো যোগ করবেন, চেকআউট পেজে শুধু সেগুলোই দেখাবে। কিছু না দিলে সেটিংসের সাপোর্ট দেখাবে।",
          "Checkout shows only the ones you add. With none, it shows the support contacts from Settings.",
        )}
      </p>
    </div>
  );
}
