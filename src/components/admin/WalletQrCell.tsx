"use client";

import { useRef, useState } from "react";
import { QrCode, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmModal } from "@/components/ui/app-modal";
import type { WalletDTO } from "@/lib/payments/serialize";

/** QR image of one wallet: click to upload or replace. The list refreshes through the live admin event. */
export function WalletQrCell({ wallet, lang, onChanged }: { wallet: WalletDTO; lang: "en" | "bn"; onChanged: () => void }) {
  const t = (bn: string, en: string) => (lang === "bn" ? bn : en);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function send(method: "PUT" | "DELETE", file?: File) {
    if (file && file.size > 1024 * 1024) {
      toast.error(t("ছবি ১ MB-এর কম হতে হবে।", "Image must be smaller than 1 MB."));
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/wallets/${wallet.id}/qr`, { method, body: file });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(res.status === 415 ? t("PNG, JPG বা WebP ছবি দিন।", data.error) : data.error || `HTTP ${res.status}`);
        return;
      }
      toast.success(file ? t("QR সেভ হয়েছে।", "QR saved.") : t("QR মুছে ফেলা হয়েছে।", "QR removed."));
      onChanged();
    } catch {
      toast.error(t("নেটওয়ার্ক সমস্যা হয়েছে।", "Network error."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="inline-flex items-center gap-1.5">
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void send("PUT", file);
        }}
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
        title={wallet.qrUrl ? t("QR বদলান", "Replace QR") : t("QR আপলোড করুন", "Upload QR")}
      >
        {wallet.qrUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={wallet.qrUrl} alt="QR" className="h-7 w-7 rounded object-contain" />
        ) : (
          <QrCode className="h-4 w-4" />
        )}
        {wallet.qrUrl ? t("বদলান", "Replace") : t("আপলোড", "Upload")}
      </button>
      {wallet.qrUrl && (
        <button
          type="button"
          disabled={busy}
          onClick={() => setConfirming(true)}
          className="p-1 text-red-500 hover:text-red-400 disabled:opacity-50"
          aria-label={t("QR মুছুন", "Remove QR")}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
      <ConfirmModal
        open={confirming}
        onOpenChange={setConfirming}
        title={t("QR কোড মুছে ফেলবেন?", "Delete QR code?")}
        description={t(
          `${wallet.number} নম্বরের QR কোড স্থায়ীভাবে মুছে যাবে, চেকআউট পেজেও আর দেখাবে না। নম্বরটি থাকবে।`,
          `The QR code of ${wallet.number} is removed for good and no longer shows at checkout. The number itself stays.`,
        )}
        cancelLabel={t("বাতিল", "Cancel")}
        confirmLabel={t("হ্যাঁ, মুছুন", "Yes, Delete")}
        loading={busy}
        onConfirm={async () => {
          await send("DELETE");
          setConfirming(false);
        }}
      />
    </div>
  );
}
