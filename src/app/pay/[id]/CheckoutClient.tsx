"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, ArrowLeft, Check, Clock, Copy, Languages, QrCode, Smartphone, TimerOff } from "lucide-react";
import { toast } from "sonner";
import { ProviderLogo } from "@/components/ProviderLogo";
import { SupportLinks } from "@/components/SupportLinks";
import type { CheckoutBrand } from "@/lib/payments/brand";
import { isValidBdNumber, normalizeBdNumber, type MfsMethod } from "@/lib/payments/parser";
import type { PaymentDTO } from "@/lib/payments/serialize";
import type { PaymentStatusEvent } from "@/lib/realtime/bus";
import { verifyPaymentSchema } from "@/lib/payments/validation";
import { fmtDigits, toEnglishDigits } from "@/lib/utils";

const LABEL: Record<"bn" | "en", Record<MfsMethod, string>> = {
  bn: { bkash: "বিকাশ", nagad: "নগদ", rocket: "রকেট" },
  en: { bkash: "bKash", nagad: "Nagad", rocket: "Rocket" },
};
const TRX_EXAMPLE: Record<MfsMethod, string> = { bkash: "8N70A2M4RB", nagad: "7ABC12D3", rocket: "1234567890" };
const METHODS: MfsMethod[] = ["bkash", "rocket", "nagad"];
const EXPIRY_RETRY_MS = 5000;
const RETURN_AFTER_S = 5;

const VERIFY_ERROR_BN: Record<string, string> = {
  TRX_NOT_FOUND: "এই আইডির SMS এখনো আমাদের কাছে আসেনি। একটু পর আবার চেষ্টা করুন।",
  TRX_ALREADY_USED: "এই ট্রানজেকশন আইডি আগেই অন্য অর্ডারে ব্যবহার হয়েছে।",
  AMOUNT_MISMATCH: "এই লেনদেনের টাকার পরিমাণ অর্ডারের সাথে মেলেনি। সাপোর্টে যোগাযোগ করুন।",
  METHOD_MISMATCH: "এই আইডিটি অন্য মাধ্যমের লেনদেনের। সঠিক মাধ্যম বেছে নিন।",
  SENDER_MISMATCH: "আপনার দেওয়া নম্বর থেকে এই টাকা পাঠানো হয়নি। আগের ধাপে গিয়ে নম্বরটি ঠিক করুন।",
  TRX_TOO_OLD: "এই লেনদেনটি অনেক পুরোনো। সাপোর্টে যোগাযোগ করুন।",
  RATE_LIMITED: "অনেকবার চেষ্টা করা হয়েছে। এক মিনিট পর আবার চেষ্টা করুন।",
};

type Status = PaymentDTO["status"];
type Step = "method" | "sender" | "send_money" | "trx_verify";
type Lang = "bn" | "en";

/** Says what is wrong with the typed number, not just that it is wrong. */
function senderProblem(value: string, lang: Lang): string {
  const n = value.replace(/\D/g, "").length;
  if (n === 0) return lang === "bn" ? "আপনার মোবাইল নম্বরটি লিখুন।" : "Type your mobile number.";
  if (n !== 11) {
    return lang === "bn"
      ? `আপনি ${fmtDigits(n, lang)}টি সংখ্যা লিখেছেন, মোট ১১টি লাগবে।`
      : `You typed ${n} digits. It must have 11.`;
  }
  return lang === "bn" ? "নম্বরটির শুরু ০১৩ থেকে ০১৯-এর মধ্যে হতে হবে।" : "It must start with 013 to 019.";
}

/** Receiver number ("" = not set up) and QR image for each provider. */
export type PayChannels = Record<MfsMethod, { receiver: string; qr: string | null }>;

interface Props {
  initial: PaymentDTO;
  channels: PayChannels;
  brand: CheckoutBrand;
  /** The shop asked for its dark look with ?theme=dark. */
  dark: boolean;
  /** From ?lang=en; the customer can still switch on the page. */
  initialLang: Lang;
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

const two = (n: number) => String(n).padStart(2, "0");

function fmtCountdown(ms: number, lang: Lang) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  return fmtDigits(h > 0 ? `${h}:${two(m)}:${two(s % 60)}` : `${two(m)}:${two(s % 60)}`, lang);
}

const MONTHS: Record<Lang, string[]> = {
  bn: ["জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
};

/** Bangladesh time (UTC+6, no DST). Built by hand because server and browser locale data can differ. */
function fmtDateTime(iso: string, lang: Lang) {
  const d = new Date(new Date(iso).getTime() + 6 * 3600_000);
  const h = d.getUTCHours();
  const time = `${h % 12 || 12}:${two(d.getUTCMinutes())} ${h < 12 ? "AM" : "PM"}`;
  return fmtDigits(`${d.getUTCDate()} ${MONTHS[lang][d.getUTCMonth()]} ${d.getUTCFullYear()}, ${time}`, lang);
}

function ErrorBox({ title, text, tone = "error" }: { title: string; text: string; tone?: "error" | "wait" }) {
  return (
    <div className={`ck-error ${tone}`} role="alert">
      {tone === "wait" ? <Clock size={20} /> : <AlertCircle size={20} />}
      <div>
        <b>{title}</b>
        <div>{text}</div>
      </div>
    </div>
  );
}

function SiteLogo({ brand, size }: { brand: CheckoutBrand; size: number }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className="ck-letter" style={{ width: size, height: size, fontSize: Math.round(size * 0.44) }}>
        {brand.name.slice(0, 1).toUpperCase()}
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={brand.logoUrl}
      alt={brand.name}
      className="ck-site-logo"
      style={{ height: size, minWidth: size, maxWidth: size * 2.4 }}
      onError={() => setFailed(true)}
    />
  );
}

export default function CheckoutClient({ initial, channels, brand, dark, initialLang }: Props) {
  const [lang, setLang] = useState<Lang>(initialLang);
  const [step, setStep] = useState<Step>("method");
  // The merchant may leave the method out when creating the payment: then the customer picks it here.
  const [selectedMethod, setSelectedMethod] = useState<MfsMethod>(() =>
    initial.method && channels[initial.method].receiver
      ? initial.method
      : (METHODS.find((m) => channels[m].receiver) ?? initial.method ?? METHODS[0]),
  );
  const [senderNumber, setSenderNumber] = useState(initial.senderNumber || "");
  const [receiverNumber, setReceiverNumber] = useState(initial.method ? channels[initial.method].receiver : null);
  const [showQr, setShowQr] = useState(false);

  const [status, setStatus] = useState<Status>(initial.status);
  const [trxId, setTrxId] = useState<string | null>(initial.trxId);
  const [paidAt, setPaidAt] = useState<string | null>(initial.paidAt);
  const [remaining, setRemaining] = useState(() => new Date(initial.expiresAt).getTime() - Date.now());
  const [clockOffset, setClockOffset] = useState(0);
  const [copied, setCopied] = useState<string | null>(null);
  const [failedQr, setFailedQr] = useState<string | null>(null);
  const [expiresAtMs, setExpiresAtMs] = useState(() => new Date(initial.expiresAt).getTime());

  const [senderErr, setSenderErr] = useState(false);
  const [savingSession, setSavingSession] = useState(false);

  const [trxInput, setTrxInput] = useState("");
  const [trxError, setTrxError] = useState<{ text: string; wait?: boolean } | null>(null);
  const [verifying, setVerifying] = useState(false);

  // The server may hand out a different wallet than at page load; only show a QR that matches it.
  const qrImage = channels[selectedMethod].receiver === receiverNumber ? channels[selectedMethod].qr : null;
  const inFlight = useRef(false);
  // "10.00" → "10", but "10.50" stays: the customer must send exactly what is owed.
  const amountToCopy = initial.amount.replace(/\.00$/, "");
  const amountText = `${amountToCopy} BDT`;
  const siteName = brand.name;
  const t = (bn: string, en: string) => (lang === "bn" ? bn : en);
  const label = LABEL[lang][selectedMethod];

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
    const sender = normalizeBdNumber(senderNumber);
    if (!sender || !isValidBdNumber(sender)) {
      setSenderErr(true);
      return;
    }
    setSenderErr(false);
    setSavingSession(true);
    try {
      const res = await fetch(`/api/payments/${initial.id}/session`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          method: selectedMethod,
          senderNumber: sender,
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
      setTrxError({
        text: t(
          "ট্রানজেকশন আইডিতে শুধু ইংরেজি অক্ষর ও সংখ্যা থাকে, মোট ৬ থেকে ২০টি। এখানে টাকার পরিমাণ লিখবেন না।",
          "A Transaction ID has 6 to 20 letters and digits only. Do not type the amount here.",
        ),
      });
      return;
    }
    setTrxError(null);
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
        setTrxError({ text: (lang === "bn" && VERIFY_ERROR_BN[data.code]) || text, wait: data.code === "TRX_NOT_FOUND" });
        if (data.code === "PAYMENT_EXPIRED" || data.code === "ALREADY_PAID") refresh();
      }
    } catch {
      toast.error(lang === "bn" ? "নেটওয়ার্ক সমস্যা হয়েছে। আবার চেষ্টা করুন।" : "Network error. Please try again.");
    } finally {
      setVerifying(false);
    }
  }

  const theme = `checkout-stage ck-theme-${selectedMethod}${dark ? " ck-dark" : ""}`;
  const support = <SupportLinks contacts={brand.contacts} lang={lang} />;

  const summary = (rows: [string, React.ReactNode][]) => (
    <dl className="ck-summary">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );

  const timer = (
    <div className="ck-timer">
      <Clock size={14} />
      <span suppressHydrationWarning>
        {t(`সময় বাকি ${fmtCountdown(remaining, lang)}`, `${fmtCountdown(remaining, lang)} left`)}
      </span>
    </div>
  );

  // ── Paid ──
  if (status === "paid") {
    return (
      <main className={theme}>
        <div className="ck-compact-card ck-result">
          <div className="ck-result-head ok">
            <div className="ck-success-icon">
              <Check size={44} strokeWidth={3} />
            </div>
            <h1>{t("পেমেন্ট সফল হয়েছে!", "Payment successful!")}</h1>
            <p>{t("ধন্যবাদ! আপনার টাকা আমরা পেয়েছি।", "Thank you! We have received your money.")}</p>
            <div className="ck-result-amount">{amountText}</div>
          </div>
          <div className="ck-body">
            {summary([
              [
                t("মার্চেন্ট", "Merchant"),
                <span key="merchant" className="ck-inline">
                  <SiteLogo brand={brand} size={24} />
                  {siteName}
                </span>,
              ],
              [t("অর্ডার আইডি", "Order ID"), initial.orderId],
              [
                t("ট্রানজেকশন আইডি", "Transaction ID"),
                <button key="trx" type="button" className="ck-inline ck-copy-inline" onClick={() => copy(trxId ?? "", "trx")}>
                  {trxId}
                  {copied === "trx" ? <Check size={15} /> : <Copy size={15} />}
                </button>,
              ],
              [t("সময়", "Time"), paidAt ? fmtDateTime(paidAt, lang) : "—"],
            ])}
            {paidUrl && (
              <a href={paidUrl} className="ck-primary-btn">
                {autoReturn && returnIn > 0 ? `${returnLabel} (${fmtDigits(returnIn, lang)})` : returnLabel}
              </a>
            )}
          </div>
        </div>
        {support}
      </main>
    );
  }

  // ── Expired ──
  if (status === "expired") {
    return (
      <main className={theme}>
        <div className="ck-compact-card ck-result">
          <div className="ck-result-head expired">
            <div className="ck-success-icon">
              <TimerOff size={38} strokeWidth={2.2} />
            </div>
            <h1>{t("পেমেন্টের সময় শেষ", "Payment time is over")}</h1>
            <p>
              {t(
                "এখন আর টাকা পাঠাবেন না। আগেই পাঠিয়ে থাকলে ট্রানজেকশন আইডিসহ সাপোর্টে যোগাযোগ করুন।",
                "Please do not send money now. If you already did, contact support with your Transaction ID.",
              )}
            </p>
          </div>
          <div className="ck-body">
            {summary([
              [t("মার্চেন্ট", "Merchant"), siteName],
              [t("অর্ডার আইডি", "Order ID"), initial.orderId],
              [t("পরিমাণ", "Amount"), amountText],
            ])}
            {initial.returnUrl && (
              <a href={returnLink(initial, "expired")!} className="ck-primary-btn">
                {returnLabel}
              </a>
            )}
          </div>
        </div>
        {support}
      </main>
    );
  }

  // ── Step 1: choose a method ──
  if (step === "method") {
    return (
      <main className={theme}>
        <div className="ck-split-card">
          <div className="ck-left">
            <div>
              <div className="ck-merchant">
                <SiteLogo brand={brand} size={46} />
                <div>
                  <span>{t("পেমেন্ট গ্রহণকারী", "Paying to")}</span>
                  <b>{siteName}</b>
                </div>
              </div>

              <div className="ck-total">
                <span>{t("মোট দিতে হবে", "Total to pay")}</span>
                <strong>{amountText}</strong>
                {timer}
              </div>

              {summary([
                [t("অর্ডার আইডি", "Order ID"), initial.orderId],
                ...(initial.customerName ? [[t("নাম", "Name"), initial.customerName] as [string, string]] : []),
                ...(senderNumber ? [[t("আপনার নম্বর", "Your number"), senderNumber] as [string, string]] : []),
              ])}
            </div>

            {support}
          </div>

          <div className="ck-right">
            <button type="button" className="ck-lang" onClick={() => setLang((l) => (l === "bn" ? "en" : "bn"))}>
              <Languages size={15} />
              {lang === "bn" ? "English" : "বাংলা"}
            </button>
            <h2>{t("পেমেন্ট পদ্ধতি", "Payment method")}</h2>
            <p className="ck-sub">{t("যেটা দিয়ে টাকা পাঠাবেন সেটা বেছে নিন।", "Choose how you will send the money.")}</p>

            <div className="ck-method-grid">
              {METHODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  disabled={!channels[m].receiver}
                  aria-pressed={selectedMethod === m}
                  className={`ck-method-card ck-theme-${m} ${selectedMethod === m ? "selected" : ""}`}
                  onClick={() => setSelectedMethod(m)}
                >
                  {selectedMethod === m && (
                    <span className="ck-method-check">
                      <Check size={13} strokeWidth={3.5} />
                    </span>
                  )}
                  <span className="ck-method-logo">
                    <ProviderLogo method={m} size={44} />
                  </span>
                  <span className="ck-method-name">{channels[m].receiver ? LABEL[lang][m] : t("বন্ধ আছে", "Unavailable")}</span>
                </button>
              ))}
            </div>

            <button
              type="button"
              className="ck-primary-btn"
              disabled={!channels[selectedMethod].receiver}
              onClick={() => setStep("sender")}
            >
              {t(`${amountText} পেমেন্ট করুন`, `Pay ${amountText}`)}
            </button>

            <a
              href={returnLink(initial, "cancelled") ?? "#cancel"}
              onClick={(e) => {
                if (initial.returnUrl) return;
                e.preventDefault();
                window.history.back();
              }}
              className="ck-cancel"
            >
              {t("বাতিল করে ফিরে যান", "Cancel and go back")}
            </a>
          </div>
        </div>
      </main>
    );
  }

  const header = (backTo: Step) => (
    <div className="ck-compact-head">
      <button type="button" className="ck-back" onClick={() => setStep(backTo)} aria-label={t("পেছনে যান", "Back")}>
        <ArrowLeft size={18} />
      </button>
      <SiteLogo brand={brand} size={38} />
      <div className="ck-head-name">
        <span>{t("পেমেন্ট গ্রহণকারী", "Paying to")}</span>
        <b>{siteName}</b>
      </div>
      <div className="ck-head-amount">
        <span>{t("মোট দিতে হবে", "Total")}</span>
        <b>{amountText}</b>
      </div>
    </div>
  );

  // ── Step 2: the customer's own number ──
  if (step === "sender") {
    return (
      <main className={theme}>
        <div className="ck-compact-card">
          {header("method")}
          <form onSubmit={onSubmitSender} noValidate>
            <div className="ck-banner">
              <div className="ck-logo-tile">
                <ProviderLogo method={selectedMethod} size={34} />
              </div>
              <label htmlFor="sender-input">{t(`আপনার ${label} নম্বর লিখুন`, `Enter your ${label} number`)}</label>
              <p>{t("যে নম্বর থেকে টাকা পাঠাবেন, ঠিক সেই নম্বরটি দিন।", "Use the exact number you will send the money from.")}</p>
              <div className={`ck-number ${senderErr ? "invalid" : ""}`}>
                <Smartphone size={20} />
                <input
                  id="sender-input"
                  value={senderNumber}
                  onChange={(e) => {
                    setSenderNumber(toEnglishDigits(e.target.value));
                    setSenderErr(false);
                  }}
                  placeholder="01XXXXXXXXX"
                  inputMode="tel"
                  autoComplete="tel-national"
                  maxLength={20}
                  aria-invalid={senderErr}
                />
              </div>
              {senderErr && (
                <ErrorBox title={t("নম্বরটি ঠিক নেই", "This number is not right")} text={senderProblem(senderNumber, lang)} />
              )}
            </div>
            <div className="ck-body">
              <button type="submit" className="ck-primary-btn" disabled={savingSession}>
                {savingSession ? t("অপেক্ষা করুন…", "Please wait…") : t("পরের ধাপে যান", "Continue")}
              </button>
              <button type="button" className="ck-cancel" onClick={() => setStep("method")}>
                {t("অন্য মাধ্যম বেছে নিন", "Choose another method")}
              </button>
            </div>
          </form>
        </div>
        {support}
      </main>
    );
  }

  const providerStrip = (
    <div className="ck-strip">
      <div className="ck-logo-tile small">
        <ProviderLogo method={selectedMethod} size={24} />
      </div>
      {timer}
    </div>
  );

  // ── Step 3: send the money; the page waits for the SMS ──
  if (step === "send_money") {
    const copyButton = (text: string, key: string) => (
      <button type="button" className={`ck-copy-btn ${copied === key ? "done" : ""}`} onClick={() => copy(text, key)}>
        {copied === key ? <Check size={15} strokeWidth={3} /> : <Copy size={15} />}
        {copied === key ? t("কপি হয়েছে", "Copied") : t("কপি", "Copy")}
      </button>
    );
    const steps = [
      <div key="app">
        {t(`${label} অ্যাপ খুলে `, `Open the ${label} app and choose `)}
        <b>Send Money</b>
        {t(" বেছে নিন", "")}
      </div>,
      <div key="number" className="ck-copy-row">
        <div>
          <span>{t("এই নম্বরে পাঠান", "Send to this number")}</span>
          <strong>{receiverNumber || t("নম্বর যোগ করা হয়নি", "Not configured")}</strong>
        </div>
        {receiverNumber && copyButton(receiverNumber, "num")}
      </div>,
      <div key="amount" className="ck-copy-row">
        <div>
          <span>{t("ঠিক এই পরিমাণ পাঠান", "Send exactly this amount")}</span>
          <strong>{amountText}</strong>
        </div>
        {copyButton(amountToCopy, "amt")}
      </div>,
    ];
    return (
      <main className={theme}>
        <div className="ck-compact-card">
          {header("sender")}
          {providerStrip}
          <div className="ck-body">
            <ol className="ck-steps">
              {steps.map((content, i) => (
                <li key={i}>
                  <span className="ck-step-no">{fmtDigits(i + 1, lang)}</span>
                  {content}
                </li>
              ))}
            </ol>

            {qrImage && failedQr !== qrImage && (
              <div className="ck-qr">
                <button type="button" className="ck-link" onClick={() => setShowQr((v) => !v)}>
                  <QrCode size={16} />
                  {showQr ? t("QR কোড লুকান", "Hide QR code") : t("QR কোড দেখুন", "Show QR code")}
                </button>
                {showQr && (
                  <div className="qr-box">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={qrImage} alt={`${label} QR`} onError={() => setFailedQr(qrImage)} />
                  </div>
                )}
              </div>
            )}

            <div className="ck-waiting" role="status">
              <span className="ck-spinner" />
              <div>
                <b>{t("আপনার পেমেন্টের অপেক্ষায় আছি", "Waiting for your payment")}</b>
                <span>{t("টাকা পাঠালে এই পেজ নিজে থেকেই আপডেট হবে।", "This page updates by itself once you send it.")}</span>
              </div>
            </div>

            <div className="ck-alt">
              {t("টাকা পাঠিয়েছেন, কিন্তু আপডেট হচ্ছে না?", "Sent the money but nothing happens?")}
              <button type="button" className="ck-link" onClick={() => setStep("trx_verify")}>
                {t("ট্রানজেকশন আইডি দিন", "Enter Transaction ID")}
              </button>
            </div>
          </div>
        </div>
        {support}
      </main>
    );
  }

  // ── Step 4: verify with the Transaction ID ──
  return (
    <main className={theme}>
      <div className="ck-compact-card">
        {header("send_money")}
        {providerStrip}
        <form className="ck-body" onSubmit={onVerify} noValidate>
          <label htmlFor="trx-id-input" className="ck-form-title">
            {t("ট্রানজেকশন আইডি দিন", "Enter the Transaction ID")}
          </label>
          <p className="ck-sub">
            {t(
              `টাকা পাঠানোর পর ${label} থেকে যে SMS পেয়েছেন, তাতে TrxID বা TxnID লেখার পাশে আইডিটি আছে।`,
              `You will find it next to TrxID or TxnID in the SMS ${label} sent you after the transfer.`,
            )}
          </p>
          <input
            id="trx-id-input"
            className={`ck-trx ${trxError && !trxError.wait ? "invalid" : ""}`}
            value={trxInput}
            onChange={(e) => {
              setTrxInput(e.target.value.toUpperCase());
              setTrxError(null);
            }}
            placeholder={t(`যেমন: ${TRX_EXAMPLE[selectedMethod]}`, `e.g. ${TRX_EXAMPLE[selectedMethod]}`)}
            maxLength={20}
            autoComplete="off"
            aria-invalid={!!trxError && !trxError.wait}
          />
          {trxError && (
            <ErrorBox
              tone={trxError.wait ? "wait" : "error"}
              title={trxError.wait ? t("এখনো পাওয়া যায়নি", "Not found yet") : t("যাচাই করা যায়নি", "Could not verify")}
              text={trxError.text}
            />
          )}
          {summary([
            [t("যে নম্বরে পাঠিয়েছেন", "Sent to"), receiverNumber],
            [t("পরিমাণ", "Amount"), amountText],
          ])}
          <button type="submit" className="ck-primary-btn" disabled={verifying}>
            {verifying ? t("যাচাই করা হচ্ছে…", "Verifying…") : t("যাচাই করুন", "Verify")}
          </button>
          <button type="button" className="ck-cancel" onClick={() => setStep("send_money")}>
            {t("এখনো টাকা পাঠাইনি, ফিরে যান", "I have not sent it yet, go back")}
          </button>
        </form>
      </div>
      {support}
    </main>
  );
}
