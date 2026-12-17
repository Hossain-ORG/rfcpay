"use client";

import { useEffect, useRef, useState } from "react";
import { Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import type { BrandSettings } from "@/lib/payments/brand";
import { brandSchema, extractFieldErrors, type BrandInput } from "@/lib/payments/validation";

const EMPTY: BrandInput = { brandName: "", supportPhone: "", supportWhatsapp: "", supportTelegram: "", supportEmail: "", supportMessenger: "" };

const ERROR_BN: Record<keyof BrandInput, string> = {
  brandName: "নাম দিন (সর্বোচ্চ ৬০ অক্ষর)",
  supportPhone: "সঠিক ফোন নম্বর দিন",
  supportWhatsapp: "সঠিক WhatsApp নম্বর দিন",
  supportTelegram: "Telegram ইউজারনেম (যেমন @rfcpay) বা নম্বর দিন",
  supportEmail: "সঠিক ইমেইল দিন (যেমন support@mystore.com)",
  supportMessenger: "Facebook পেজের লিংক বা ইউজারনেম দিন",
};

/** Name, logo and support contacts that customers see on the checkout page. */
export function BrandSettingsCard({ lang }: { lang: "en" | "bn" }) {
  const t = (bn: string, en: string) => (lang === "bn" ? bn : en);
  const fileInput = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState(EMPTY);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"load" | "failed" | "save" | "logo" | null>("load");

  function show({ logoUrl, ...fields }: BrandSettings) {
    setForm(fields);
    setLogoUrl(logoUrl);
  }

  useEffect(() => {
    fetch("/api/admin/settings/brand", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d: { brand: BrandSettings }) => {
        show(d.brand);
        setBusy(null);
      })
      // Stays disabled: saving an empty form would wipe the stored contacts.
      .catch(() => {
        setBusy("failed");
        toast.error("চেকআউট সেটিংস লোড করা যায়নি / Could not load checkout settings");
      });
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const parsed = brandSchema.safeParse(form);
    if (!parsed.success) {
      const raw = extractFieldErrors(parsed.error);
      setErrors(lang === "bn" ? Object.fromEntries(Object.keys(raw).map((k) => [k, ERROR_BN[k as keyof BrandInput]])) : raw);
      return;
    }
    setBusy("save");
    try {
      const res = await fetch("/api/admin/settings/brand", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      show(data.brand);
      toast.success(t("সেভ হয়েছে। চেকআউট পেজে এখনই দেখা যাবে।", "Saved. The checkout page shows it now."));
    } catch (err) {
      toast.error(t(`সেভ করা যায়নি: ${(err as Error).message}`, `Could not save: ${(err as Error).message}`));
    } finally {
      setBusy(null);
    }
  }

  async function sendLogo(file: File | null) {
    if (file && file.size > 1024 * 1024) {
      toast.error(t("ছবি ১ MB-এর কম হতে হবে।", "Image must be smaller than 1 MB."));
      return;
    }
    setBusy("logo");
    try {
      const res = await fetch("/api/admin/settings/logo", { method: file ? "PUT" : "DELETE", body: file });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(res.status === 415 ? t("PNG, JPG বা WebP ছবি দিন।", data.error) : data.error || `HTTP ${res.status}`);
        return;
      }
      setLogoUrl(data.logoUrl);
      toast.success(file ? t("লোগো সেভ হয়েছে।", "Logo saved.") : t("লোগো মুছে ফেলা হয়েছে।", "Logo removed."));
    } catch {
      toast.error(t("নেটওয়ার্ক সমস্যা হয়েছে।", "Network error."));
    } finally {
      setBusy(null);
    }
  }

  const field = (key: keyof BrandInput, label: string, placeholder: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={`brand-${key}`}>{label}</Label>
      <div className="relative">
        <Input
          id={`brand-${key}`}
          value={form[key]}
          placeholder={busy === "load" ? "" : placeholder}
          maxLength={100}
          disabled={busy === "load" || busy === "failed"}
          className={errors[key] ? "input-invalid" : ""}
          onChange={(e) => {
            setForm({ ...form, [key]: e.target.value });
            setErrors({ ...errors, [key]: "" });
          }}
        />
        {busy === "load" && <Skeleton className="absolute left-3 top-1/2 h-3 w-28 -translate-y-1/2" />}
      </div>
      {errors[key] && <p className="field-error">{errors[key]}</p>}
    </div>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("চেকআউট পেজের নাম, লোগো ও সাপোর্ট", "Checkout name, logo and support")}</CardTitle>
        <CardDescription className="mt-1">
          {t(
            "গ্রাহক পেমেন্ট করার সময় এগুলো দেখবেন। সাপোর্টের যে ঘর খালি রাখবেন, সেটি দেখানো হবে না।",
            "Customers see these while paying. A support field left empty is not shown.",
          )}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={save} className="space-y-4" noValidate>
          <div className="flex flex-wrap items-center gap-3">
            {busy === "load" ? (
              <Skeleton className="h-14 w-14 rounded-xl" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={logoUrl ?? "/mini-logo.png"}
                alt={t("লোগো", "Logo")}
                className="h-14 min-w-14 max-w-36 rounded-xl border bg-white object-contain p-1"
              />
            )}
            <input
              ref={fileInput}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void sendLogo(file);
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy !== null}
              loading={busy === "logo"}
              onClick={() => fileInput.current?.click()}
            >
              {busy !== "logo" && <Upload className="h-4 w-4" />}
              {logoUrl ? t("লোগো বদলান", "Replace logo") : t("লোগো আপলোড করুন", "Upload logo")}
            </Button>
            {logoUrl && (
              <Button type="button" variant="ghost" size="sm" disabled={busy !== null} onClick={() => void sendLogo(null)}>
                <Trash2 className="h-4 w-4 text-red-500" />
                {t("মুছুন", "Remove")}
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {field("brandName", t("নাম", "Name"), "RFC Pay")}
            {field("supportPhone", t("ফোন নম্বর", "Phone number"), "01XXXXXXXXX")}
            {field("supportWhatsapp", "WhatsApp", "01XXXXXXXXX")}
            {field("supportTelegram", "Telegram", "@username")}
            {field("supportEmail", t("ইমেইল", "Email"), "support@mystore.com")}
            {field("supportMessenger", "Messenger", "facebook.com/mystore")}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              {t(
                "API Key-তে কোনো ওয়েবসাইটের আলাদা নাম, লোগো বা সাপোর্ট দেওয়া থাকলে সেই সাইটের অর্ডারে ওগুলোই দেখাবে।",
                "If an API key has its own name, logo or support contacts, orders from that website show those instead.",
              )}
            </p>
            <Button type="submit" disabled={busy !== null} loading={busy === "save"}>
              {t("সেভ করুন", "Save")}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
