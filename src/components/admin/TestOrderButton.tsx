"use client";

import { useState } from "react";
import { ExternalLink, Plus } from "lucide-react";
import { AppModal } from "@/components/ui/app-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MFS_METHODS, type MfsMethod } from "@/lib/payments/parser";
import { extractFieldErrors, testPaymentSchema } from "@/lib/payments/validation";

const METHOD_NAME: Record<MfsMethod, { bn: string; en: string }> = {
  bkash: { bn: "বিকাশ", en: "bKash" },
  nagad: { bn: "নগদ", en: "Nagad" },
  rocket: { bn: "রকেট", en: "Rocket" },
};

interface Created {
  paymentId: string;
  orderId: string;
  receiverNumber: string;
  /** The checkout opens in the look the admin panel has right now. */
  theme: "dark" | "light";
}

/** Opens a small real order, so the phone app and SMS matching can be tried without a website. */
export function TestOrderButton({ lang }: { lang: "en" | "bn" }) {
  const t = (bn: string, en: string) => (lang === "bn" ? bn : en);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ method: "bkash" as MfsMethod, amount: "10", senderNumber: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [created, setCreated] = useState<Created | null>(null);
  const [busy, setBusy] = useState(false);

  const change = (patch: Partial<typeof form>) => {
    setForm({ ...form, ...patch });
    setErrors({});
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = testPaymentSchema.safeParse(form);
    if (!parsed.success) {
      const raw = extractFieldErrors(parsed.error);
      setErrors({
        amount: raw.amount && t("সঠিক টাকার পরিমাণ দিন", raw.amount),
        senderNumber: raw.senderNumber && t("১১ সংখ্যার সঠিক মোবাইল নম্বর দিন", raw.senderNumber),
      });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/admin/payments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setCreated({ ...data, theme: document.documentElement.classList.contains("dark") ? "dark" : "light" });
      else if (data.code === "NO_RECEIVER") {
        setErrors({ form: t("এই মাধ্যমের কোনো সক্রিয় নম্বর নেই। আগে ওয়ালেট পেজে নম্বর যোগ করুন।", data.error) });
      } else setErrors({ form: t("টেস্ট অর্ডার তৈরি করা যায়নি।", data.error || "Could not create the test order.") });
    } catch {
      setErrors({ form: t("নেটওয়ার্ক ত্রুটি। আবার চেষ্টা করুন।", "Network error. Please try again.") });
    } finally {
      setBusy(false);
    }
  }

  const method = METHOD_NAME[form.method][lang];

  return (
    <>
      <Button
        type="button"
        onClick={() => {
          setCreated(null);
          setErrors({});
          setOpen(true);
        }}
      >
        <Plus className="h-4 w-4" />
        {t("টেস্ট অর্ডার", "Test order")}
      </Button>

      <AppModal
        open={open}
        onOpenChange={setOpen}
        title={created ? `${t("অর্ডার", "Order")} ${created.orderId}` : t("টেস্ট অর্ডার তৈরি করুন", "Create a test order")}
        description={
          created
            ? undefined
            : t(
                "অল্প টাকার আসল লেনদেন দিয়ে পুরো সিস্টেম পরীক্ষা করুন। কোনো ওয়েবসাইটে খবর যাবে না।",
                "Try the whole system with a small real transfer. No website is notified.",
              )
        }
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              {t("বন্ধ করুন", "Close")}
            </Button>
            {created ? (
              <Button asChild>
                <a href={`/pay/${created.paymentId}?theme=${created.theme}&lang=${lang}`}>
                  <ExternalLink className="h-4 w-4" />
                  {t("চেকআউট পেজ খুলুন", "Open checkout page")}
                </a>
              </Button>
            ) : (
              <Button type="submit" form="test-order-form" loading={busy}>
                {t("তৈরি করুন", "Create")}
              </Button>
            )}
          </>
        }
      >
        {created ? (
          <ol className="list-decimal space-y-2 pl-5 text-sm">
            <li>{t("নিচের বাটনে চেকআউট পেজ খুলে রাখুন।", "Open the checkout page below and keep it open.")}</li>
            <li>
              {t(
                `${form.senderNumber} থেকে ${created.receiverNumber} নম্বরে ঠিক ৳${form.amount} ${method} Send Money করুন।`,
                `Send exactly ৳${form.amount} by ${method} Send Money from ${form.senderNumber} to ${created.receiverNumber}.`,
              )}
            </li>
            <li>{t("SMS এলে পেজটি নিজে থেকেই Paid হবে, তারপর এখানে ফিরে আসবে।", "The page turns Paid by itself when the SMS arrives, then returns here.")}</li>
          </ol>
        ) : (
          <form id="test-order-form" onSubmit={submit} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="test-method">{t("মাধ্যম", "Method")}</Label>
                <Select value={form.method} onValueChange={(v) => change({ method: v as MfsMethod })}>
                  <SelectTrigger id="test-method">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MFS_METHODS.map((m) => (
                      <SelectItem key={m} value={m}>
                        {METHOD_NAME[m][lang]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="test-amount">{t("টাকার পরিমাণ", "Amount")}</Label>
                <Input
                  id="test-amount"
                  inputMode="decimal"
                  value={form.amount}
                  className={`font-digits ${errors.amount ? "input-invalid" : ""}`}
                  onChange={(e) => change({ amount: e.target.value })}
                />
                {errors.amount && <p className="field-error">{errors.amount}</p>}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="test-sender">{t("যে নম্বর থেকে টাকা পাঠাবেন", "Number you will send from")}</Label>
              <Input
                id="test-sender"
                inputMode="tel"
                value={form.senderNumber}
                placeholder="01XXXXXXXXX"
                className={`font-digits ${errors.senderNumber ? "input-invalid" : ""}`}
                onChange={(e) => change({ senderNumber: e.target.value })}
              />
              {errors.senderNumber && <p className="field-error">{errors.senderNumber}</p>}
            </div>
            {errors.form && <p className="field-error">{errors.form}</p>}
          </form>
        )}
      </AppModal>
    </>
  );
}
