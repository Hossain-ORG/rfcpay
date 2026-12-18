"use client";

import { useState } from "react";
import { ExternalLink, Plus } from "lucide-react";
import { AppModal } from "@/components/ui/app-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { extractFieldErrors, testPaymentSchema } from "@/lib/payments/validation";

interface Created {
  paymentId: string;
  orderId: string;
  /** The checkout opens in the look the admin panel has right now. */
  theme: "dark" | "light";
}

/** Opens a small real order, so the phone app and SMS matching can be tried without a website. */
export function TestOrderButton({ lang }: { lang: "en" | "bn" }) {
  const t = (bn: string, en: string) => (lang === "bn" ? bn : en);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ amount: "10" });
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
        setErrors({ form: t("কোনো সক্রিয় বিকাশ/নগদ/রকেট নম্বর নেই। আগে ওয়ালেট পেজে নম্বর যোগ করুন।", data.error) });
      } else setErrors({ form: t("টেস্ট অর্ডার তৈরি করা যায়নি।", data.error || "Could not create the test order.") });
    } catch {
      setErrors({ form: t("নেটওয়ার্ক ত্রুটি। আবার চেষ্টা করুন।", "Network error. Please try again.") });
    } finally {
      setBusy(false);
    }
  }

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
                "পেজে মাধ্যম বাছুন আর যে নম্বর থেকে টাকা পাঠাবেন সেটা দিন।",
                "On the page, pick a method and enter the number you will send from.",
              )}
            </li>
            <li>
              {t(
                `পেজে দেখানো নম্বরে ঠিক ৳${form.amount} Send Money করুন।`,
                `Send exactly ৳${form.amount} by Send Money to the number the page shows.`,
              )}
            </li>
            <li>{t("SMS এলে পেজটি নিজে থেকেই Paid হবে, তারপর এখানে ফিরে আসবে।", "The page turns Paid by itself when the SMS arrives, then returns here.")}</li>
          </ol>
        ) : (
          <form id="test-order-form" onSubmit={submit} className="space-y-4" noValidate>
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
              <p className="text-xs text-muted-foreground">
                {t(
                  "মাধ্যম আর আপনার নম্বর চেকআউট পেজে বাছবেন, আসল অর্ডারের মতোই।",
                  "You pick the method and your number on the checkout page, just like a real order.",
                )}
              </p>
            </div>
            {errors.form && <p className="field-error">{errors.form}</p>}
          </form>
        )}
      </AppModal>
    </>
  );
}
