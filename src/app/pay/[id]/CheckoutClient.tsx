"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Copy, Headphones, Languages, LayoutGrid, Phone, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { ProviderLogo } from "@/components/ProviderLogo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isValidBdNumber, normalizeBdNumber, type MfsMethod } from "@/lib/payments/parser";
import type { PaymentDTO } from "@/lib/payments/serialize";
import type { PaymentStatusEvent } from "@/lib/realtime/bus";
import { extractFieldErrors, verifyPaymentSchema } from "@/lib/payments/validation";

const LABEL: Record<MfsMethod, string> = { bkash: "bKash", nagad: "Nagad", rocket: "Rocket" };
const METHODS: MfsMethod[] = ["bkash", "rocket", "nagad"];
const EXPIRY_RETRY_MS = 5000;
const RETURN_AFTER_S = 5;

type Status = PaymentDTO["status"];
type Step = "method" | "sender" | "send_money" | "trx_verify";
type Lang = "bn" | "en";

const senderStepSchema = z.object({
  senderNumber: z
    .string()
    .trim()
    .transform((v, ctx) => {
      const n = normalizeBdNumber(v);
      if (!n || !isValidBdNumber(n)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)",
        });
        return z.NEVER;
      }
      return n;
    }),
});

/** Receiver number ("" = not set up) and QR image for each provider. */
export type PayChannels = Record<MfsMethod, { receiver: string; qr: string | null }>;

interface Props {
  initial: PaymentDTO;
  channels: PayChannels;
}

/** The status here is only a hint for the shop's page; the shop must trust its webhook or the status API. */
function returnLink(p: PaymentDTO, status: "paid" | "expired" | "cancelled"): string | null {
  if (!p.returnUrl) return null;
  const url = new URL(p.returnUrl);
  url.searchParams.set("paymentId", p.id);
  url.searchParams.set("orderId", p.orderId);
  url.searchParams.set("status", status);
  return url.toString();
}

function ReturnButton({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      className="ck-primary-btn"
      style={{ display: "block", textAlign: "center", marginTop: 16, textDecoration: "none" }}
    >
      {label}
    </a>
  );
}

function fmtCountdown(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
}

export default function CheckoutClient({ initial, channels }: Props) {
  const [lang, setLang] = useState<Lang>("bn");
  const [step, setStep] = useState<Step>("method");
  const [selectedMethod, setSelectedMethod] = useState<MfsMethod>(() =>
    channels[initial.method].receiver ? initial.method : (METHODS.find((m) => channels[m].receiver) ?? initial.method),
  );
  const [senderNumber, setSenderNumber] = useState(initial.senderNumber || "");
  const [receiverNumber, setReceiverNumber] = useState(channels[initial.method].receiver);
  const [showSupport, setShowSupport] = useState(false);
  const [showQr, setShowQr] = useState(false);

  const [status, setStatus] = useState<Status>(initial.status);
  const [trxId, setTrxId] = useState<string | null>(initial.trxId);
  const [paidAt, setPaidAt] = useState<string | null>(initial.paidAt);
  const [remaining, setRemaining] = useState(() => new Date(initial.expiresAt).getTime() - Date.now());
  const [clockOffset, setClockOffset] = useState(0);
  const [copied, setCopied] = useState<string | null>(null);
  const [failedQr, setFailedQr] = useState<string | null>(null);
  const [expiresAtMs, setExpiresAtMs] = useState(() => new Date(initial.expiresAt).getTime());

  const [senderErr, setSenderErr] = useState<string | null>(null);
  const [savingSession, setSavingSession] = useState(false);

  const [trxInput, setTrxInput] = useState("");
  const [trxFieldErr, setTrxFieldErr] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  // The server may hand out a different wallet than at page load; only show a QR that matches it.
  const qrImage = channels[selectedMethod].receiver === receiverNumber ? channels[selectedMethod].qr : null;
  const inFlight = useRef(false);
  const amountText = `${Number(initial.amount)} BDT`;
  const siteName = initial.websiteName || "RFC Pay";

  const applyStatus = useCallback((data: PaymentStatusEvent) => {
    setStatus(data.status);
    setTrxId(data.trxId);
    setPaidAt(data.paidAt);
    setExpiresAtMs(new Date(data.expiresAt).getTime());
    setClockOffset(new Date(data.serverTime).getTime() - Date.now());
  }, []);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const res = await fetch(`/api/payments/${initial.id}/status`, { cache: "no-store" });
      if (!res.ok) return;
      applyStatus(await res.json());
    } catch {
      /* ignore transient error */
    } finally {
      inFlight.current = false;
    }
  }, [initial.id, applyStatus]);

  // Live updates: one server-sent-events connection, no polling. Every (re)connect starts with the current status.
  useEffect(() => {
    if (status === "paid") return; // an expired page stays connected: the admin may still approve it
    const es = new EventSource(`/api/payments/${initial.id}/events`);
    es.addEventListener("status", (ev) => {
      try {
        applyStatus(JSON.parse((ev as MessageEvent).data) as PaymentStatusEvent);
      } catch {
        /* ignore malformed event */
      }
    });
    return () => es.close();
  }, [status, initial.id, applyStatus]);

  // Phones freeze the page while the customer is in the bKash/Nagad app, so check once on return.
  useEffect(() => {
    if (status !== "pending") return;
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [status, refresh]);

  useEffect(() => {
    if (status !== "pending") return;
    let lastExpiryCheck = 0;
    const tick = () => {
      const left = expiresAtMs - (Date.now() + clockOffset);
      setRemaining(left);
      if (left <= 0 && Date.now() - lastExpiryCheck >= EXPIRY_RETRY_MS) {
        lastExpiryCheck = Date.now();
        refresh();
      }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [status, expiresAtMs, clockOffset, refresh]);

  // Paid while this page was open: go back to the shop. Not on a reload, or the Back button would loop.
  const [returnIn, setReturnIn] = useState(RETURN_AFTER_S);
  const returnLabel = lang === "bn" ? `${siteName}-এ ফিরে যান` : `Return to ${siteName}`;
  const paidUrl = returnLink(initial, "paid");
  const autoReturn = status === "paid" && initial.status !== "paid" && !!paidUrl;
  useEffect(() => {
    if (!autoReturn) return;
    if (returnIn <= 0) {
      window.location.assign(paidUrl!);
      return;
    }
    const t = setTimeout(() => setReturnIn((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [autoReturn, returnIn, paidUrl]);

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(key);
    setTimeout(() => setCopied(null), 1500);
  }

  async function onSubmitSender(e: React.FormEvent) {
    e.preventDefault();
    const parsed = senderStepSchema.safeParse({ senderNumber });
    if (!parsed.success) {
      setSenderErr(
        lang === "bn"
          ? parsed.error.issues[0]?.message || "সঠিক নম্বর দিন"
          : "Enter a valid 11-digit Bangladeshi mobile number (e.g. 017XXXXXXXX).",
      );
      return;
    }
    setSenderErr(null);
    setSavingSession(true);
    try {
      const res = await fetch(`/api/payments/${initial.id}/session`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          method: selectedMethod,
          senderNumber: parsed.data.senderNumber,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || (lang === "bn" ? "সেশন আপডেট করা যায়নি।" : "Failed to update session."));
        setSavingSession(false);
        return;
      }
      setSenderNumber(data.payment.senderNumber);
      setReceiverNumber(data.receiverNumber);
      setSavingSession(false);
      setStep("send_money");
    } catch {
      toast.error(lang === "bn" ? "নেটওয়ার্ক সমস্যা হয়েছে। আবার চেষ্টা করুন।" : "Network error. Please retry.");
      setSavingSession(false);
    }
  }

  async function onVerify(e: React.FormEvent) {
    e.preventDefault();
    const parsed = verifyPaymentSchema.safeParse({ paymentId: initial.id, trxId: trxInput });
    if (!parsed.success) {
      const errs = extractFieldErrors(parsed.error);
      setTrxFieldErr(
        errs.trxId ||
          (lang === "bn" ? "সঠিক ট্রানজেকশন আইডি দিন" : parsed.error.issues[0]?.message || "Invalid TrxID"),
      );
      return;
    }
    setTrxFieldErr(null);
    setVerifying(true);
    try {
      const res = await fetch("/api/payments/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(lang === "bn" ? "পেমেন্ট সফলভাবে ভেরিফাই হয়েছে।" : data.message);
        setStatus(data.payment.status);
        setTrxId(data.payment.trxId);
        setPaidAt(data.payment.paidAt);
      } else {
        const text =
          data.issues?.[0]?.message ??
          data.error ??
          (lang === "bn" ? "ভেরিফিকেশন ব্যর্থ হয়েছে।" : "Verification failed.");
        if (data.code === "TRX_NOT_FOUND") {
          toast.warning(
            lang === "bn"
              ? "এই TrxID-এর কনফার্মেশন SMS এখনো আসেনি। কিছুক্ষণ পর আবার চেষ্টা করুন।"
              : text,
          );
        } else {
          toast.error(text);
        }
        if (data.code === "PAYMENT_EXPIRED" || data.code === "ALREADY_PAID") refresh();
      }
    } catch {
      toast.error(lang === "bn" ? "নেটওয়ার্ক সমস্যা হয়েছে। আবার চেষ্টা করুন।" : "Network error. Please try again.");
    } finally {
      setVerifying(false);
    }
  }

  const SiteAvatar = ({ size = 40 }: { size?: number }) =>
    initial.websiteLogoUrl ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={initial.websiteLogoUrl}
        alt={siteName}
        style={{
          width: size,
          height: size,
          borderRadius: 10,
          objectFit: "cover",
          border: "1px solid #e2e8f0",
          background: "#fff",
          flexShrink: 0,
        }}
      />
    ) : (
      <div
        style={{
          width: size,
          height: size,
          borderRadius: 10,
          background: "linear-gradient(135deg, #2563eb, #4f46e5)",
          color: "#fff",
          display: "grid",
          placeItems: "center",
          fontWeight: 800,
          fontSize: Math.round(size * 0.44),
          flexShrink: 0,
        }}
      >
        {siteName.slice(0, 1).toUpperCase()}
      </div>
    );

  // ── Paid State ──
  if (status === "paid") {
    return (
      <main className="checkout-stage">
        <div className="ck-compact-card" style={{ padding: 26 }}>
          <div className="status-hero">
            <div className="status-icon ok">✓</div>
            <h2 style={{ margin: "0 0 6px" }}>{lang === "bn" ? "পেমেন্ট সফল হয়েছে!" : "Payment Received!"}</h2>
            <p className="muted" style={{ margin: 0 }}>
              {lang === "bn"
                ? "আপনার পেমেন্ট স্বয়ংক্রিয়ভাবে ভেরিফাই হয়েছে।"
                : "Thank you! Your payment has been verified."}
            </p>
          </div>
          <div className="amount-box" style={{ marginTop: 16 }}>
            <div className="kv"><span className="k">{lang === "bn" ? "মার্চেন্ট" : "Merchant"}</span><span className="v">{siteName}</span></div>
            <div className="kv"><span className="k">{lang === "bn" ? "পরিমাণ" : "Amount"}</span><span className="v">{amountText}</span></div>
            <div className="kv"><span className="k">TrxID</span><span className="v">{trxId}</span></div>
            <div className="kv"><span className="k">{lang === "bn" ? "সময়" : "Paid at"}</span><span className="v">{paidAt ? new Date(paidAt).toLocaleString("en-GB", { timeZone: "Asia/Dhaka" }) : "—"}</span></div>
          </div>
          {paidUrl && <ReturnButton href={paidUrl} label={autoReturn && returnIn > 0 ? `${returnLabel} (${returnIn})` : returnLabel} />}
        </div>
      </main>
    );
  }

  // ── Expired State ──
  if (status === "expired") {
    return (
      <main className="checkout-stage">
        <div className="ck-compact-card" style={{ padding: 26 }}>
          <div className="status-hero">
            <div className="status-icon expired">⌛</div>
            <h2 style={{ margin: "0 0 6px" }}>{lang === "bn" ? "পেমেন্টের সময় শেষ হয়ে গেছে" : "Payment Session Expired"}</h2>
            <p className="muted" style={{ margin: 0 }}>
              {lang === "bn"
                ? "এই পেমেন্ট লিংকটির মেয়াদ শেষ। টাকা পাঠিয়ে থাকলে TrxID সংরক্ষণ করে সাপোর্টে যোগাযোগ করুন।"
                : "This checkout session is no longer active. If you already sent money, keep your TrxID and contact support."}
            </p>
          </div>
          {initial.websiteSupportNumber && (
            <div className="alert warn" style={{ textAlign: "center", marginTop: 16 }}>
              {lang === "bn" ? "সাপোর্ট নম্বর:" : "Support:"} <b className="mono">{initial.websiteSupportNumber}</b>
            </div>
          )}
          {initial.returnUrl && <ReturnButton href={returnLink(initial, "expired")!} label={returnLabel} />}
        </div>
      </main>
    );
  }

  // ── Step 1: 2-Column Method Selection (Image 1) ──
  if (step === "method") {
    return (
      <main className="checkout-stage">
        <div className="ck-split-card">
          {/* Left Panel */}
          <div className="ck-left">
            <div>
              <div className="row between" style={{ alignItems: "flex-start", gap: 10 }}>
                <div className="row" style={{ gap: 12, flexWrap: "nowrap" }}>
                  <SiteAvatar size={42} />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 15.5, color: "#0f172a" }}>{siteName}</div>
                    <div className="muted small mono" style={{ fontSize: 11.5 }}>
                      ID: {initial.orderId}
                    </div>
                    <div className="muted small" style={{ fontSize: 11.5 }} suppressHydrationWarning>
                      {lang === "bn"
                        ? `${fmtCountdown(remaining)} পর মেয়াদ শেষ হবে`
                        : `Expires in ${fmtCountdown(remaining)}`}
                    </div>
                  </div>
                </div>
                <div style={{ fontWeight: 800, fontSize: 17, color: "#0f172a", whiteSpace: "nowrap" }}>
                  {amountText}
                </div>
              </div>

              <div style={{ marginTop: 22, borderTop: "1px solid #f1f5f9", paddingTop: 12 }}>
                <div className="kv" style={{ borderBottom: "1px solid #f1f5f9" }}>
                  <span className="k">{lang === "bn" ? "মূল পরিমাণ" : "Subtotal"}</span>
                  <span style={{ fontWeight: 600, fontSize: 14 }}>{amountText}</span>
                </div>
                <div className="kv" style={{ borderBottom: "1px solid #f1f5f9" }}>
                  <span className="k">{lang === "bn" ? "মোট" : "Total"}</span>
                  <span style={{ fontWeight: 700, fontSize: 14 }}>{amountText}</span>
                </div>
              </div>

              <div style={{ marginTop: 18 }}>
                <div className="muted small" style={{ marginBottom: 8 }}>
                  {lang === "bn" ? "গ্রাহকের তথ্য" : "Customer Info"}
                </div>
                {initial.customerName && (
                  <div className="row between" style={{ marginBottom: 6, fontSize: 13.5 }}>
                    <span className="muted">{lang === "bn" ? "নাম" : "Name"}</span>
                    <span style={{ fontWeight: 600 }}>{initial.customerName}</span>
                  </div>
                )}
                <div className="row between" style={{ fontSize: 13.5 }}>
                  <span className="muted">{lang === "bn" ? "নম্বর" : "Sender"}</span>
                  <span className="mono" style={{ fontWeight: 600 }}>{senderNumber || initial.senderNumber}</span>
                </div>
              </div>
            </div>

            <div style={{ marginTop: 24 }}>
              {showSupport && (
                <div className="amount-box" style={{ marginBottom: 12, padding: "10px 12px" }}>
                  <div className="small" style={{ fontWeight: 700 }}>
                    {lang === "bn" ? "মার্চেন্ট সাপোর্ট" : "Merchant Support"}
                  </div>
                  <div className="row between" style={{ marginTop: 4 }}>
                    <span className="mono small">{initial.websiteSupportNumber || "Not configured"}</span>
                    {initial.websiteSupportNumber && (
                      <div className="row" style={{ gap: 6 }}>
                        <button
                          type="button"
                          className="small secondary"
                          onClick={() => copy(initial.websiteSupportNumber!, "sup")}
                        >
                          {copied === "sup" ? "✓" : lang === "bn" ? "কপি" : "Copy"}
                        </button>
                        <a className="btn small" href={`tel:${initial.websiteSupportNumber}`}>
                          {lang === "bn" ? "কল" : "Call"}
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="row between" style={{ paddingTop: 10 }}>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-slate-500"
                  onClick={() => setShowSupport((v) => !v)}
                >
                  <Headphones className="h-4 w-4" />
                  {lang === "bn" ? "সাপোর্ট" : "Support"}
                </Button>
                <button
                  type="button"
                  aria-pressed="true"
                  className="flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-[#0a7cff] to-[#0b35c8] px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition-all hover:opacity-95"
                  onClick={() => setLang((l) => (l === "bn" ? "en" : "bn"))}
                >
                  <Languages className="h-3.5 w-3.5 opacity-80" />
                  <span>{lang === "bn" ? "বাংলা" : "English"}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Right Panel */}
          <div className="ck-right">
            <h2 style={{ margin: "0 0 14px", fontSize: 18, fontWeight: 800 }}>
              {lang === "bn" ? "পেমেন্ট পদ্ধতি" : "Payment Method"}
            </h2>

            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="ck-tab-btn active">
                <LayoutGrid className="h-4 w-4" />
                {lang === "bn" ? "সব পদ্ধতি" : "All Methods"}
              </button>
              <button type="button" className="ck-tab-btn">
                <Smartphone className="h-4 w-4" />
                {lang === "bn" ? "মোবাইল ব্যাংকিং" : "Mobile Banking"}
              </button>
            </div>

            <div className="ck-method-grid">
              {METHODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  disabled={!channels[m].receiver}
                  style={channels[m].receiver ? undefined : { opacity: 0.4, cursor: "not-allowed" }}
                  className={`ck-method-card ${selectedMethod === m ? "selected" : ""}`}
                  onClick={() => setSelectedMethod(m)}
                >
                  <div className="ck-method-card-top" style={{ padding: "14px 8px", minHeight: 68 }}>
                    <ProviderLogo method={m} size={34} />
                  </div>
                  <div className="ck-method-card-foot">{LABEL[m]} Personal</div>
                </button>
              ))}
            </div>

            <div style={{ marginTop: 22 }}>
              <button
                type="button"
                className="ck-primary-btn"
                disabled={!channels[selectedMethod].receiver}
                onClick={() => setStep("sender")}
              >
                {lang === "bn" ? `${amountText} পেমেন্ট করুন` : `Pay ${amountText}`}
              </button>
            </div>

            <div style={{ textAlign: "center", marginTop: 14 }}>
              <a
                href={returnLink(initial, "cancelled") ?? "#cancel"}
                onClick={(e) => {
                  if (initial.returnUrl) return;
                  e.preventDefault();
                  window.history.back();
                }}
                className="muted small"
                style={{ textDecoration: "underline" }}
              >
                {lang === "bn" ? "বাতিল করে মার্চেন্টে ফিরে যান" : "Cancel and return to merchant"}
              </a>
            </div>
          </div>
        </div>
      </main>
    );
  }

  // Shared Compact Header for Steps 2, 3, 4
  const compactHeader = (backTo: Step) => (
    <>
      <div className="ck-compact-head">
        <div className="row" style={{ gap: 10, flexWrap: "nowrap" }}>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-slate-600"
            onClick={() => setStep(backTo)}
            aria-label="Back"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <SiteAvatar size={34} />
          <div>
            <div className="muted" style={{ fontSize: 11 }}>{lang === "bn" ? "পেমেন্ট গ্রহণকারী" : "Paying to"}</div>
            <div style={{ fontWeight: 700, fontSize: 14, lineHeight: 1.2 }}>{siteName}</div>
          </div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div className="muted" style={{ fontSize: 11 }}>{lang === "bn" ? "মোট দিতে হবে" : "Total"}</div>
          <div style={{ fontWeight: 800, fontSize: 15 }}>{amountText}</div>
        </div>
      </div>
      <div className="ck-provider-bar">
        <ProviderLogo method={selectedMethod} size={24} />
      </div>
    </>
  );

  // ── Step 2: Sender Number Input (Image 2) ──
  if (step === "sender") {
    return (
      <main className="checkout-stage">
        <div className="ck-compact-card">
          {compactHeader("method")}

          <form onSubmit={onSubmitSender} noValidate>
            <div className={`ck-brand-banner ${selectedMethod}`}>
              <div style={{ fontWeight: 700, fontSize: 15, lineHeight: 1.45 }}>
                {lang === "bn"
                  ? `যে ${LABEL[selectedMethod]} নম্বর থেকে টাকা পাঠাবেন, সেই নম্বরটি এখানে লিখুন।`
                  : `Enter the ${LABEL[selectedMethod]} number you will send money from.`}
              </div>
              <input
                className="ck-banner-input mono"
                value={senderNumber}
                onChange={(e) => {
                  setSenderNumber(e.target.value);
                  if (senderErr) setSenderErr(null);
                }}
                placeholder={lang === "bn" ? "যেমন: 01 xxxxxxxxx" : "e.g. 017XXXXXXXX"}
                inputMode="tel"
              />
              {senderErr && (
                <div style={{ marginTop: 8, fontSize: 12.5, fontWeight: 600, background: "rgba(0,0,0,0.22)", padding: "6px 10px", borderRadius: 8 }}>
                  {senderErr}
                </div>
              )}
            </div>

            <div className="row" style={{ padding: "16px 20px", gap: 12 }}>
              <Button
                type="button"
                variant="secondary"
                className="h-11 flex-1 bg-slate-200 text-slate-700 hover:bg-slate-300"
                onClick={() => setStep("method")}
              >
                {lang === "bn" ? "বাতিল" : "Cancel"}
              </Button>
              <Button
                type="submit"
                loading={savingSession}
                className="h-11 flex-1"
              >
                {lang === "bn" ? "জমা দিন" : "Continue"}
              </Button>
            </div>
          </form>
        </div>
      </main>
    );
  }

  // Shared Instruction & Copy Card for Steps 3 & 4
  const sendMoneyDetails = (
    <>
      <div className="ck-hint-box">
        {lang === "bn" ? (
          <>
            <b>{LABEL[selectedMethod]}</b> অ্যাপ খুলুন,{" "}
            <span style={{ color: "#2563eb", fontWeight: 700 }}>Send Money</span> বেছে নিন, তারপর ঠিক{" "}
            <span style={{ color: "#2563eb", fontWeight: 700 }}>{amountText}</span> পাঠান।
          </>
        ) : (
          <>
            Open your <b>{LABEL[selectedMethod]}</b> app, choose{" "}
            <span style={{ color: "#2563eb", fontWeight: 700 }}>Send Money</span>, and send exactly{" "}
            <span style={{ color: "#2563eb", fontWeight: 700 }}>{amountText}</span>.
          </>
        )}
      </div>

      <div className="ck-copy-card">
        <div className="ck-copy-row">
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: "#64748b" }}>
              <span style={{ color: "#2563eb" }}>SEND MONEY</span>{" "}
              {lang === "bn" ? "করুন এই নম্বরে" : "TO THIS NUMBER"}
            </div>
            <div className="mono" style={{ fontSize: 17, fontWeight: 800, marginTop: 2 }}>
              {receiverNumber || "Not configured"}
            </div>
          </div>
          {receiverNumber && (
            <button type="button" className="ck-copy-btn" onClick={() => copy(receiverNumber, "num")}>
              {copied === "num" ? (lang === "bn" ? "কপি হয়েছে ✓" : "Copied ✓") : lang === "bn" ? "কপি" : "Copy"}
            </button>
          )}
        </div>

        <div className="ck-copy-row">
          <div>
            <div style={{ fontSize: 11, fontWeight: 600, color: "#64748b" }}>
              {lang === "bn" ? "ঠিক এই পরিমাণ পাঠান" : "SEND EXACT AMOUNT"}
            </div>
            <div className="mono" style={{ fontSize: 17, fontWeight: 800, color: "#2563eb", marginTop: 2 }}>
              {amountText}
            </div>
          </div>
          <button type="button" className="ck-copy-btn" onClick={() => copy(initial.amount, "amt")}>
            {copied === "amt" ? (lang === "bn" ? "কপি হয়েছে ✓" : "Copied ✓") : lang === "bn" ? "কপি" : "Copy"}
          </button>
        </div>
      </div>

      {qrImage && failedQr !== qrImage && (
        <div style={{ marginTop: 10, textAlign: "center" }}>
          <button
            type="button"
            className="secondary small"
            style={{ border: "none", boxShadow: "none", color: "#2563eb" }}
            onClick={() => setShowQr((v) => !v)}
          >
            {showQr ? (lang === "bn" ? "QR কোড লুকান" : "Hide QR") : lang === "bn" ? "QR কোড দেখুন" : "Show QR Code"}
          </button>
          {showQr && (
            <div className="qr-box" style={{ marginTop: 8 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qrImage} alt={`${LABEL[selectedMethod]} QR`} onError={() => setFailedQr(qrImage)} />
            </div>
          )}
        </div>
      )}
    </>
  );

  // ── Step 3: Send Money & Live Polling (Image 3) ──
  if (step === "send_money") {
    return (
      <main className="checkout-stage">
        <div className="ck-compact-card">
          {compactHeader("sender")}
          <div style={{ padding: "18px 20px 22px" }}>
            {sendMoneyDetails}

            <div className="ck-waiting-pill">
              <span className="row" style={{ gap: 8 }}>
                <span className="pulse" style={{ background: "#2563eb" }} />
                <span>{lang === "bn" ? "আপনার পেমেন্টের জন্য অপেক্ষা করছি..." : "Waiting for your payment..."}</span>
              </span>
              <span className="muted small" style={{ color: "#64748b" }} suppressHydrationWarning>
                {fmtCountdown(remaining)} {lang === "bn" ? "বাকি" : "left"}
              </span>
            </div>

            <div style={{ textAlign: "center", marginTop: 14, fontSize: 12.5, color: "#64748b", lineHeight: 1.7 }}>
              <div>
                {lang === "bn"
                  ? "অনুগ্রহ করে অপেক্ষা করুন। পেমেন্ট স্বয়ংক্রিয়ভাবে ভেরিফাই হবে।"
                  : "Please wait. Payment will be verified automatically."}
              </div>
              <div>
                {lang === "bn" ? "ভেরিফাই হতে বেশি সময় নিচ্ছে?" : "Taking too long?"}{" "}
                <a
                  href="#verify"
                  onClick={(e) => {
                    e.preventDefault();
                    setStep("trx_verify");
                  }}
                  style={{ color: "#2563eb", fontWeight: 600, textDecoration: "underline" }}
                >
                  {lang === "bn"
                    ? `${LABEL[selectedMethod]} Transaction ID সাবমিট করুন`
                    : `Submit ${LABEL[selectedMethod]} Transaction ID`}
                </a>
              </div>
            </div>
          </div>
        </div>
      </main>
    );
  }

  // ── Step 4: Quick Verify with Transaction ID (Image 4) ──
  return (
    <main className="checkout-stage">
      <div className="ck-compact-card">
        {compactHeader("send_money")}
        <div style={{ padding: "18px 20px 22px" }}>
          {sendMoneyDetails}

          <form onSubmit={onVerify} style={{ marginTop: 16 }} noValidate>
            <Label htmlFor="trx-id-input" className="mb-1.5 block text-[13.5px] font-bold">
              {lang === "bn" ? "ট্রানজেকশন আইডি দিন" : "Enter Transaction ID"}{" "}
              <span className="text-red-600">*</span>
            </Label>
            <Input
              id="trx-id-input"
              value={trxInput}
              onChange={(e) => {
                setTrxInput(e.target.value.toUpperCase());
                if (trxFieldErr) setTrxFieldErr(null);
              }}
              placeholder={lang === "bn" ? "যেমন: 8N70O2M4RB" : "e.g. 8N70O2M4RB"}
              className={`mono h-11 rounded-xl px-3.5 ${trxFieldErr ? "input-invalid" : "border-blue-400 focus-visible:ring-blue-500"}`}
              maxLength={20}
              autoComplete="off"
            />
            {trxFieldErr && <div className="field-error">{trxFieldErr}</div>}

            <Button
              type="submit"
              className="mt-3 h-11 w-full rounded-xl text-[15px] font-bold"
              loading={verifying}
            >
              {verifying
                ? lang === "bn"
                  ? "যাচাই করা হচ্ছে..."
                  : "Verifying..."
                : lang === "bn"
                  ? "জমা দিন"
                  : "Submit"}
            </Button>
          </form>

          <div style={{ textAlign: "center", marginTop: 14, fontSize: 12.5, color: "#64748b" }}>
            {lang === "bn" ? "স্বয়ংক্রিয় যাচাইয়ের জন্য অপেক্ষা করবেন?" : "Wait for automatic verification?"}{" "}
            <a
              href="#back"
              onClick={(e) => {
                e.preventDefault();
                setStep("send_money");
              }}
              style={{ color: "#2563eb", fontWeight: 600, textDecoration: "underline" }}
            >
              {lang === "bn" ? "ফিরে যান" : "Go back"}
            </a>
          </div>
        </div>
      </div>
    </main>
  );
}
