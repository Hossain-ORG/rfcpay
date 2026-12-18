"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { AppModal } from "@/components/ui/app-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import type { DeliveryDTO, PaymentDTO, SmsLogDTO } from "@/lib/payments/serialize";
import { approvePaymentSchema } from "@/lib/payments/validation";

interface Details {
  payment: PaymentDTO;
  adminNote: string | null;
  hasWebhook: boolean;
  deliveries: DeliveryDTO[];
  suggestions: SmsLogDTO[];
}

const ERROR_BN: Record<string, string> = {
  TRX_ALREADY_USED: "এই TrxID আগেই অন্য অর্ডারে ব্যবহার হয়েছে।",
  ALREADY_PAID: "এই পেমেন্ট আগেই সম্পন্ন হয়েছে।",
};

async function call(url: string, method: "GET" | "POST", body?: unknown) {
  const res = await fetch(url, {
    method,
    cache: "no-store",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error ?? `HTTP ${res.status}`), { code: data.code as string });
  return data;
}

/** One payment: manual approval while unpaid, webhook history and resend once paid. */
export function PaymentDetailsModal({
  paymentId,
  paid,
  lang,
  onClose,
}: {
  paymentId: string | null;
  /** What the list says, so the placeholder has the right shape before the details arrive. */
  paid: boolean;
  lang: "en" | "bn";
  onClose: () => void;
}) {
  const t = (bn: string, en: string) => (lang === "bn" ? bn : en);
  const [details, setDetails] = useState<Details | null>(null);
  const [trxId, setTrxId] = useState("");
  const [note, setNote] = useState("");
  const [trxError, setTrxError] = useState("");
  const [busy, setBusy] = useState(false);

  const fetchDetails = useCallback(async (id: string): Promise<Details> => call(`/api/admin/payments/${id}`, "GET"), []);

  useEffect(() => {
    setDetails(null);
    setTrxId("");
    setNote("");
    setTrxError("");
    if (!paymentId) return;
    let current = true;
    fetchDetails(paymentId)
      .then((d) => current && setDetails(d))
      .catch((e: Error) => {
        if (!current) return;
        toast.error(e.message);
        onClose();
      });
    return () => {
      current = false;
    };
    // onClose is a new function on every parent render and must not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentId, fetchDetails]);

  async function approve(e: React.FormEvent) {
    e.preventDefault();
    if (!paymentId) return;
    const parsed = approvePaymentSchema.safeParse({ trxId, note: note || undefined });
    if (!parsed.success) {
      setTrxError(t("সঠিক TrxID দিন (৬-২০টি ইংরেজি অক্ষর ও সংখ্যা)", parsed.error.issues[0].message));
      return;
    }
    setBusy(true);
    try {
      await call(`/api/admin/payments/${paymentId}/approve`, "POST", parsed.data);
      toast.success(t("পেমেন্ট অনুমোদন করা হয়েছে।", "Payment approved."));
      onClose();
    } catch (err) {
      const { message, code } = err as Error & { code?: string };
      setTrxError((lang === "bn" && code && ERROR_BN[code]) || message);
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (!paymentId) return;
    setBusy(true);
    try {
      const { delivery } = (await call(`/api/admin/payments/${paymentId}/webhook`, "POST")) as { delivery: DeliveryDTO };
      if (delivery.status === "DELIVERED") toast.success(t("ওয়েবসাইট খবরটি পেয়েছে।", "Your website received it."));
      else toast.error(t(`পাঠানো যায়নি: ${delivery.lastError}`, `Not delivered: ${delivery.lastError}`));
      setDetails(await fetchDetails(paymentId));
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const time = (iso: string) => new Date(iso).toLocaleString(lang === "bn" ? "bn-BD" : "en-GB");
  const p = details?.payment;
  const loading = !!paymentId && !details;
  const unpaid = !!p && p.status !== "paid";
  const picked = details?.suggestions.find((s) => s.trxId === trxId.trim().toUpperCase());

  return (
    <AppModal
      open={!!paymentId}
      onOpenChange={(open) => !open && onClose()}
      title={
        p ? `${t("অর্ডার", "Order")} ${p.orderId}` : (
          <>
            <span className="sr-only">{t("লোড হচ্ছে…", "Loading…")}</span>
            <SkeletonText className="w-44" />
          </>
        )
      }
      description={p ? `৳${p.amount} · ${p.method ?? "—"} · ${p.senderNumber ?? "—"} → ${p.receiverNumber ?? "—"}` : <SkeletonText className="w-64" />}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("বন্ধ করুন", "Close")}
          </Button>
          {(unpaid || (loading && !paid)) && (
            <Button type="submit" form="approve-payment-form" loading={busy} disabled={loading || busy}>
              {!busy && <Check className="h-4 w-4" />}
              {t("টাকা পেয়েছি", "Money received")}
            </Button>
          )}
          {p?.status === "paid" && details?.hasWebhook && (
            <Button type="button" loading={busy} onClick={resend}>
              {!busy && <RefreshCw className="h-4 w-4" />}
              {t("আবার পাঠাও", "Send again")}
            </Button>
          )}
        </>
      }
    >
      {loading &&
        (paid ? (
          <div className="space-y-4 text-sm">
            <div className="space-y-1">
              <div>TrxID: <SkeletonText className="w-24" /></div>
              <div><SkeletonText className="w-56" /></div>
            </div>
            <div className="space-y-2">
              <Label>{t("ওয়েবহুকের ইতিহাস", "Webhook history")}</Label>
              <div className="rounded-lg border px-3 py-2 text-xs">
                <div><SkeletonText className="w-72" /></div>
                <div className="mt-1"><SkeletonText className="w-48" /></div>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {["TrxID *", t("নোট", "Note")].map((label) => (
              <div key={label} className="space-y-1.5">
                <Label>{label}</Label>
                <Skeleton className="h-10 w-full rounded-xl" />
              </div>
            ))}
          </div>
        ))}

      {details && unpaid && (
        <form id="approve-payment-form" onSubmit={approve} className="space-y-4" noValidate>
          {details.suggestions.length > 0 && (
            <div className="space-y-2">
              <Label>{t("অর্ডার ছাড়া পাওয়া SMS (বেছে নিন)", "Received SMS without an order (pick one)")}</Label>
              {details.suggestions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setTrxId(s.trxId ?? "");
                    setTrxError("");
                  }}
                  className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-xs transition-colors hover:bg-accent/70 ${
                    picked?.id === s.id ? "border-[#0a7cff] bg-[#0a7cff]/10" : ""
                  }`}
                >
                  <span>
                    <b>৳{s.amount}</b> · {s.method} · {s.fromNumber}
                    <span className="block text-muted-foreground">{time(s.receivedAt)}</span>
                  </span>
                  <span className="mono">{s.trxId}</span>
                </button>
              ))}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="approve-trx">TrxID *</Label>
            <Input
              id="approve-trx"
              value={trxId}
              maxLength={20}
              autoComplete="off"
              placeholder={t("যেমন: 8N7A6B5C4D", "e.g. 8N7A6B5C4D")}
              className={`mono ${trxError ? "input-invalid" : ""}`}
              onChange={(e) => {
                setTrxId(e.target.value.toUpperCase());
                setTrxError("");
              }}
            />
            {trxError && <p className="field-error">{trxError}</p>}
            {picked && picked.amount !== details.payment.amount && (
              <p className="text-xs font-semibold text-amber-600">
                {t(
                  `সতর্কতা: এসেছে ৳${picked.amount}, কিন্তু অর্ডার ৳${details.payment.amount}।`,
                  `Careful: ৳${picked.amount} was received but the order is ৳${details.payment.amount}.`,
                )}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="approve-note">{t("নোট", "Note")}</Label>
            <Input
              id="approve-note"
              value={note}
              maxLength={200}
              placeholder={t("যেমন: অ্যাপে টাকা দেখে মিলিয়েছি", "e.g. Checked the money in the app")}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </form>
      )}

      {details && !unpaid && (
        <div className="space-y-4 text-sm">
          <div className="space-y-1">
            <div>
              TrxID: <b className="mono">{details.payment.trxId}</b>
            </div>
            <div className="text-muted-foreground">
              {details.payment.manual ? t("হাতে অনুমোদিত", "Approved by hand") : t("স্বয়ংক্রিয়ভাবে যাচাই", "Verified automatically")}
              {details.payment.paidAt && ` · ${time(details.payment.paidAt)}`}
            </div>
            {details.adminNote && <div className="text-muted-foreground">{t("নোট", "Note")}: {details.adminNote}</div>}
          </div>

          <div className="space-y-2">
            <Label>{t("ওয়েবহুকের ইতিহাস", "Webhook history")}</Label>
            {details.deliveries.length === 0 && (
              <p className="text-muted-foreground">
                {details.hasWebhook
                  ? t("এখনো কিছু পাঠানো হয়নি।", "Nothing sent yet.")
                  : t("এই পেমেন্টে কোনো ওয়েবহুক URL নেই।", "This payment has no webhook URL.")}
              </p>
            )}
            {details.deliveries.map((d) => (
              <div key={d.id} className="rounded-lg border px-3 py-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate" title={d.url}>{d.url}</span>
                  <Badge variant={d.status === "DELIVERED" ? "success" : d.status === "FAILED" ? "destructive" : "warning"}>
                    {d.status === "DELIVERED"
                      ? t("পৌঁছেছে", "Delivered")
                      : d.status === "FAILED"
                        ? t("ব্যর্থ", "Failed")
                        : t("চেষ্টা চলছে", "Retrying")}
                  </Badge>
                </div>
                <div className="mt-1 text-muted-foreground">
                  {t("চেষ্টা", "Attempts")}: {d.attempts}
                  {d.lastAttemptAt && ` · ${time(d.lastAttemptAt)}`}
                  {d.lastError && ` · ${d.lastError}`}
                  {d.nextAttemptAt && ` · ${t("পরের চেষ্টা", "next")} ${time(d.nextAttemptAt)}`}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </AppModal>
  );
}
