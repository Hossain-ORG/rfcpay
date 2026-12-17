"use client";

import { AppModal } from "@/components/ui/app-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { SmsLogDTO } from "@/lib/payments/serialize";
import { fmtDigits } from "@/lib/utils";

/** One SMS from the log: its parsed fields, rejection reason and the full original message. */
export function SmsDetailsModal({
  sms,
  lang,
  statusLabel,
  statusVariant,
  providerName,
  formatTime,
  onClose,
}: {
  sms: SmsLogDTO | null;
  lang: "en" | "bn";
  statusLabel: (status: string) => string;
  statusVariant: (status: string) => "success" | "warning" | "destructive" | "outline";
  providerName: string;
  formatTime: (iso: string) => string;
  onClose: () => void;
}) {
  const t = (bn: string, en: string) => (lang === "bn" ? bn : en);
  const rows: [string, React.ReactNode][] = sms
    ? [
        [t("অবস্থা", "Status"), <Badge key="status" variant={statusVariant(sms.status)}>{statusLabel(sms.status)}</Badge>],
        [t("প্রোভাইডার", "Provider"), providerName],
        [t("পরিমাণ", "Amount"), sms.amount ? `৳${fmtDigits(sms.amount, lang)}` : "—"],
        [t("নম্বর", "From"), sms.fromNumber ?? "—"],
        ["TrxID", sms.trxId ?? "—"],
        [t("পেমেন্ট আইডি", "Payment ID"), sms.matchedPaymentId ?? "—"],
      ]
    : [];

  return (
    <AppModal
      open={!!sms}
      onOpenChange={(open) => !open && onClose()}
      title={t("এসএমএসের বিস্তারিত", "SMS details")}
      description={sms ? <span className="font-digits">{sms.senderId} · {formatTime(sms.createdAt)}</span> : undefined}
      footer={
        <Button type="button" variant="outline" onClick={onClose}>
          {t("বন্ধ করুন", "Close")}
        </Button>
      }
    >
      {sms && (
        <div className="space-y-4 text-sm">
          <dl className="space-y-2.5">
            {rows.map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-4">
                <dt className="shrink-0 text-muted-foreground">{label}</dt>
                <dd className="min-w-0 break-all text-right font-digits font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          {sms.reason && (
            <div>
              <div className="mb-1.5 text-muted-foreground">{t("কারণ", "Reason")}</div>
              <p className="break-words font-medium text-red-500">{sms.reason}</p>
            </div>
          )}
          <div>
            <div className="mb-1.5 text-muted-foreground">{t("পুরো মেসেজ", "Full message")}</div>
            <p className="whitespace-pre-wrap break-words rounded-lg border bg-muted/20 px-3 py-2.5 font-digits">{sms.rawMessage}</p>
          </div>
        </div>
      )}
    </AppModal>
  );
}
