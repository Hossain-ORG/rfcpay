"use client";

import { useState } from "react";
import { Check, Copy, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { WebsiteDTO } from "@/lib/payments/serialize";

/** The secret one website checks its webhooks with: copy it, or replace it after a second click. */
export function WebhookSecretField({
  website,
  lang,
  copied,
  onCopy,
  onChanged,
}: {
  website: WebsiteDTO;
  lang: "en" | "bn";
  copied: boolean;
  onCopy: (secret: string) => void;
  onChanged: (secret: string) => void;
}) {
  const t = (bn: string, en: string) => (lang === "bn" ? bn : en);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const secret = website.webhookSecret;

  async function replace() {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/websites/${website.id}/secret`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      onChanged(data.webhookSecret);
      setConfirming(false);
      toast.success(t("নতুন সিক্রেট তৈরি হয়েছে। ওয়েবসাইটে এটি বসিয়ে দিন।", "New secret created. Put it in your website."));
    } catch (e) {
      toast.error(t(`সিক্রেট বদলানো যায়নি: ${(e as Error).message}`, `Could not replace the secret: ${(e as Error).message}`));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-1.5">
      <Label>{t("ওয়েবহুক সিক্রেট", "Webhook Secret")}</Label>
      <div className="flex items-center gap-2">
        <code className="font-digits flex h-10 min-w-0 flex-1 items-center rounded-xl border border-input bg-muted/40 px-3 text-xs text-muted-foreground">
          <span className="truncate">
            {secret ? `${secret.slice(0, 14)}…${secret.slice(-4)}` : t("সার্ভারের WEBHOOK_SECRET", "The server's WEBHOOK_SECRET")}
          </span>
        </code>
        {secret && (
          <Button type="button" variant="outline" size="icon" onClick={() => onCopy(secret)} aria-label={t("সিক্রেট কপি করুন", "Copy secret")}>
            {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
          </Button>
        )}
        {!confirming && (
          <Button type="button" variant="outline" onClick={() => setConfirming(true)}>
            <RefreshCw className="h-4 w-4" />
            {secret ? t("বদলান", "Replace") : t("আলাদা করুন", "Make its own")}
          </Button>
        )}
      </div>
      {confirming ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2">
          <p className="min-w-0 flex-1 text-xs text-foreground/80">
            {t(
              "পুরোনো সিক্রেট সাথে সাথে বন্ধ হবে। ওয়েবসাইটে নতুনটি না বসানো পর্যন্ত ওয়েবহুক যাচাই হবে না।",
              "The old secret stops working at once. Webhooks won't verify until your website has the new one.",
            )}
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setConfirming(false)}>
              {t("না", "No")}
            </Button>
            <Button type="button" variant="destructive" size="sm" loading={busy} onClick={() => void replace()}>
              {t("হ্যাঁ, বদলান", "Yes, replace")}
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          {t("ওয়েবহুক সত্যিই RFC Pay থেকে এসেছে কি না, ওয়েবসাইট এটি দিয়ে যাচাই করে।", "Your website uses it to check that a webhook really came from RFC Pay.")}
        </p>
      )}
    </div>
  );
}
