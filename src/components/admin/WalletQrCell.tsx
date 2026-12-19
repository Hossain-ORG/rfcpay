"use client";

import { useRef, useState } from "react";
import { ImagePlus, QrCode, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AppModal, ConfirmModal } from "@/components/ui/app-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { WalletDTO, WalletQrDTO } from "@/lib/payments/serialize";

/**
 * QR images of one wallet. A wallet can have one QR for any amount and one per exact amount:
 * at checkout the QR for the payment's amount shows, otherwise the one for any amount.
 * The list refreshes through the live admin event.
 */
export function WalletQrCell({ wallet, lang, onChanged }: { wallet: WalletDTO; lang: "en" | "bn"; onChanged: () => void }) {
  const t = (bn: string, en: string) => (lang === "bn" ? bn : en);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [qrs, setQrs] = useState<WalletQrDTO[]>(wallet.qrs);
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState("");
  const [amountError, setAmountError] = useState("");
  /** Amount of the upload the file picker is for: "" = any amount. */
  const uploadFor = useRef("");
  const [deleting, setDeleting] = useState<WalletQrDTO | null>(null);
  /** A chosen file that would replace an existing QR, waiting for the admin to confirm. */
  const [replacing, setReplacing] = useState<{ file: File; forAmount: string; old: WalletQrDTO; preview: string } | null>(null);

  const amountLabel = (q: { amount: string | null }) =>
    q.amount === null ? t("যেকোনো পরিমাণ", "Any amount") : `৳${q.amount.replace(/\.00$/, "")}`;

  async function request(method: "PUT" | "DELETE", query: string, file?: File): Promise<boolean> {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/wallets/${wallet.id}/qr${query}`, { method, body: file });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg =
          res.status === 415
            ? t("PNG, JPG বা WebP ছবি দিন।", data.error)
            : res.status === 503
              ? t("Cloudinary সেট আপ করা নেই (.env দেখুন)।", data.error)
              : data.fieldErrors?.[""] || data.error || `HTTP ${res.status}`;
        toast.error(msg);
        return false;
      }
      setQrs(data.qrs);
      onChanged();
      return true;
    } catch {
      toast.error(t("নেটওয়ার্ক সমস্যা হয়েছে।", "Network error."));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function pick(forAmount: string) {
    uploadFor.current = forAmount;
    input.current?.click();
  }

  function pickNew() {
    const raw = amount.trim();
    if (raw && !/^\d+(\.\d{1,2})?$/.test(raw)) {
      setAmountError(t("সঠিক পরিমাণ লিখুন, যেমন 500", "Enter a valid amount, e.g. 500"));
      return;
    }
    if (raw && Number(raw) <= 0) {
      setAmountError(t("পরিমাণ ০-এর বেশি হতে হবে", "Amount must be above 0"));
      return;
    }
    setAmountError("");
    pick(raw);
  }

  /** Same amount as a stored QR: "500" matches "500.00"; "" matches the any-amount QR. */
  const existingFor = (forAmount: string) =>
    qrs.find((q) => (forAmount ? q.amount !== null && Number(q.amount) === Number(forAmount) : q.amount === null));

  function chosen(file: File) {
    const forAmount = uploadFor.current;
    const old = existingFor(forAmount);
    if (old) setReplacing({ file, forAmount, old, preview: URL.createObjectURL(file) });
    else void upload(file, forAmount);
  }

  function closeReplace() {
    if (replacing) URL.revokeObjectURL(replacing.preview);
    setReplacing(null);
  }

  async function upload(file: File, forAmount: string) {
    const query = forAmount ? `?amount=${encodeURIComponent(forAmount)}` : "";
    if (await request("PUT", query, file)) {
      toast.success(t("QR সেভ হয়েছে।", "QR saved."));
      setAmount("");
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setQrs(wallet.qrs);
          setOpen(true);
        }}
        className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
        title={t("QR কোড ম্যানেজ করুন", "Manage QR codes")}
      >
        {wallet.qrs[0] ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={(wallet.qrs.find((q) => q.amount === null) ?? wallet.qrs[0]).url} alt="QR" className="h-7 w-7 rounded object-contain" />
        ) : (
          <QrCode className="h-4 w-4" />
        )}
        {wallet.qrs.length ? (
          <span className="font-digits">{t(`${wallet.qrs.length}টি QR`, `${wallet.qrs.length} QR`)}</span>
        ) : (
          t("আপলোড", "Upload")
        )}
      </button>

      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) chosen(file);
        }}
      />

      <AppModal
        open={open}
        onOpenChange={setOpen}
        title={t("QR কোড", "QR codes")}
        description={
          <span>
            <span className="font-digits">{wallet.number}</span>
            {" · "}
            {t(
              "পেমেন্টের পরিমাণের সাথে মিলে যাওয়া QR দেখানো হবে, না মিললে \"যেকোনো পরিমাণ\"-এর QR।",
              "The QR for the payment's exact amount is shown; otherwise the \"Any amount\" QR.",
            )}
          </span>
        }
      >
        <div className="space-y-5">
          <div className="space-y-2">
            {qrs.length === 0 && (
              <p className="rounded-md border border-dashed py-6 text-center text-sm text-muted-foreground">
                {t("এখনো কোনো QR আপলোড করা হয়নি।", "No QR uploaded yet.")}
              </p>
            )}
            {qrs.map((q) => (
              <div key={q.id} className="flex items-center gap-3 rounded-md border p-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={q.url} alt="QR" className="h-14 w-14 rounded bg-white object-contain p-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="font-digits text-sm font-semibold">{amountLabel(q)}</div>
                  <div className="text-xs text-muted-foreground">
                    {q.amount === null
                      ? t("অন্য সব পরিমাণে দেখাবে", "Shown for every other amount")
                      : t("শুধু এই পরিমাণে দেখাবে", "Shown for this amount only")}
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => pick(q.amount ?? "")}
                  title={t("বদলান", "Replace")}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => setDeleting(q)}
                  className="text-red-500 hover:text-red-400"
                  aria-label={t("QR মুছুন", "Remove QR")}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          </div>

          <div className="space-y-2 rounded-md border bg-muted/20 p-3">
            <Label htmlFor={`qr-amount-${wallet.id}`}>{t("নতুন QR যোগ করুন", "Add a QR")}</Label>
            <div className="flex gap-2">
              <Input
                id={`qr-amount-${wallet.id}`}
                inputMode="decimal"
                placeholder={t("পরিমাণ (খালি = যেকোনো পরিমাণ)", "Amount (empty = any amount)")}
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setAmountError("");
                }}
                className="font-digits"
              />
              <Button type="button" disabled={busy} onClick={pickNew} className="h-10 shrink-0 rounded-xl">
                <ImagePlus className="h-4 w-4" />
                {busy ? t("আপলোড হচ্ছে…", "Uploading…") : t("ছবি বাছুন", "Choose image")}
              </Button>
            </div>
            {amountError ? (
              <p className="text-xs text-red-500">{amountError}</p>
            ) : (
              <p className="text-xs text-muted-foreground">
                {(() => {
                  const raw = amount.trim();
                  const exists = !!existingFor(raw);
                  return exists
                    ? t("এই পরিমাণের QR আগে থেকেই আছে, নতুনটি সেটিকে বদলে দেবে।", "A QR for this amount exists; the new one replaces it.")
                    : t("PNG, JPG বা WebP ছবি।", "A PNG, JPG or WebP image.");
                })()}
              </p>
            )}
          </div>
        </div>

        {/* Inside the QR modal so the dialogs nest: confirming does not close the list behind it. */}
        <ConfirmModal
          open={!!replacing}
          onOpenChange={(o) => !o && closeReplace()}
          title={t("QR কোড বদলাবেন?", "Replace QR code?")}
          description={
            replacing ? (
              <span className="block space-y-3">
                <span className="block">
                  {t(
                    `${wallet.number} নম্বরের "${amountLabel(replacing.old)}" QR কোড নতুন ছবি দিয়ে বদলে যাবে, পুরোনোটি স্থায়ীভাবে মুছে যাবে।`,
                    `The "${amountLabel(replacing.old)}" QR code of ${wallet.number} is replaced by the new image; the old one is deleted for good.`,
                  )}
                </span>
                <span className="flex items-center justify-center gap-4">
                  {[
                    [replacing.old.url, t("পুরোনো", "Old")],
                    [replacing.preview, t("নতুন", "New")],
                  ].map(([src, label]) => (
                    <span key={label} className="flex flex-col items-center gap-1 text-xs">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={src} alt={label} className="h-24 w-24 rounded border bg-white object-contain p-1" />
                      {label}
                    </span>
                  ))}
                </span>
              </span>
            ) : (
              ""
            )
          }
          cancelLabel={t("বাতিল", "Cancel")}
          confirmLabel={t("হ্যাঁ, বদলান", "Yes, Replace")}
          loading={busy}
          onConfirm={async () => {
            if (replacing) await upload(replacing.file, replacing.forAmount);
            closeReplace();
          }}
        />
        <ConfirmModal
          open={!!deleting}
          onOpenChange={(o) => !o && setDeleting(null)}
          title={t("QR কোড মুছে ফেলবেন?", "Delete QR code?")}
          description={
            deleting
              ? t(
                  `${wallet.number} নম্বরের "${amountLabel(deleting)}" QR কোড স্থায়ীভাবে মুছে যাবে। নম্বরটি থাকবে।`,
                  `The "${amountLabel(deleting)}" QR code of ${wallet.number} is removed for good. The number itself stays.`,
                )
              : ""
          }
          cancelLabel={t("বাতিল", "Cancel")}
          confirmLabel={t("হ্যাঁ, মুছুন", "Yes, Delete")}
          loading={busy}
          onConfirm={async () => {
            if (deleting && (await request("DELETE", `?qr=${encodeURIComponent(deleting.id)}`))) {
              toast.success(t("QR মুছে ফেলা হয়েছে।", "QR removed."));
            }
            setDeleting(null);
          }}
        />
      </AppModal>

    </>
  );
}
