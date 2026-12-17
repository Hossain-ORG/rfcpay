"use client";

import { Check, Copy } from "lucide-react";
import { WebhookSecretField } from "@/components/admin/WebhookSecretField";
import { AppModal } from "@/components/ui/app-modal";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { WebsiteDTO } from "@/lib/payments/serialize";

/** The two values one website needs on its server: API key and webhook secret. The only place that shows them. */
export function SiteKeysModal({
  website,
  lang,
  copiedId,
  onCopy,
  onClose,
  onSecretChanged,
}: {
  website: WebsiteDTO | null;
  lang: "en" | "bn";
  copiedId: string | null;
  onCopy: (text: string, id: string) => void;
  onClose: () => void;
  onSecretChanged: (secret: string) => void;
}) {
  const t = (bn: string, en: string) => (lang === "bn" ? bn : en);
  return (
    <AppModal
      open={!!website}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={website ? t(`${website.name}: API Key ও সিক্রেট`, `${website.name}: API Key and Secret`) : ""}
      description={t(
        "কপি করে আপনার ওয়েবসাইটের সার্ভারের Environment Variables-এ বসান। কাউকে দেবেন না।",
        "Copy them into your website's server environment variables. Never share them.",
      )}
      footer={
        <Button type="button" variant="outline" onClick={onClose}>
          {t("বন্ধ করুন", "Close")}
        </Button>
      }
    >
      {website && (
        <div className="space-y-5">
          <div className="space-y-1.5">
            <Label>API_KEY</Label>
            <div className="flex items-center gap-2">
              <code className="font-digits flex h-10 min-w-0 flex-1 items-center rounded-xl border border-input bg-muted/40 px-3 text-xs text-muted-foreground">
                <span className="truncate">{`${website.apiKey.slice(0, 14)}…${website.apiKey.slice(-4)}`}</span>
              </code>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => onCopy(website.apiKey, `key-${website.id}`)}
                aria-label={t("API Key কপি করুন", "Copy API key")}
              >
                {copiedId === `key-${website.id}` ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {t("পেমেন্ট তৈরির সময় x-api-key হেডারে পাঠাতে হয়।", "Sent in the x-api-key header when creating a payment.")}
            </p>
          </div>
          <WebhookSecretField
            website={website}
            lang={lang}
            copied={copiedId === `secret-${website.id}`}
            onCopy={(secret) => onCopy(secret, `secret-${website.id}`)}
            onChanged={onSecretChanged}
          />
        </div>
      )}
    </AppModal>
  );
}
