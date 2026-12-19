"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Activity,
  BarChart3,
  Bell,
  Check,
  ChevronDown,
  Clock,
  Code2,
  Copy,
  CreditCard,
  ExternalLink,
  Eye,
  KeyRound,
  Languages,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Monitor,
  Moon,
  Pencil,
  Plus,
  ReceiptText,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Trash2,
  User,
  Wallet,
  CheckCheck,
} from "lucide-react";
import { CONTACT_LABEL, ContactIcon } from "@/components/SupportLinks";
import { ProviderLogo, ProviderPill } from "@/components/ProviderLogo";
import { DashboardDatePicker, type DashPeriod } from "@/components/admin/DashboardDatePicker";
import { BrandSettingsCard } from "@/components/admin/BrandSettingsCard";
import { PaymentDetailsModal } from "@/components/admin/PaymentDetailsModal";
import { PaymentSite } from "@/components/admin/PaymentSite";
import { SearchInput } from "@/components/admin/SearchInput";
import { SiteKeysModal } from "@/components/admin/SiteKeysModal";
import { SmsDetailsModal } from "@/components/admin/SmsDetailsModal";
import { SupportContactsField, contactProblem } from "@/components/admin/SupportContactsField";
import { TestOrderButton } from "@/components/admin/TestOrderButton";
import { WalletQrCell } from "@/components/admin/WalletQrCell";
import { NotificationsSection } from "@/components/admin/NotificationsSection";
import { SectionScaffold, StatGlowGrid, type StatCardItem } from "@/components/admin/SectionScaffold";
import { cn, fmtDigits } from "@/lib/utils";
import { AppModal, ConfirmModal } from "@/components/ui/app-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton, SkeletonText, TableSkeletonRows } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { bdDate, type DashRow } from "@/lib/payments/dashboard";
import type { PaymentDTO, SmsLogDTO, WalletDTO, WebsiteDTO } from "@/lib/payments/serialize";
import {
  createWalletSchema,
  createWebsiteSchema,
  extractFieldErrors,
  type SupportContact,
  updateSettingsSchema,
  updateWebsiteSchema,
} from "@/lib/payments/validation";

type Method = "bkash" | "nagad" | "rocket";
export type AdminTab = "dashboard" | "websites" | "wallets" | "transactions" | "sms" | "settings" | "notifications";
type Tab = AdminTab;

const PAGE_SIZE = 10;
/** Rows of one page. Shows the last page when the list got shorter than the page the admin was on. */
function pageSlice<T>(rows: T[], page: number): T[] {
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / PAGE_SIZE)));
  return rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
}
const METHODS: Method[] = ["bkash", "nagad", "rocket"];
const LABEL: Record<Method, string> = { bkash: "bKash", nagad: "Nagad", rocket: "Rocket" };
const LABEL_BN: Record<Method, string> = { bkash: "বিকাশ", nagad: "নগদ", rocket: "রকেট" };

interface DashboardStats {
  totalPaidVolume: string;
  totalPaidCount: number;
  todayPaidVolume: string;
  todayPaidCount: number;
  methodBreakdown: Record<Method, { amount: string; count: number }>;
}

interface DashboardData {
  period: DashPeriod;
  rows: DashRow[];
  smsCounts: Record<string, number>;
  recentPayments: PaymentDTO[];
  recentSms: SmsLogDTO[];
}

const EMPTY_DASHBOARD: DashboardData = { period: "month", rows: [], smsCounts: {}, recentPayments: [], recentSms: [] };

const EMPTY_STATS: DashboardStats = {
  totalPaidVolume: "0.00",
  totalPaidCount: 0,
  todayPaidVolume: "0.00",
  todayPaidCount: 0,
  methodBreakdown: {
    bkash: { amount: "0.00", count: 0 },
    nagad: { amount: "0.00", count: 0 },
    rocket: { amount: "0.00", count: 0 },
  },
};

const short = (id: string | null) => (id ? `${id.slice(0, 6)}…${id.slice(-4)}` : "—");
const fmtTime = (iso: string | null, lang: "en" | "bn") =>
  iso
    ? new Date(iso).toLocaleString(lang === "bn" ? "bn-BD" : "en-US", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";

function statusBadgeVariant(status: string): "success" | "warning" | "destructive" | "outline" {
  const s = status.toUpperCase();
  if (s === "PAID" || s === "MATCHED") return "success";
  if (s === "PENDING" || s === "PARSED") return "warning";
  if (s === "REJECTED") return "destructive";
  return "outline";
}

async function sendJson(url: string, body: unknown, method: "POST" | "PUT" | "PATCH" | "DELETE" = "POST") {
  const res = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: method === "DELETE" ? undefined : JSON.stringify(body),
  });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* ignore */
  }
  return { httpStatus: res.status, data };
}

const INTEGRATION_SAMPLE = `POST /api/payments/create
Headers:
  Content-Type: application/json
  x-api-key: <YOUR_COPIED_API_KEY>

Body:
{
  "orderId": "ORD-1001",
  "amount": 500,
  "method": "bkash",
  "senderNumber": "01712345678",
  "customerName": "Novelo",
  "returnUrl": "https://your-site.com/orders/ORD-1001",
  "theme": "dark",
  "lang": "bn"
}

────────────────────────────────────
Webhook (Node.js): check every call

import { createHmac, timingSafeEqual } from "node:crypto";

// rawBody = the request body exactly as received
const expected = createHmac("sha256", WEBHOOK_SECRET)
  .update(req.headers["x-timestamp"] + "." + rawBody)
  .digest();
const got = Buffer.from(req.headers["x-signature"] ?? "", "hex");
const age = Math.abs(Date.now() / 1000 - Number(req.headers["x-timestamp"]));

if (got.length !== 32 || !timingSafeEqual(got, expected) || !(age < 300)) {
  return res.status(401).end();
}
const { orderId, amount } = JSON.parse(rawBody);
// Compare amount with your order total, then mark the order paid.
// The same order can arrive twice. Answer with status 200.`;

const EMPTY_SITE = { name: "", domain: "", logoUrl: "", supportContacts: [] as SupportContact[], webhookUrl: "" };

const ROUTE_FOR: Record<Tab, string> = {
  dashboard: "/admin/dashboard",
  websites: "/admin/api-keys",
  wallets: "/admin/wallets",
  transactions: "/admin/payments",
  sms: "/admin/sms-logs",
  settings: "/admin/settings",
  notifications: "/admin/notifications",
};

const PATH_TO_TAB: Record<string, Tab> = {
  "/admin": "dashboard",
  "/admin/dashboard": "dashboard",
  "/admin/api-keys": "websites",
  "/admin/wallets": "wallets",
  "/admin/payments": "transactions",
  "/admin/sms-logs": "sms",
  "/admin/settings": "settings",
  "/admin/notifications": "notifications",
};

type NotifType = "payment" | "sms" | "wallet" | "website" | "settings";

interface AdminNotificationItem {
  id: string;
  type: NotifType;
  titleEn: string;
  titleBn: string;
  bodyEn: string;
  bodyBn: string;
  href: string;
  at: number;
  seen: boolean;
}

/** The bell shows this many at first and loads this many more each time its list is scrolled to the end. */
const NOTIF_PAGE = 10;

const DEFAULT_NOTIF_TEXT: Record<NotifType, { titleEn: string; titleBn: string; bodyEn: string; bodyBn: string; href: string }> = {
  payment: {
    titleEn: "Payment Updated",
    titleBn: "পেমেন্ট আপডেট হয়েছে",
    bodyEn: "A payment session status changed.",
    bodyBn: "একটি পেমেন্ট সেশনের অবস্থা পরিবর্তিত হয়েছে।",
    href: "/admin/payments",
  },
  sms: {
    titleEn: "New SMS Event",
    titleBn: "নতুন এসএমএস এসেছে",
    bodyEn: "An incoming SMS was logged.",
    bodyBn: "একটি নতুন এসএমএস লগ হয়েছে।",
    href: "/admin/sms-logs",
  },
  wallet: {
    titleEn: "Wallet Updated",
    titleBn: "ওয়ালেট আপডেট হয়েছে",
    bodyEn: "Receiver wallet configuration changed.",
    bodyBn: "রিসিভার নম্বর কনফিগারেশন আপডেট হয়েছে।",
    href: "/admin/wallets",
  },
  website: {
    titleEn: "API Key / Brand Updated",
    titleBn: "এপিআই কী / ব্র্যান্ড আপডেট",
    bodyEn: "Merchant API key or brand changed.",
    bodyBn: "মার্চেন্ট এপিআই কী বা ব্র্যান্ড আপডেট হয়েছে।",
    href: "/admin/api-keys",
  },
  settings: {
    titleEn: "Settings Updated",
    titleBn: "সেটিংস আপডেট হয়েছে",
    bodyEn: "System payment settings saved.",
    bodyBn: "সিস্টেম পেমেন্ট সেটিংস সেভ করা হয়েছে।",
    href: "/admin/settings",
  },
};

function playNotificationSound() {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(880, now);
    osc1.frequency.exponentialRampToValueAtTime(1174.66, now + 0.11);
    gain1.gain.setValueAtTime(0.001, now);
    gain1.gain.exponentialRampToValueAtTime(0.14, now + 0.02);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.3);
    osc1.onended = () => {
      ctx.close().catch(() => undefined);
    };
  } catch {
    /* ignore autoplay restrictions */
  }
}

export default function AdminConsole({
  children,
  activeTab = "dashboard",
  initialLang = "en",
}: {
  children?: React.ReactNode;
  activeTab?: Tab;
  initialLang?: "en" | "bn";
}) {
  const router = useRouter();
  const pathname = usePathname();
  const isLogin = pathname === "/admin/login";
  const resolvedTab = (pathname && PATH_TO_TAB[pathname]) || activeTab;
  const [tab, setTab] = useState<Tab>(resolvedTab);
  const [lang, setLang] = useState<"en" | "bn">(initialLang);
  const [theme, setTheme] = useState<"system" | "light" | "dark">("system");
  const [systemDark, setSystemDark] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<AdminNotificationItem[]>([]);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | "unsupported">("default");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const notifRef = useRef<HTMLDivElement | null>(null);
  const themeRef = useRef<HTMLDivElement | null>(null);
  const profileRef = useRef<HTMLDivElement | null>(null);
  const resolvedTheme: "light" | "dark" = theme === "system" ? (systemDark ? "dark" : "light") : theme;
  const langRef = useRef(lang);
  langRef.current = lang;
  /** Unread in the database (the bell's list holds only what has been loaded). */
  const [unreadCount, setUnreadCount] = useState(0);
  /** Bumped when notifications arrive or are read, so the notifications page reloads. */
  const [notifVersion, setNotifVersion] = useState(0);

  async function requestSystemNotif() {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setNotifPermission("unsupported");
      return;
    }
    try {
      const res = await Notification.requestPermission();
      setNotifPermission(res);
      if (res === "granted") {
        toast.success(lang === "bn" ? "সিস্টেম নোটিফিকেশন চালু হয়েছে।" : "System notifications enabled.");
      } else if (res === "denied") {
        toast.error(lang === "bn" ? "ব্রাউজার থেকে নোটিফিকেশন ব্লক করা আছে।" : "Notifications blocked in browser.");
      }
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    setTab(resolvedTab);
  }, [resolvedTab]);

  // ── modals ──
  const [siteModalOpen, setSiteModalOpen] = useState(false);
  /** Set while the API key dialog edits an existing website instead of adding one. */
  const [editingSite, setEditingSite] = useState<WebsiteDTO | null>(null);
  const [keysSite, setKeysSite] = useState<WebsiteDTO | null>(null);
  const [docsModalOpen, setDocsModalOpen] = useState(false);
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [editingWallet, setEditingWallet] = useState<WalletDTO | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: "website"; item: WebsiteDTO }
    | { kind: "wallet"; item: WalletDTO }
    | null
  >(null);
  const [deleting, setDeleting] = useState(false);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [viewSms, setViewSms] = useState<SmsLogDTO | null>(null);
  const [copyingConfig, setCopyingConfig] = useState(false);

  // ── pagination per table ──
  const [sitePage, setSitePage] = useState(1);
  const [walletPage, setWalletPage] = useState(1);
  const [txPage, setTxPage] = useState(1);
  const [smsPage, setSmsPage] = useState(1);

  // ── local filters for websites & wallets ──
  const [siteStatusFilter, setSiteStatusFilter] = useState<"" | "active" | "paused">("");
  const [walletMethodFilter, setWalletMethodFilter] = useState<"" | Method>("");
  const [walletStatusFilter, setWalletStatusFilter] = useState<"" | "active" | "paused">("");

  // ── dashboard date filter ──
  const [dashPeriod, setDashPeriod] = useState<DashPeriod>("month");
  const [dashDay, setDashDay] = useState(() => bdDate());
  const [dashMonth, setDashMonth] = useState(() => bdDate().slice(0, 7));
  const [dashYear, setDashYear] = useState(() => bdDate().slice(0, 4));
  const [hoveredBar, setHoveredBar] = useState<number | null>(null);

  useEffect(() => {
    const savedTheme = localStorage.getItem("mfs_admin_theme");
    if (savedTheme === "dark" || savedTheme === "light" || savedTheme === "system") {
      setTheme(savedTheme);
    }
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    setSystemDark(mq.matches);
    const onMqChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", onMqChange);
    if (typeof window !== "undefined" && "Notification" in window) {
      setNotifPermission(Notification.permission);
    } else {
      setNotifPermission("unsupported");
    }
    setHydrated(true);

    return () => mq.removeEventListener("change", onMqChange);
  }, []);

  /** How many the bell's list holds, so a refresh reloads as many as were scrolled into view. */
  const notifLoadedRef = useRef(NOTIF_PAGE);
  notifLoadedRef.current = Math.max(NOTIF_PAGE, notifications.length);
  const [notifTotal, setNotifTotal] = useState(0);
  const [notifLoadingMore, setNotifLoadingMore] = useState(false);

  const loadNotifications = useCallback(() => {
    fetch(`/api/admin/notifications?pageSize=${notifLoadedRef.current}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.notifications)) setNotifications(d.notifications);
        if (typeof d?.unreadCount === "number") setUnreadCount(d.unreadCount);
        if (typeof d?.total === "number") setNotifTotal(d.total);
      })
      .catch(() => undefined);
  }, []);

  /** The next NOTIF_PAGE after the ones shown; ids already in the list are skipped. */
  const loadMoreNotifications = useCallback(() => {
    if (notifLoadingMore) return;
    setNotifLoadingMore(true);
    fetch(`/api/admin/notifications?offset=${notifications.length}&pageSize=${NOTIF_PAGE}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!Array.isArray(d?.notifications)) return;
        setNotifications((prev) => {
          const have = new Set(prev.map((n) => n.id));
          return [...prev, ...(d.notifications as AdminNotificationItem[]).filter((n) => !have.has(n.id))];
        });
        if (typeof d.total === "number") setNotifTotal(d.total);
      })
      .catch(() => undefined)
      .finally(() => setNotifLoadingMore(false));
  }, [notifLoadingMore, notifications.length]);

  useEffect(() => {
    if (!isLogin) loadNotifications();
  }, [isLogin, loadNotifications]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (notifOpen && notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (themeOpen && themeRef.current && !themeRef.current.contains(target)) {
        setThemeOpen(false);
      }
      if (profileOpen && profileRef.current && !profileRef.current.contains(target)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [notifOpen, themeOpen, profileOpen]);

  useEffect(() => {
    if (!hydrated) return;
    document.documentElement.classList.toggle("dark", resolvedTheme === "dark");
    localStorage.setItem("mfs_admin_theme", theme);
  }, [theme, resolvedTheme, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    document.cookie = `mfs_admin_lang=${lang}; path=/; max-age=31536000; samesite=lax`;
    localStorage.setItem("mfs_admin_lang", lang);
  }, [lang, hydrated]);

  // ── overview data ──
  const [payments, setPayments] = useState<PaymentDTO[]>([]);
  const [smsLogs, setSmsLogs] = useState<SmsLogDTO[]>([]);
  // Both lists hold only the page on screen; the server searches, filters and counts.
  const [paymentsTotal, setPaymentsTotal] = useState(0);
  const [smsTotal, setSmsTotal] = useState(0);
  const [nextExpiryAt, setNextExpiryAt] = useState<string | null>(null);
  const [loadedQuery, setLoadedQuery] = useState("");
  const [websites, setWebsites] = useState<WebsiteDTO[]>([]);
  const [wallets, setWallets] = useState<WalletDTO[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [smsCounts, setSmsCounts] = useState<Record<string, number>>({});
  const [stats, setStats] = useState<DashboardStats>(EMPTY_STATS);
  const [dashboard, setDashboard] = useState<DashboardData>(EMPTY_DASHBOARD);
  const [filters, setFilters] = useState({ paymentStatus: "", smsStatus: "", method: "", websiteId: "", q: "", smsQ: "" });
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [initialLoading, setInitialLoading] = useState(true);
  const lastLoadErr = useRef<string | null>(null);

  // ── website / api key form ──
  const [siteForm, setSiteForm] = useState(EMPTY_SITE);
  const [contactErrors, setContactErrors] = useState<string[]>([]);
  const [siteErrors, setSiteErrors] = useState<Record<string, string>>({});

  // ── wallet form ──
  const [walletForm, setWalletForm] = useState({
    method: "bkash" as Method,
    number: "",
    label: "Personal",
  });
  const [walletErrors, setWalletErrors] = useState<Record<string, string>>({});

  // ── settings ──
  const [settings, setSettings] = useState({
    bkashNumber: "",
    nagadNumber: "",
    rocketNumber: "",
    // Empty until loaded, so a failed load never looks like a saved value.
    paymentTtlMinutes: "",
    matchWindowMinutes: "",
    source: "env" as "database" | "env",
    updatedAt: null as string | null,
  });
  /** What is typed in the timing dialog; the card keeps showing the saved values. */
  const [timingForm, setTimingForm] = useState({ paymentTtlMinutes: "", matchWindowMinutes: "" });
  const [settingsErrors, setSettingsErrors] = useState<Record<string, string>>({});
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [timingModalOpen, setTimingModalOpen] = useState(false);
  const [liveModalOpen, setLiveModalOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const overviewQuery = useMemo(() => {
    const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
    qs.set("limit", String(PAGE_SIZE));
    qs.set("page", String(txPage));
    qs.set("smsPage", String(smsPage));
    qs.set("period", dashPeriod);
    if (dashPeriod !== "all") qs.set("date", dashPeriod === "day" ? dashDay : dashPeriod === "month" ? dashMonth : dashYear);
    return qs.toString();
  }, [filters, txPage, smsPage, dashPeriod, dashDay, dashMonth, dashYear]);
  const overviewQueryRef = useRef(overviewQuery);
  overviewQueryRef.current = overviewQuery;
  const loadState = useRef({ running: false, again: false, timer: undefined as ReturnType<typeof setTimeout> | undefined });
  const wasConnected = useRef(false);

  const fetchOverview = useCallback(async () => {
    const state = loadState.current;
    if (state.running) {
      state.again = true;
      return;
    }
    state.running = true;
    do {
      state.again = false;
      const query = overviewQueryRef.current;
      try {
        const res = await fetch(`/api/admin/overview?${query}`, { cache: "no-store" });
        if (res.status === 401) {
          router.push("/admin/login");
          break;
        }
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
        if (query !== overviewQueryRef.current) {
          state.again = true; // filters changed meanwhile: this answer is for the old ones
          continue;
        }
        setPayments(data.payments ?? []);
        setPaymentsTotal(data.paymentsTotal ?? 0);
        setSmsLogs(data.smsLogs ?? []);
        setSmsTotal(data.smsTotal ?? 0);
        setNextExpiryAt(data.nextExpiryAt ?? null);
        setWebsites(data.websites ?? []);
        setWallets(data.wallets ?? []);
        setCounts(data.counts ?? {});
        setSmsCounts(data.smsCounts ?? {});
        if (data.stats) setStats(data.stats);
        if (data.dashboard) setDashboard(data.dashboard);
        lastLoadErr.current = null;
      } catch (e) {
        const msg =
          (e as Error).message || (langRef.current === "bn" ? "ডাটা লোড করতে ব্যর্থ হয়েছে।" : "Failed to load data.");
        if (lastLoadErr.current !== msg) {
          lastLoadErr.current = msg;
          toast.error(msg);
        }
      }
      setLoadedQuery(query);
      setInitialLoading(false);
    } while (state.again);
    state.running = false;
  }, [router]);

  /** Refreshes the data. Saving something also triggers a live event, so calls close together become one request. */
  const load = useCallback(() => {
    clearTimeout(loadState.current.timer);
    loadState.current.timer = setTimeout(fetchOverview, 250);
  }, [fetchOverview]);

  useEffect(() => {
    if (isLogin) return;
    const timer = setTimeout(fetchOverview, 0);
    return () => clearTimeout(timer);
  }, [overviewQuery, fetchOverview, isLogin]);

  useEffect(() => {
    if (isLogin) return;
    fetch("/api/admin/settings", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (!d.settings) throw new Error("settings not loaded");
        setSettings({
          bkashNumber: d.settings.bkashNumber ?? "",
          nagadNumber: d.settings.nagadNumber ?? "",
          rocketNumber: d.settings.rocketNumber ?? "",
          paymentTtlMinutes: String(d.settings.paymentTtlMinutes ?? 15),
          matchWindowMinutes: String(d.settings.matchWindowMinutes ?? 30),
          source: d.settings.source ?? "env",
          updatedAt: d.settings.updatedAt ?? null,
        });
      })
      .catch(() =>
        toast.error(langRef.current === "bn" ? "সেটিংস লোড করা যায়নি। পেজটি রিফ্রেশ করুন।" : "Could not load settings. Please refresh the page."),
      )
      .finally(() => setSettingsLoading(false));
  }, [isLogin]);

  useEffect(() => {
    if (isLogin || !autoRefresh) return;
    const es = new EventSource("/api/admin/events");
    es.addEventListener("update", (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          id?: string;
          type?: NotifType;
          titleEn?: string;
          titleBn?: string;
          bodyEn?: string;
          bodyBn?: string;
          href?: string;
          at?: number;
        };
        const kind: NotifType = data.type && data.type in DEFAULT_NOTIF_TEXT ? data.type : "payment";
        const fb = DEFAULT_NOTIF_TEXT[kind];
        const item: AdminNotificationItem = {
          id: data.id || `${kind}-${Date.now()}`,
          type: kind,
          titleEn: data.titleEn || fb.titleEn,
          titleBn: data.titleBn || fb.titleBn,
          bodyEn: data.bodyEn || fb.bodyEn,
          bodyBn: data.bodyBn || fb.bodyBn,
          href: data.href || fb.href,
          at: data.at || Date.now(),
          seen: false,
        };

        setNotifications((prev) => {
          if (prev.some((x) => x.id === item.id)) return prev;
          return [item, ...prev];
        });
        // The row is saved right after the event is sent: read the count and the notifications page back once it is.
        setTimeout(() => {
          loadNotifications();
          setNotifVersion((v) => v + 1);
        }, 500);

        playNotificationSound();

        if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
          const curLang = langRef.current;
          const sysNotif = new Notification(curLang === "bn" ? item.titleBn : item.titleEn, {
            body: curLang === "bn" ? item.bodyBn : item.bodyEn,
            tag: item.id,
          });
          sysNotif.onclick = () => {
            window.focus();
            router.push(item.href);
            sysNotif.close();
          };
        }
      } catch {
        /* ignore malformed event */
      }
      load();
    });
    // EventSource reconnects by itself; after a gap, fetch once what was missed.
    es.addEventListener("connected", () => {
      if (wasConnected.current) {
        load();
        loadNotifications();
      }
      wasConnected.current = true;
    });
    return () => es.close();
  }, [autoRefresh, load, loadNotifications, router, isLogin]);

  // Nothing announces an expiry, so wake up once when the next pending payment runs out.
  useEffect(() => {
    if (isLogin || !autoRefresh) return;
    if (!nextExpiryAt) return;
    const left = new Date(nextExpiryAt).getTime() - Date.now();
    const timer = setTimeout(load, left > 0 ? left + 1000 : 15_000);
    return () => clearTimeout(timer);
  }, [payments, nextExpiryAt, autoRefresh, isLogin, load]);

  // ── filtered + paginated slices ──
  const filteredWebsites = useMemo(
    () =>
      websites.filter((w) =>
        siteStatusFilter === "" ? true : siteStatusFilter === "active" ? w.isActive : !w.isActive,
      ),
    [websites, siteStatusFilter],
  );
  const pagedWebsites = useMemo(
    () => pageSlice(filteredWebsites, sitePage),
    [filteredWebsites, sitePage],
  );

  const filteredWallets = useMemo(
    () =>
      wallets.filter((w) => {
        if (walletMethodFilter && w.method !== walletMethodFilter) return false;
        if (walletStatusFilter === "active" && !w.isActive) return false;
        if (walletStatusFilter === "paused" && w.isActive) return false;
        return true;
      }),
    [wallets, walletMethodFilter, walletStatusFilter],
  );
  const pagedWallets = useMemo(
    () => pageSlice(filteredWallets, walletPage),
    [filteredWallets, walletPage],
  );

  /** Dims a list while its next page or search result is on the way. */
  const listClass = `transition-opacity ${!initialLoading && loadedQuery !== overviewQuery ? "opacity-50" : ""}`;

  async function copyText(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // navigator.clipboard only exists on https:// and localhost
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopiedId(key);
    setTimeout(() => setCopiedId(null), 1500);
  }

  async function copyAppConfig() {
    setCopyingConfig(true);
    const r = await sendJson("/api/admin/app-config", { origin: window.location.origin });
    setCopyingConfig(false);
    const code = (r.data as { code?: string } | null)?.code;
    if (!code) {
      toast.error(lang === "bn" ? "সেটআপ কোড পাওয়া যায়নি।" : "Could not get the setup code.");
      return;
    }
    await copyText(code, "app-config");
    toast.success(lang === "bn" ? "সেটআপ কোড কপি হয়েছে।" : "Setup code copied.");
  }

  async function onLogout() {
    await fetch("/api/admin/logout", { method: "POST" });
    router.push("/admin/login");
    router.refresh();
  }

  function openSiteModal(w: WebsiteDTO | null) {
    setEditingSite(w);
    setSiteForm(
      w
        ? { name: w.name, domain: w.domain ?? "", logoUrl: w.logoUrl ?? "", supportContacts: w.supportContacts, webhookUrl: w.webhookUrl ?? "" }
        : EMPTY_SITE,
    );
    setSiteErrors({});
    setContactErrors([]);
    setSiteModalOpen(true);
  }

  async function onSaveWebsite(e: React.FormEvent) {
    e.preventDefault();
    const editing = editingSite;
    const parsed = (editing ? updateWebsiteSchema : createWebsiteSchema).safeParse(siteForm);
    setContactErrors(siteForm.supportContacts.map((_, i) => contactProblem(siteForm.supportContacts, i, lang)));
    if (!parsed.success) {
      const rawErrs = extractFieldErrors(parsed.error);
      if (lang === "bn") {
        const bnErrs: Record<string, string> = {};
        for (const [k, v] of Object.entries(rawErrs)) {
          if (k === "name") bnErrs[k] = "ব্র্যান্ডের নাম দিন (২ থেকে ৮০ অক্ষর)";
          else if (k === "domain" || k === "logoUrl" || k === "webhookUrl") bnErrs[k] = "সঠিক URL দিন";
          else bnErrs[k] = v;
        }
        setSiteErrors(bnErrs);
      } else {
        setSiteErrors(rawErrs);
      }
      return;
    }
    setSiteErrors({});
    setBusy(true);
    const r = editing
      ? await sendJson(`/api/admin/websites/${editing.id}`, parsed.data, "PATCH")
      : await sendJson("/api/admin/websites", parsed.data, "POST");
    setBusy(false);
    const d = r.data as { error?: string; fieldErrors?: Record<string, string>; website?: WebsiteDTO };
    if ((r.httpStatus === 201 || r.httpStatus === 200) && d?.website) {
      setSiteModalOpen(false);
      if (!editing) setKeysSite(d.website); // the next step is copying the key into the website
      const { name } = d.website;
      toast.success(
        editing
          ? lang === "bn" ? `"${name}" আপডেট হয়েছে।` : `Updated "${name}".`
          : lang === "bn" ? `"${name}" এর জন্য API Key তৈরি হয়েছে।` : `API key generated for "${name}".`,
      );
      load();
    } else {
      if (d?.fieldErrors) setSiteErrors(d.fieldErrors);
      toast.error(d?.error || (editing
        ? lang === "bn" ? "পরিবর্তন সেভ করা যায়নি।" : "Failed to save changes."
        : lang === "bn" ? "API Key তৈরি করা যায়নি।" : "Failed to generate API key."));
    }
  }

  async function toggleWebsite(w: WebsiteDTO) {
    const r = await sendJson(`/api/admin/websites/${w.id}`, { isActive: !w.isActive }, "PATCH");
    if (r.httpStatus >= 400) {
      toast.error((r.data as { error?: string })?.error || (lang === "bn" ? "স্ট্যাটাস পরিবর্তন করা যায়নি।" : "Failed to update status."));
    } else {
      toast.success(
        w.isActive
          ? lang === "bn" ? "API Key পজ করা হয়েছে।" : "API key paused."
          : lang === "bn" ? "API Key চালু করা হয়েছে।" : "API key activated.",
      );
    }
    load();
  }

  /** One notification by id, or all of them. Shown as read at once; the server follows. */
  async function markNotificationsRead(id?: string) {
    setNotifications((prev) => prev.map((n) => (n.seen || (id && n.id !== id) ? n : { ...n, seen: true })));
    setUnreadCount((c) => (id ? Math.max(0, c - 1) : 0));
    await fetch("/api/admin/notifications", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(id ? { id } : {}),
    }).catch(() => undefined);
    loadNotifications();
    setNotifVersion((v) => v + 1);
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    if (deleteTarget.kind === "website") {
      const w = deleteTarget.item;
      const r = await sendJson(`/api/admin/websites/${w.id}`, {}, "DELETE");
      if (r.httpStatus >= 400) {
        toast.error((r.data as { error?: string })?.error || (lang === "bn" ? "ডিলিট করা যায়নি।" : "Failed to delete API key."));
      } else {
        toast.success(lang === "bn" ? `"${w.name}" মুছে ফেলা হয়েছে।` : `Deleted "${w.name}".`);
      }
    } else {
      const w = deleteTarget.item;
      const r = await sendJson(`/api/admin/wallets/${w.id}`, {}, "DELETE");
      if (r.httpStatus >= 400) {
        toast.error((r.data as { error?: string })?.error || (lang === "bn" ? "নম্বর মুছে ফেলা যায়নি।" : "Failed to remove number."));
      } else {
        toast.success(lang === "bn" ? "নম্বর মুছে ফেলা হয়েছে।" : "Number removed.");
      }
    }
    setDeleting(false);
    setDeleteTarget(null);
    load();
  }

  function formatWalletErrors(errs: Record<string, string>, currentNumber: string, method: Method = walletForm.method) {
    const out = { ...errs };
    if (out.number) {
      const isEmpty = !currentNumber.trim();
      if (isEmpty) {
        out.number = lang === "bn" ? "নম্বর অবশ্যই দিতে হবে" : "Number is required";
      } else if (method === "rocket") {
        out.number = lang === "bn" ? "সঠিক রকেট নম্বর দিন" : "Enter a valid Rocket number";
      } else {
        out.number = lang === "bn" ? "সঠিক বাংলাদেশি নম্বর দিন" : "Enter a valid Bangladeshi number";
      }
    }
    if (out.label && lang === "bn") {
      out.label = "সঠিক লেবেল দিন";
    }
    return out;
  }

  async function onCreateWallet(e: React.FormEvent) {
    e.preventDefault();
    const parsed = createWalletSchema.safeParse(walletForm);
    if (!parsed.success) {
      setWalletErrors(formatWalletErrors(extractFieldErrors(parsed.error), walletForm.number));
      return;
    }
    setWalletErrors({});
    setBusy(true);
    const isEdit = !!editingWallet;
    const r = isEdit
      ? await sendJson(
          `/api/admin/wallets/${editingWallet!.id}`,
          // Not isActive: the schema defaults it to true, which would switch a paused number back on.
          { method: parsed.data.method, number: parsed.data.number, label: parsed.data.label },
          "PATCH",
        )
      : await sendJson("/api/admin/wallets", parsed.data, "POST");
    setBusy(false);
    const d = r.data as { error?: string; fieldErrors?: Record<string, string>; wallet?: WalletDTO };
    if ((r.httpStatus === 201 || r.httpStatus === 200) && d?.wallet) {
      setWalletForm({ method: "bkash", number: "", label: "Personal" });
      setEditingWallet(null);
      setWalletModalOpen(false);
      toast.success(
        isEdit
          ? lang === "bn"
            ? `${LABEL[d.wallet.method as Method]} নম্বর আপডেট করা হয়েছে।`
            : `Updated ${LABEL[d.wallet.method as Method]} number ${d.wallet.number}.`
          : lang === "bn"
            ? `${LABEL[d.wallet.method as Method]} নম্বর ${d.wallet.number} যোগ করা হয়েছে।`
            : `Added ${LABEL[d.wallet.method as Method]} number ${d.wallet.number}.`,
      );
      load();
    } else {
      if (d?.fieldErrors) setWalletErrors(formatWalletErrors(d.fieldErrors, walletForm.number));
      const errText =
        lang === "bn"
          ? d?.error === "Invalid input"
            ? "সঠিক তথ্য দিন।"
            : d?.error || (isEdit ? "নম্বর আপডেট করা যায়নি।" : "নম্বর যোগ করা যায়নি।")
          : d?.error || (isEdit ? "Failed to update wallet." : "Failed to add wallet.");
      toast.error(errText);
    }
  }

  async function toggleWallet(w: WalletDTO) {
    const r = await sendJson(`/api/admin/wallets/${w.id}`, { isActive: !w.isActive }, "PATCH");
    if (r.httpStatus >= 400) {
      toast.error((r.data as { error?: string })?.error || (lang === "bn" ? "ওয়ালেট আপডেট করা যায়নি।" : "Failed to update wallet."));
    } else {
      toast.success(
        w.isActive
          ? lang === "bn" ? "নম্বর পজ করা হয়েছে।" : "Number paused."
          : lang === "bn" ? "নম্বর চালু করা হয়েছে।" : "Number activated.",
      );
    }
    load();
  }

  async function onSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    const parsed = updateSettingsSchema.safeParse({
      paymentTtlMinutes: timingForm.paymentTtlMinutes,
      matchWindowMinutes: timingForm.matchWindowMinutes,
    });
    if (!parsed.success) {
      const rawErrs = extractFieldErrors(parsed.error);
      if (lang === "bn") {
        const bnErrs: Record<string, string> = {};
        for (const [k, v] of Object.entries(rawErrs)) {
          if (k === "paymentTtlMinutes") bnErrs[k] = "পেমেন্টের মেয়াদ ১ থেকে ১৪৪০ মিনিটের মধ্যে হতে হবে";
          else if (k === "matchWindowMinutes") bnErrs[k] = "অটো-ম্যাচ সময়সীমা ১ থেকে ১৪৪০ মিনিটের মধ্যে হতে হবে";
          else bnErrs[k] = v;
        }
        setSettingsErrors(bnErrs);
      } else {
        setSettingsErrors(rawErrs);
      }
      toast.error(lang === "bn" ? "লাল চিহ্নিত ঘরগুলো ঠিক করুন।" : "Please fix highlighted fields.");
      return;
    }
    setSettingsErrors({});
    setSettingsSaving(true);
    const r = await sendJson("/api/admin/settings", parsed.data, "PUT");
    setSettingsSaving(false);
    const d = r.data as {
      error?: string;
      fieldErrors?: Record<string, string>;
      settings?: {
        bkashNumber: string;
        nagadNumber: string;
        rocketNumber: string;
        paymentTtlMinutes: number;
        matchWindowMinutes: number;
        source: "database" | "env";
        updatedAt: string | null;
      };
    };
    if (r.httpStatus === 200 && d?.settings) {
      setSettings({
        bkashNumber: d.settings.bkashNumber,
        nagadNumber: d.settings.nagadNumber,
        rocketNumber: d.settings.rocketNumber,
        paymentTtlMinutes: String(d.settings.paymentTtlMinutes),
        matchWindowMinutes: String(d.settings.matchWindowMinutes),
        source: d.settings.source,
        updatedAt: d.settings.updatedAt,
      });
      setTimingModalOpen(false);
      toast.success(lang === "bn" ? "সেটিংস সেভ করা হয়েছে।" : "Settings saved.");
    } else {
      if (d?.fieldErrors) setSettingsErrors(d.fieldErrors);
      toast.error(d?.error || (lang === "bn" ? `সেভ করা যায়নি (HTTP ${r.httpStatus})` : `Failed (HTTP ${r.httpStatus})`));
    }
  }

  const pendingNotifCount = counts.PENDING ?? 0;
  const smsNotifCount = (smsCounts.PARSED ?? 0) + (smsCounts.REJECTED ?? 0);

  const navItems: { id: Tab; label: string; labelBn: string; icon: React.ReactNode; badge?: number }[] = [
    { id: "dashboard", label: "Dashboard", labelBn: "ড্যাশবোর্ড", icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: "wallets", label: "Wallets & Numbers", labelBn: "ওয়ালেট ও নম্বর", icon: <CreditCard className="h-4 w-4" /> },
    { id: "transactions", label: "Transactions", labelBn: "লেনদেন", icon: <ReceiptText className="h-4 w-4" />, badge: pendingNotifCount },
    { id: "sms", label: "SMS Logs", labelBn: "এসএমএস লগ", icon: <MessageSquareText className="h-4 w-4" />, badge: smsNotifCount },
    { id: "websites", label: "API Keys & Brands", labelBn: "এপিআই কী ও ব্র্যান্ড", icon: <KeyRound className="h-4 w-4" /> },
    { id: "settings", label: "Settings", labelBn: "সেটিংস", icon: <Settings className="h-4 w-4" /> },
    { id: "notifications", label: "Notifications", labelBn: "নোটিফিকেশন", icon: <Bell className="h-4 w-4" />, badge: unreadCount },
  ];

  const activeNav = navItems.find((n) => n.id === tab);
  const pageTitle = activeNav ? (lang === "bn" ? activeNav.labelBn : activeNav.label) : "Dashboard";
  const providerLabel = (m: Method) => (lang === "bn" ? LABEL_BN[m] : LABEL[m]);
  const smsStatusLabel = (status: string) =>
    status === "MATCHED"
      ? lang === "bn" ? "ম্যাচড" : "Matched"
      : status === "PARSED"
        ? lang === "bn" ? "পার্সড" : "Parsed"
        : status === "REJECTED"
          ? lang === "bn" ? "রিজেক্টেড" : "Rejected"
          : lang === "bn" ? "আনপার্সড" : "Unparsed";

  const selectTab = (t: Tab) => {
    setTab(t);
    setSidebarOpen(false);
    setProfileOpen(false);
    router.push(ROUTE_FOR[t]);
  };

  const dashData = useMemo(() => {
    // Right after switching period the old answer is still here, with differently shaped buckets.
    const rows = dashboard.period === dashPeriod ? dashboard.rows : [];
    let paidVolume = 0;
    let paidCount = 0;
    let pendingCount = 0;
    let expiredCount = 0;
    const byMethod: Record<Method, { amount: number; count: number }> = {
      bkash: { amount: 0, count: 0 },
      nagad: { amount: 0, count: 0 },
      rocket: { amount: 0, count: 0 },
    };

    for (const r of rows) {
      if (r.status === "paid") {
        paidVolume += r.amount;
        paidCount += r.count;
        if (r.method) {
          byMethod[r.method].amount += r.amount;
          byMethod[r.method].count += r.count;
        }
      } else if (r.status === "pending") {
        pendingCount += r.count;
      } else {
        expiredCount += r.count;
      }
    }

    const matchedSms = dashboard.smsCounts.MATCHED ?? 0;
    const rejectedSms = dashboard.smsCounts.REJECTED ?? 0;
    const smsTotal = Object.values(dashboard.smsCounts).reduce((a, b) => a + b, 0);

    const methodColors: Record<Method, string> = {
      bkash: "#e2136e",
      nagad: "#f6921e",
      rocket: "#8c3494",
    };

    const methodShare = METHODS.map((m) => ({
      method: m,
      amount: byMethod[m].amount,
      count: byMethod[m].count,
      pct: paidVolume > 0 ? Math.round((byMethod[m].amount / paidVolume) * 100) : 0,
      color: methodColors[m],
    }));

    // Chart buckets for the selected period
    let buckets: { label: string; amount: number; count: number }[] = [];
    const add = (b: (typeof buckets)[number] | undefined, r: DashRow) => {
      if (!b) return;
      b.count += r.count;
      if (r.status === "paid") b.amount += r.amount;
    };
    if (dashPeriod === "day") {
      buckets = Array.from({ length: 12 }, (_, idx) => ({
        label: `${String(idx * 2).padStart(2, "0")}:00`,
        amount: 0,
        count: 0,
      }));
      for (const r of rows) add(buckets[Math.floor(Number(r.bucket) / 2)], r);
    } else if (dashPeriod === "month") {
      const [yy, mm] = dashMonth.split("-").map(Number);
      const daysInMonth = yy && mm ? new Date(yy, mm, 0).getDate() : 30;
      buckets = Array.from({ length: daysInMonth }, (_, i) => ({ label: String(i + 1), amount: 0, count: 0 }));
      for (const r of rows) add(buckets[Number(r.bucket) - 1], r);
    } else if (dashPeriod === "year") {
      const monthNames =
        lang === "bn"
          ? ["জানু", "ফেব্রু", "মার্চ", "এপ্রি", "মে", "জুন", "জুলা", "আগ", "সেপ্টে", "অক্টো", "নভে", "ডিসে"]
          : ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      buckets = monthNames.map((label) => ({ label, amount: 0, count: 0 }));
      for (const r of rows) add(buckets[Number(r.bucket) - 1], r);
    } else {
      const map = new Map<string, { label: string; amount: number; count: number }>();
      for (const r of rows) {
        if (!map.has(r.bucket)) {
          const label = new Date(`${r.bucket}T00:00:00`).toLocaleDateString(lang === "bn" ? "bn-BD" : "en-US", {
            day: "numeric",
            month: "short",
          });
          map.set(r.bucket, { label, amount: 0, count: 0 });
        }
        add(map.get(r.bucket), r);
      }
      buckets = Array.from(map.values()).slice(-12);
      if (buckets.length === 0) {
        buckets = [{ label: lang === "bn" ? "আজ" : "Today", amount: 0, count: 0 }];
      }
    }

    const maxAmount = Math.max(1, ...buckets.map((b) => b.amount));

    return {
      paidVolume,
      paidCount,
      pendingCount,
      expiredCount,
      smsTotal,
      matchedSms,
      rejectedSms,
      methodShare,
      buckets,
      maxAmount,
    };
  }, [dashboard, dashPeriod, dashMonth, lang]);

  // Common Dashboard Stat Cards
  const dashboardStats: StatCardItem[] = [
    {
      label: lang === "bn" ? "মোট ভেরিফাইড পেমেন্ট" : "Verified Payments",
      value: `৳${fmtDigits(dashData.paidVolume > 0 ? dashData.paidVolume.toFixed(0) : "0", lang)}`,
      sub:
        dashData.paidCount > 0
          ? lang === "bn"
            ? `${fmtDigits(dashData.paidCount, lang)} টি ভেরিফাইড অর্ডার`
            : `${dashData.paidCount} verified orders`
          : lang === "bn"
            ? "এই সময়ে কোনো পেমেন্ট ভেরিফাই হয়নি"
            : "No verified payments in this period",
      icon: <Activity className="h-4 w-4" />,
      tone: "emerald",
    },
    {
      label: lang === "bn" ? "পেমেন্ট অর্ডার" : "Payment Orders",
      value: dashData.paidCount + dashData.pendingCount + dashData.expiredCount,
      sub:
        lang === "bn"
          ? `পেন্ডিং: ${fmtDigits(dashData.pendingCount, lang)} · মেয়াদোত্তীর্ণ: ${fmtDigits(dashData.expiredCount, lang)}`
          : `Pending: ${dashData.pendingCount} · Expired: ${dashData.expiredCount}`,
      icon: <ReceiptText className="h-4 w-4" />,
      tone: "blue",
    },
    {
      label: lang === "bn" ? "ওয়ার্কস্পেস / নম্বর" : "Brands & Wallets",
      value: `${websites.filter((w) => w.isActive).length} / ${wallets.filter((w) => w.isActive).length}`,
      sub: lang === "bn" ? "সক্রিয় কী ও সক্রিয় নম্বর" : "Active API keys & wallets",
      icon: <Wallet className="h-4 w-4" />,
      tone: "amber",
    },
    {
      label: lang === "bn" ? "এসএমএস অটো-ম্যাচ" : "SMS Auto-Match",
      value: dashData.smsTotal,
      sub:
        lang === "bn"
          ? `ম্যাচড: ${fmtDigits(dashData.matchedSms, lang)} · স্পুফ ব্লক: ${fmtDigits(dashData.rejectedSms, lang)}`
          : `Matched: ${dashData.matchedSms} · Blocked: ${dashData.rejectedSms}`,
      icon: <ShieldAlert className="h-4 w-4" />,
      tone: "cyan",
    },
  ];

  if (isLogin) {
    return <>{children}</>;
  }

  return (
    <div className="saas-shell">
      <div className={`sidebar-backdrop ${sidebarOpen ? "open" : ""}`} onClick={() => setSidebarOpen(false)} />

      {/* ── Sidebar ── */}
      <aside className={`sidebar ${sidebarOpen ? "open" : ""}`}>
        <div>
          <div className="sidebar-brand">
            <Link href="/admin/dashboard" className="flex h-11 items-center overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo.png" alt="RFC Pay" className="h-16 w-auto max-w-none object-contain" />
            </Link>
          </div>

          <div className="nav-section">{lang === "bn" ? "প্ল্যাটফর্ম" : "PLATFORM"}</div>
          <nav className="nav-list">
            {navItems.slice(0, 2).map((item) => (
              <Link
                key={item.id}
                href={ROUTE_FOR[item.id]}
                className={`nav-item ${tab === item.id ? "active" : ""}`}
                onClick={() => {
                  setSidebarOpen(false);
                  setProfileOpen(false);
                }}
              >
                <span className="nav-left">
                  <span className="nav-icon-box">{item.icon}</span>
                  <span>{lang === "bn" ? item.labelBn : item.label}</span>
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="nav-badge font-digits bg-[#0a7cff]/15 text-[#0a7cff] dark:bg-[#0a7cff]/25 dark:text-blue-300">
                    {fmtDigits(item.badge, lang)}
                  </span>
                )}
              </Link>
            ))}
          </nav>

          <div className="nav-section mt-3">{lang === "bn" ? "বিলিং ও লেনদেন" : "BILLING & LOGS"}</div>
          <nav className="nav-list">
            {navItems.slice(2, 4).map((item) => (
              <Link
                key={item.id}
                href={ROUTE_FOR[item.id]}
                className={`nav-item ${tab === item.id ? "active" : ""}`}
                onClick={() => {
                  setSidebarOpen(false);
                  setProfileOpen(false);
                }}
              >
                <span className="nav-left">
                  <span className="nav-icon-box">{item.icon}</span>
                  <span>{lang === "bn" ? item.labelBn : item.label}</span>
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="nav-badge font-digits bg-[#0a7cff]/15 text-[#0a7cff] dark:bg-[#0a7cff]/25 dark:text-blue-300">
                    {fmtDigits(item.badge, lang)}
                  </span>
                )}
              </Link>
            ))}
          </nav>

          <div className="nav-section mt-3">{lang === "bn" ? "সিস্টেম ও সেটিংস" : "SYSTEM & SETTINGS"}</div>
          <nav className="nav-list">
            {navItems.slice(4).map((item) => (
              <Link
                key={item.id}
                href={ROUTE_FOR[item.id]}
                className={`nav-item ${tab === item.id ? "active" : ""}`}
                onClick={() => {
                  setSidebarOpen(false);
                  setProfileOpen(false);
                }}
              >
                <span className="nav-left">
                  <span className="nav-icon-box">{item.icon}</span>
                  <span>{lang === "bn" ? item.labelBn : item.label}</span>
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="nav-badge font-digits bg-red-500/15 text-red-500 dark:bg-red-500/25 dark:text-red-300">
                    {fmtDigits(item.badge > 99 ? "99+" : item.badge, lang)}
                  </span>
                )}
              </Link>
            ))}
          </nav>
        </div>

        {/* ── Sidebar Bottom: বাংলা / English Toggle ── */}
        <div className="sidebar-footer">
          <div className="grid grid-cols-2 gap-1 rounded-xl border bg-muted/60 p-1">
            <button
              type="button"
              aria-pressed={lang === "bn"}
              onClick={() => setLang("bn")}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all ${
                lang === "bn"
                  ? "bg-gradient-to-r from-[#0a7cff] to-[#0b35c8] text-white shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Languages className="h-3.5 w-3.5 opacity-80" />
              <span>বাংলা</span>
            </button>
            <button
              type="button"
              aria-pressed={lang === "en"}
              onClick={() => setLang("en")}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all ${
                lang === "en"
                  ? "bg-gradient-to-r from-[#0a7cff] to-[#0b35c8] text-white shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Languages className="h-3.5 w-3.5 opacity-80" />
              <span>English</span>
            </button>
          </div>
        </div>
      </aside>

      {/* ── Main Content ── */}
      <div className="saas-main">
        <header className="saas-header">
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mobile-menu-btn"
              onClick={() => setSidebarOpen((v) => !v)}
            >
              <Menu className="h-4 w-4" />
            </Button>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" />
              <span className="text-sm font-bold text-foreground">
                {lang === "bn" ? "সুপার অ্যাডমিন প্যানেল" : "Super Admin panel"}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative" ref={notifRef}>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="relative h-9 w-9 rounded-full"
                onClick={() => {
                  setNotifOpen(!notifOpen);
                  setProfileOpen(false);
                }}
                title={lang === "bn" ? "নোটিফিকেশন" : "Notifications"}
                aria-label={lang === "bn" ? "নোটিফিকেশন" : "Notifications"}
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="font-digits absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold leading-none text-white shadow">
                    {fmtDigits(unreadCount > 99 ? "99+" : unreadCount, lang)}
                  </span>
                )}
              </Button>

              {notifOpen && (
                <div className="absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-xl sm:w-96">
                  <div className="flex items-center justify-between gap-2 border-b px-3.5 py-2.5">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold">{lang === "bn" ? "নোটিফিকেশন" : "Notifications"}</span>
                      {notifTotal > 0 && (
                        <span className="font-digits rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                          {fmtDigits(notifTotal, lang)}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {notifPermission === "default" && (
                        <button
                          type="button"
                          onClick={requestSystemNotif}
                          className="rounded-md bg-[#0a7cff]/10 px-2 py-1 text-[11px] font-semibold text-[#0a7cff] transition-colors hover:bg-[#0a7cff]/20"
                        >
                          {lang === "bn" ? "সিস্টেম অ্যালার্ট চালু" : "Enable Alerts"}
                        </button>
                      )}
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void markNotificationsRead()}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#0a7cff] transition-colors hover:bg-[#0a7cff]/10"
                        >
                          <CheckCheck className="h-3.5 w-3.5" />
                          {lang === "bn" ? "সব পড়া হয়েছে" : "Mark all as read"}
                        </button>
                      )}
                    </div>
                  </div>

                  <div
                    className="max-h-80 divide-y divide-border/60 overflow-y-auto"
                    onScroll={(e) => {
                      const el = e.currentTarget;
                      if (el.scrollHeight - el.scrollTop - el.clientHeight < 48 && notifications.length < notifTotal) {
                        loadMoreNotifications();
                      }
                    }}
                  >
                    {notifications.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                        {lang === "bn" ? "এখনো কোনো নোটিফিকেশন নেই।" : "No notifications yet."}
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            if (!n.seen) void markNotificationsRead(n.id);
                            setNotifOpen(false);
                            router.push(n.href);
                          }}
                          className={cn(
                            "relative flex w-full items-start gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-accent/70",
                            !n.seen && "bg-[#0a7cff]/[0.06]",
                          )}
                        >
                          {!n.seen && (
                            <span
                              className="absolute right-3.5 top-3.5 h-2 w-2 rounded-full bg-[#0a7cff]"
                              aria-label={lang === "bn" ? "পড়া হয়নি" : "Unread"}
                            />
                          )}
                          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0a7cff]/10 text-[#0a7cff]">
                            {n.type === "payment" ? (
                              <ReceiptText className="h-4 w-4" />
                            ) : n.type === "sms" ? (
                              <MessageSquareText className="h-4 w-4" />
                            ) : n.type === "wallet" ? (
                              <CreditCard className="h-4 w-4" />
                            ) : n.type === "website" ? (
                              <KeyRound className="h-4 w-4" />
                            ) : (
                              <Settings className="h-4 w-4" />
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className={cn("block truncate pr-4 text-xs text-foreground", n.seen ? "font-medium" : "font-bold")}>
                              {lang === "bn" ? n.titleBn : n.titleEn}
                            </span>
                            <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                              {lang === "bn" ? n.bodyBn : n.bodyEn}
                            </span>
                            <span className="font-digits mt-1 block text-[10px] text-muted-foreground/80">
                              {fmtTime(new Date(n.at).toISOString(), lang)}
                            </span>
                          </span>
                        </button>
                      ))
                    )}
                    {notifLoadingMore && (
                      <div className="flex items-center justify-center gap-2 px-4 py-3 text-[11px] text-muted-foreground">
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        {lang === "bn" ? "আরও লোড হচ্ছে…" : "Loading more…"}
                      </div>
                    )}
                  </div>
                  <div className="border-t px-3.5 py-2 text-center">
                    <Link
                      href="/admin/notifications"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs font-semibold text-[#0a7cff] hover:underline"
                    >
                      {lang === "bn" ? "সব নোটিফিকেশন দেখুন" : "View all notifications"}
                    </Link>
                    <div className="mt-0.5 text-[10px] text-muted-foreground">
                      {lang === "bn" ? "নোটিফিকেশন ৯০ দিন পর নিজে থেকেই মুছে যায়।" : "Notifications are removed automatically after 90 days."}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="relative" ref={themeRef}>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-9 w-9 rounded-full"
                onClick={() => {
                  setThemeOpen((v) => !v);
                  setNotifOpen(false);
                  setProfileOpen(false);
                }}
                title={lang === "bn" ? "থিম পরিবর্তন করুন" : "Change Theme"}
                aria-label={lang === "bn" ? "থিম পরিবর্তন করুন" : "Change Theme"}
              >
                {resolvedTheme === "dark" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
              </Button>

              {themeOpen && (
                <div className="absolute right-0 z-50 mt-2 w-48 overflow-hidden rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-xl">
                  <div className="border-b px-2.5 py-2 text-xs font-bold">
                    {lang === "bn" ? "থিম" : "Theme"}
                  </div>
                  <div className="mt-1 space-y-0.5">
                    {(
                      [
                        { id: "system", labelBn: "সিস্টেম অনুযায়ী", labelEn: "System", icon: <Monitor className="h-4 w-4" /> },
                        { id: "light", labelBn: "লাইট", labelEn: "Light", icon: <Sun className="h-4 w-4" /> },
                        { id: "dark", labelBn: "ডার্ক", labelEn: "Dark", icon: <Moon className="h-4 w-4" /> },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setTheme(opt.id);
                          setThemeOpen(false);
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium transition-colors hover:bg-accent"
                      >
                        <span className="flex items-center gap-2.5">
                          <span className="text-muted-foreground">{opt.icon}</span>
                          <span>{lang === "bn" ? opt.labelBn : opt.labelEn}</span>
                        </span>
                        {theme === opt.id && <Check className="h-3.5 w-3.5 text-[#0a7cff]" />}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="relative" ref={profileRef}>
              <button
                type="button"
                onClick={() => setProfileOpen((v) => !v)}
                className="flex items-center gap-2 rounded-full border bg-card py-1 pl-1.5 pr-3 text-sm font-semibold shadow-sm transition-colors hover:bg-accent"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-r from-[#0a7cff] to-[#0b35c8] text-xs font-bold text-white">
                  <User className="h-3.5 w-3.5" />
                </span>
                <span className="hidden sm:inline">Admin</span>
                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 z-50 mt-2 w-48 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg">
                  <div className="border-b px-2.5 py-2 text-xs">
                    <div className="font-bold">Admin</div>
                    <div className="text-muted-foreground">RFC Pay Gateway</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => selectTab("websites")}
                    className="mt-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium hover:bg-accent"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {lang === "bn" ? "এপিআই কী ও ব্র্যান্ড" : "API Keys & Brands"}
                  </button>
                  <button
                    type="button"
                    onClick={() => selectTab("settings")}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium hover:bg-accent"
                  >
                    <Settings className="h-3.5 w-3.5" />
                    {lang === "bn" ? "সেটিংস" : "Settings"}
                  </button>
                  <button
                    type="button"
                    onClick={load}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium hover:bg-accent"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {lang === "bn" ? "রিফ্রেশ" : "Refresh data"}
                  </button>
                  <div className="my-1 border-t" />
                  <button
                    type="button"
                    onClick={onLogout}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-red-600 hover:bg-red-500/10"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    {lang === "bn" ? "লগআউট" : "Sign out"}
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <div className="saas-content space-y-5">
          {/* ══════════════════ TAB: DASHBOARD ══════════════════ */}
          {tab === "dashboard" && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <div className="mb-1.5 inline-flex items-center gap-2 rounded-full border border-border bg-card/70 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#0a7cff]" />
                    {lang === "bn" ? "ওভারভিউ" : "OVERVIEW"}
                  </div>
                  <h1 className="text-2xl font-bold tracking-tight">
                    {lang === "bn" ? "ড্যাশবোর্ড" : "Dashboard"}
                  </h1>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {lang === "bn"
                      ? "ভেরিফাইড পেমেন্ট, অর্ডার সেশন, প্রোভাইডার শেয়ার এবং লাইভ SMS অটোমেশনের সারসংক্ষেপ।"
                      : "Real-time overview of verified payments, order sessions, provider share, and SMS matching."}
                  </p>
                </div>

                {/* Date Filter Controls */}
                <DashboardDatePicker
                  period={dashPeriod}
                  onPeriodChange={setDashPeriod}
                  day={dashDay}
                  onDayChange={setDashDay}
                  month={dashMonth}
                  onMonthChange={setDashMonth}
                  year={dashYear}
                  onYearChange={setDashYear}
                  lang={lang}
                />
              </div>

              <StatGlowGrid items={dashboardStats} lang={lang} loading={initialLoading} />

              {/* Charts Row */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                {/* Bar Chart: Revenue Trend */}
                <Card className="lg:col-span-2">
                  <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-3">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-base">
                        <BarChart3 className="h-4 w-4 text-[#0a7cff]" />
                        {lang === "bn" ? "পেমেন্ট ভলিউম চার্ট" : "Payment Volume Trend"}
                      </CardTitle>
                      <CardDescription className="mt-0.5">
                        {lang === "bn"
                          ? "নির্বাচিত সময়ের ভেরিফাইড পেমেন্ট ভলিউম"
                          : "Verified payment volume across the selected period"}
                      </CardDescription>
                    </div>
                    <Badge variant="outline" className="font-digits text-xs">
                      {initialLoading ? (
                        <SkeletonText />
                      ) : (
                        <>
                          ৳{fmtDigits(dashData.paidVolume.toFixed(0), lang)} · {fmtDigits(dashData.paidCount, lang)}{" "}
                          {lang === "bn" ? "টি" : "orders"}
                        </>
                      )}
                    </Badge>
                  </CardHeader>
                  <CardContent>
                    <div className="relative flex h-52 items-end gap-1.5 rounded-xl border border-border/60 bg-muted/15 px-3 pb-7 pt-6">
                      {dashData.buckets.map((b, idx) => {
                        const pct = Math.max(b.amount > 0 ? 8 : 3, Math.round((b.amount / dashData.maxAmount) * 100));
                        const isHovered = hoveredBar === idx;
                        return (
                          <div
                            key={`${b.label}-${idx}`}
                            onMouseEnter={() => setHoveredBar(idx)}
                            onMouseLeave={() => setHoveredBar(null)}
                            className="group relative flex h-full flex-1 flex-col items-center justify-end"
                          >
                            {isHovered && !initialLoading && (
                              <div className="font-digits pointer-events-none absolute -top-2 z-20 whitespace-nowrap rounded-lg border bg-popover px-2 py-1 text-[11px] font-semibold text-popover-foreground shadow-md">
                                ৳{fmtDigits(b.amount.toFixed(0), lang)} · {fmtDigits(b.count, lang)}{" "}
                                {lang === "bn" ? "টি" : "tx"}
                              </div>
                            )}
                            {initialLoading ? (
                              <Skeleton
                                className="w-full max-w-[26px] rounded-b-none rounded-t-md"
                                style={{ height: `${[35, 60, 45, 80, 55, 70, 40][idx % 7]}%` }}
                              />
                            ) : (
                            <div
                              style={{ height: `${pct}%` }}
                              className={`w-full max-w-[26px] rounded-t-md transition-all duration-200 ${
                                b.amount > 0
                                  ? "bg-gradient-to-t from-[#0b35c8] to-[#0a7cff] group-hover:brightness-110"
                                  : "bg-muted-foreground/20"
                              }`}
                            />
                            )}
                            <span className="font-digits absolute -bottom-5 text-[10px] text-muted-foreground">
                              {dashData.buckets.length > 16 && idx % 3 !== 0 ? "" : fmtDigits(b.label, lang)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </CardContent>
                </Card>

                {/* Donut + Breakdown: Provider Share */}
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">
                      {lang === "bn" ? "প্রোভাইডার শেয়ার" : "Provider Share"}
                    </CardTitle>
                    <CardDescription className="mt-0.5">
                      {lang === "bn" ? "বিকাশ, নগদ ও রকেট অনুযায়ী পেমেন্ট" : "Payment split across MFS providers"}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex items-center justify-center py-1">
                      <div className="relative flex h-32 w-32 items-center justify-center">
                        <svg viewBox="0 0 100 100" className={`h-full w-full -rotate-90 ${initialLoading ? "animate-pulse motion-reduce:animate-none" : ""}`}>
                          <circle cx="50" cy="50" r="38" fill="none" stroke="currentColor" strokeWidth="12" className={initialLoading ? "text-slate-400/25" : "text-muted/30"} />
                          {(() => {
                            const circ = 2 * Math.PI * 38;
                            let offset = 0;
                            return dashData.methodShare.map((item) => {
                              if (item.pct <= 0) return null;
                              const dash = (item.pct / 100) * circ;
                              const el = (
                                <circle
                                  key={item.method}
                                  cx="50"
                                  cy="50"
                                  r="38"
                                  fill="none"
                                  stroke={item.color}
                                  strokeWidth="12"
                                  strokeDasharray={`${dash} ${circ - dash}`}
                                  strokeDashoffset={-offset}
                                  strokeLinecap="round"
                                />
                              );
                              offset += dash;
                              return el;
                            });
                          })()}
                        </svg>
                        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                          <span className="font-digits text-sm font-bold">
                            {initialLoading ? <SkeletonText className="w-10" /> : `৳${fmtDigits(dashData.paidVolume.toFixed(0), lang)}`}
                          </span>
                          <span className="text-[10px] text-muted-foreground">
                            {lang === "bn" ? "মোট ভলিউম" : "Total"}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      {dashData.methodShare.map((item) => (
                        <div key={item.method} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="flex items-center gap-2.5 font-medium">
                              <span className="inline-flex w-12 shrink-0 items-center justify-center">
                                <ProviderLogo method={item.method} size={18} />
                              </span>
                              {providerLabel(item.method)}
                            </span>
                            <span className="font-digits text-muted-foreground">
                              {initialLoading ? (
                                <SkeletonText className="w-16" />
                              ) : (
                                `৳${fmtDigits(item.amount.toFixed(0), lang)} (${fmtDigits(item.pct, lang)}%)`
                              )}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted/40">
                            <div
                              className="h-full rounded-full transition-all duration-300"
                              style={{ width: `${item.pct}%`, backgroundColor: item.color }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Recent Payments & Live SMS Feed */}
              <div className="grid2">
                <Card>
                  <CardHeader className="flex-row items-center justify-between space-y-0">
                    <CardTitle className="text-base">{lang === "bn" ? "সাম্প্রতিক পেমেন্ট" : "Recent Payments"}</CardTitle>
                    <Button type="button" variant="outline" size="sm" onClick={() => selectTab("transactions")}>
                      {lang === "bn" ? "সব দেখুন →" : "View all →"}
                    </Button>
                  </CardHeader>
                  <CardContent>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{lang === "bn" ? "ওয়েবসাইট / অর্ডার" : "Website / Order"}</TableHead>
                          <TableHead>{lang === "bn" ? "প্রোভাইডার" : "Provider"}</TableHead>
                          <TableHead>{lang === "bn" ? "পরিমাণ" : "Amount"}</TableHead>
                          <TableHead>{lang === "bn" ? "অবস্থা" : "Status"}</TableHead>
                          <TableHead className="text-right">{lang === "bn" ? "অ্যাকশন" : "Action"}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {dashboard.recentPayments.map((p) => (
                          <TableRow key={p.id}>
                            <TableCell>
                              <PaymentSite
                                payment={p}
                                lang={lang}
                                sub={<div className="font-digits text-xs text-muted-foreground">{p.orderId}</div>}
                              />
                            </TableCell>
                            <TableCell>{p.method ? <ProviderPill method={p.method as Method} /> : <span className="text-muted-foreground">—</span>}</TableCell>
                            <TableCell className="font-digits text-sm">৳{fmtDigits(p.amount, lang)}</TableCell>
                            <TableCell>
                              <Badge variant={statusBadgeVariant(p.status)}>
                                {p.status === "paid"
                                  ? lang === "bn" ? "পেইড" : "Paid"
                                  : p.status === "pending"
                                    ? lang === "bn" ? "পেন্ডিং" : "Pending"
                                    : lang === "bn" ? "মেয়াদোত্তীর্ণ" : "Expired"}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              <a
                                href={`/pay/${p.id}?theme=${resolvedTheme}&lang=${lang}`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center justify-center p-1 text-blue-500 transition-colors hover:text-blue-400"
                                title={lang === "bn" ? "চেকআউট খুলুন" : "Open checkout"}
                              >
                                <ExternalLink className="h-4 w-4" />
                              </a>
                            </TableCell>
                          </TableRow>
                        ))}
                        {initialLoading && <TableSkeletonRows columns={["siteWithSub", "pill", "short", "badge", "icon"]} rows={5} />}
                        {!initialLoading && dashboard.recentPayments.length === 0 && (
                          <TableRow>
                            <TableCell colSpan={5} className="py-6 text-center text-muted-foreground">
                              {lang === "bn" ? "এই সময়ে কোনো পেমেন্ট নেই।" : "No payments in this period."}
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="flex-row items-center justify-between space-y-0">
                    <CardTitle className="text-base">{lang === "bn" ? "লাইভ এসএমএস ফিড" : "Live SMS Feed"}</CardTitle>
                    <Button type="button" variant="outline" size="sm" onClick={() => selectTab("sms")}>
                      {lang === "bn" ? "সব দেখুন →" : "View all →"}
                    </Button>
                  </CardHeader>
                  <CardContent>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{lang === "bn" ? "সেন্ডার" : "Sender"}</TableHead>
                          <TableHead>{lang === "bn" ? "অবস্থা" : "Status"}</TableHead>
                          <TableHead>{lang === "bn" ? "পরিমাণ" : "Amount"}</TableHead>
                          <TableHead>TrxID</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {dashboard.recentSms.map((s) => (
                          <TableRow key={s.id}>
                            <TableCell className="font-digits text-sm text-muted-foreground">{s.senderId}</TableCell>
                            <TableCell>
                              <Badge variant={statusBadgeVariant(s.status)}>
                                {smsStatusLabel(s.status)}
                              </Badge>
                            </TableCell>
                            <TableCell className="font-digits text-sm">{s.amount ? `৳${fmtDigits(s.amount, lang)}` : "—"}</TableCell>
                            <TableCell className="font-digits text-sm text-muted-foreground">{s.trxId ?? "—"}</TableCell>
                          </TableRow>
                        ))}
                        {initialLoading && <TableSkeletonRows columns={["text", "badge", "short", "text"]} rows={5} />}
                        {!initialLoading && dashboard.recentSms.length === 0 && (
                          <TableRow>
                            <TableCell colSpan={4} className="py-6 text-center text-muted-foreground">
                              {lang === "bn" ? "এই সময়ে কোনো এসএমএস লগ নেই।" : "No SMS logs in this period."}
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              </div>
            </div>
          )}

          {/* ══════════════════ TAB: API KEYS & BRANDS ══════════════════ */}
          {tab === "websites" && (
            <>
              <SectionScaffold
                eyebrow={lang === "bn" ? "মার্চেন্ট ইন্টিগ্রেশন" : "MERCHANT INTEGRATION"}
                title={lang === "bn" ? "এপিআই কী ও ব্র্যান্ড" : "API Keys & Brands"}
                loading={initialLoading}
                subtitle={
                  lang === "bn"
                    ? "এখান থেকে API Key তৈরি করে আপনার মেইন ওয়েবসাইটে ব্যবহার করুন। ব্র্যান্ডের নাম, লোগো ও সাপোর্ট চেকআউটে দেখা যাবে।"
                    : "Generate API keys for your main websites. Brand name, logo, and support contacts appear automatically on checkout."
                }
                action={
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" onClick={() => setDocsModalOpen(true)}>
                      <Code2 className="h-4 w-4" />
                      {lang === "bn" ? "ইন্টিগ্রেশন গাইড" : "API Guide"}
                    </Button>
                    <Button type="button" onClick={() => openSiteModal(null)}>
                      <Plus className="h-4 w-4" />
                      {lang === "bn" ? "নতুন API Key তৈরি" : "Generate API Key"}
                    </Button>
                  </div>
                }
                stats={[
                  {
                    label: lang === "bn" ? "মোট API Key" : "Total API Keys",
                    value: websites.length,
                    sub: lang === "bn" ? "সব নিবন্ধিত ব্র্যান্ড" : "All registered brands",
                    icon: <KeyRound className="h-4 w-4" />,
                    tone: "blue",
                  },
                  {
                    label: lang === "bn" ? "সক্রিয় কী" : "Active Keys",
                    value: websites.filter((w) => w.isActive).length,
                    sub: lang === "bn" ? "পেমেন্ট গ্রহণ করছে" : "Accepting payments",
                    icon: <Check className="h-4 w-4" />,
                    tone: "emerald",
                  },
                  {
                    label: lang === "bn" ? "পজ করা কী" : "Paused Keys",
                    value: websites.filter((w) => !w.isActive).length,
                    sub: lang === "bn" ? "সাময়িক বন্ধ" : "Temporarily disabled",
                    icon: <Clock className="h-4 w-4" />,
                    tone: "amber",
                  },
                  {
                    label: lang === "bn" ? "মোট অর্ডার" : "Total Orders",
                    value: websites.reduce((a, w) => a + w.paymentsCount, 0),
                    sub: lang === "bn" ? "সব ওয়েবসাইট মিলে" : "Across all websites",
                    icon: <ReceiptText className="h-4 w-4" />,
                    tone: "cyan",
                  },
                ]}
                filters={
                  <Select
                    value={siteStatusFilter || "__all__"}
                    onValueChange={(v) => {
                      setSiteStatusFilter(v === "__all__" ? "" : (v as "active" | "paused"));
                      setSitePage(1);
                    }}
                  >
                    <SelectTrigger className="w-[170px]">
                      <SelectValue placeholder={lang === "bn" ? "সব অবস্থা" : "All statuses"} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all__">{lang === "bn" ? "সব অবস্থা" : "All statuses"}</SelectItem>
                      <SelectItem value="active">{lang === "bn" ? "সক্রিয়" : "Active"}</SelectItem>
                      <SelectItem value="paused">{lang === "bn" ? "পজড" : "Paused"}</SelectItem>
                    </SelectContent>
                  </Select>
                }
                pagination={{
                  page: sitePage,
                  pageSize: PAGE_SIZE,
                  total: filteredWebsites.length,
                  lang,
                  onPageChange: setSitePage,
                }}
              >
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{lang === "bn" ? "ব্র্যান্ড / ওয়েবসাইট" : "Brand / Website"}</TableHead>
                      <TableHead>{lang === "bn" ? "সাপোর্ট" : "Support"}</TableHead>
                      <TableHead>{lang === "bn" ? "অর্ডার" : "Orders"}</TableHead>
                      <TableHead>{lang === "bn" ? "অবস্থা" : "Status"}</TableHead>
                      <TableHead className="text-right">{lang === "bn" ? "অ্যাকশন" : "Action"}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {initialLoading && <TableSkeletonRows columns={["siteWithSub", "text", "short", "badge", "icons"]} />}
                    {!initialLoading && pagedWebsites.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                          {lang === "bn" ? "এখনো কোনো API Key তৈরি করা হয়নি।" : "No API keys generated yet."}
                        </TableCell>
                      </TableRow>
                    )}
                    {pagedWebsites.map((w) => (
                      <TableRow key={w.id}>
                        <TableCell>
                          <div className="site-chip">
                            {w.logoUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={w.logoUrl} alt={w.name} className="site-avatar" />
                            ) : (
                              <div className="site-avatar">{w.name.slice(0, 1).toUpperCase()}</div>
                            )}
                            <div>
                              <div className="font-medium">{w.name}</div>
                              {w.domain && <div className="text-xs text-muted-foreground">{w.domain}</div>}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell
                          className="font-digits text-sm text-muted-foreground"
                          title={w.supportContacts.map((c) => `${CONTACT_LABEL[c.type][lang]}: ${c.value}`).join("\n")}
                        >
                          {w.supportContacts.length === 0 ? "—" : (
                            <span className="inline-flex items-center gap-1.5">
                              <ContactIcon type={w.supportContacts[0].type} />
                              {w.supportContacts[0].value}
                              {w.supportContacts.length > 1 && ` +${fmtDigits(w.supportContacts.length - 1, lang)}`}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="font-digits text-sm text-muted-foreground">{fmtDigits(w.paymentsCount, lang)}</TableCell>
                        <TableCell>
                          <button type="button" onClick={() => toggleWebsite(w)} className="cursor-pointer">
                            <Badge variant={w.isActive ? "success" : "outline"}>
                              {w.isActive ? (lang === "bn" ? "সক্রিয়" : "Active") : (lang === "bn" ? "পজড" : "Paused")}
                            </Badge>
                          </button>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setKeysSite(w)}
                              className="inline-flex items-center justify-center p-1 text-amber-500 transition-colors hover:text-amber-400"
                              aria-label={lang === "bn" ? "API Key ও সিক্রেট" : "API key and secret"}
                              title={lang === "bn" ? "API Key ও সিক্রেট" : "API key and secret"}
                            >
                              <KeyRound className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openSiteModal(w)}
                              className="inline-flex items-center justify-center p-1 text-blue-500 transition-colors hover:text-blue-400"
                              aria-label={lang === "bn" ? "এডিট" : "Edit"}
                              title={lang === "bn" ? "এডিট" : "Edit"}
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ kind: "website", item: w })}
                              className="inline-flex items-center justify-center p-1 text-red-500 transition-colors hover:text-red-400"
                              aria-label={lang === "bn" ? "ডিলিট" : "Delete"}
                              title={lang === "bn" ? "ডিলিট" : "Delete"}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </SectionScaffold>

              <SiteKeysModal
                website={keysSite}
                lang={lang}
                copiedId={copiedId}
                onCopy={(text, id) => void copyText(text, id)}
                onClose={() => setKeysSite(null)}
                onSecretChanged={(webhookSecret) => {
                  setKeysSite((w) => w && { ...w, webhookSecret });
                  load();
                }}
              />

              {/* Modal: generate an API key, or edit its website */}
              <AppModal
                open={siteModalOpen}
                onOpenChange={setSiteModalOpen}
                title={
                  editingSite
                    ? lang === "bn" ? "ওয়েবসাইট এডিট করুন" : "Edit Website"
                    : lang === "bn" ? "নতুন API Key তৈরি করুন" : "Generate API Key"
                }
                description={
                  editingSite
                    ? lang === "bn"
                      ? "API Key একই থাকবে, তাই ওয়েবসাইটে কিছু বদলাতে হবে না।"
                      : "The API key stays the same, so nothing changes in your website."
                    : lang === "bn"
                    ? "কোন ওয়েবসাইটে ব্যবহার করবেন তার নাম, ডোমেইন, লোগো ও সাপোর্টের মাধ্যম দিন।"
                    : "Enter the target website name, domain, logo, and support contacts."
                }
                footer={
                  <>
                    <Button type="button" variant="outline" onClick={() => setSiteModalOpen(false)}>
                      {lang === "bn" ? "বাতিল" : "Cancel"}
                    </Button>
                    <Button type="submit" form="website-form" loading={busy}>
                      {!busy && !editingSite && <KeyRound className="h-4 w-4" />}
                      {editingSite
                        ? lang === "bn" ? "সেভ করুন" : "Save"
                        : busy
                          ? lang === "bn" ? "তৈরি হচ্ছে…" : "Generating…"
                          : lang === "bn" ? "API Key তৈরি করুন" : "Generate API Key"}
                    </Button>
                  </>
                }
              >
                <form id="website-form" onSubmit={onSaveWebsite} className="space-y-3.5" noValidate>
                  <div className="space-y-1.5">
                    <Label>{lang === "bn" ? "ব্র্যান্ড / দোকানের নাম *" : "Brand / Store Name *"}</Label>
                    <Input
                      className={siteErrors.name ? "input-invalid" : ""}
                      value={siteForm.name}
                      onChange={(e) => {
                        setSiteForm({ ...siteForm, name: e.target.value });
                        if (siteErrors.name) setSiteErrors({ ...siteErrors, name: "" });
                      }}
                      placeholder={lang === "bn" ? "যেমন: RFC Gadget" : "e.g. RFC Gadget"}
                    />
                    {siteErrors.name && <p className="field-error">{siteErrors.name}</p>}
                  </div>
                  <div className="space-y-1.5">
                    <Label>{lang === "bn" ? "ওয়েবসাইট URL / ডোমেইন" : "Target Website URL / Domain"}</Label>
                    <Input
                      className={siteErrors.domain ? "input-invalid" : ""}
                      value={siteForm.domain}
                      onChange={(e) => {
                        setSiteForm({ ...siteForm, domain: e.target.value });
                        if (siteErrors.domain) setSiteErrors({ ...siteErrors, domain: "" });
                      }}
                      placeholder="https://mystore.com"
                    />
                    {siteErrors.domain && <p className="field-error">{siteErrors.domain}</p>}
                  </div>
                  <div className="space-y-1.5">
                    <Label>{lang === "bn" ? "ব্র্যান্ড লোগো URL" : "Brand Logo URL"}</Label>
                    <Input
                      className={siteErrors.logoUrl ? "input-invalid" : ""}
                      value={siteForm.logoUrl}
                      onChange={(e) => {
                        setSiteForm({ ...siteForm, logoUrl: e.target.value });
                        if (siteErrors.logoUrl) setSiteErrors({ ...siteErrors, logoUrl: "" });
                      }}
                      placeholder="https://mystore.com/logo.png"
                    />
                    {siteErrors.logoUrl && <p className="field-error">{siteErrors.logoUrl}</p>}
                  </div>
                  <SupportContactsField
                    contacts={siteForm.supportContacts}
                    errors={contactErrors}
                    lang={lang}
                    onChange={(supportContacts, errors) => {
                      setSiteForm({ ...siteForm, supportContacts });
                      setContactErrors(errors);
                    }}
                  />
                  <div className="space-y-1.5">
                    <Label>{lang === "bn" ? "ওয়েবহুক URL" : "Webhook URL"}</Label>
                    <Input
                      className={siteErrors.webhookUrl ? "input-invalid" : ""}
                      value={siteForm.webhookUrl}
                      onChange={(e) => {
                        setSiteForm({ ...siteForm, webhookUrl: e.target.value });
                        if (siteErrors.webhookUrl) setSiteErrors({ ...siteErrors, webhookUrl: "" });
                      }}
                      placeholder="https://mystore.com/api/rfcpay/webhook"
                    />
                    {siteErrors.webhookUrl ? (
                      <p className="field-error">{siteErrors.webhookUrl}</p>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        {lang === "bn"
                          ? "আপনার ওয়েবসাইটের যে ঠিকানায় পেমেন্টের খবর যাবে। ঠিকানাটি আপনার ওয়েবসাইটের কোডে তৈরি করতে হয়।"
                          : "The address in your website that receives payment notices. It has to exist in your website's code."}
                      </p>
                    )}
                  </div>
                </form>
              </AppModal>

              {/* Modal: API Integration Guide */}
              <AppModal
                open={docsModalOpen}
                onOpenChange={setDocsModalOpen}
                maxWidthClass="max-w-3xl"
                title={lang === "bn" ? "মেইন ওয়েবসাইট ইন্টিগ্রেশন" : "Main Website Integration"}
                description={
                  lang === "bn" ? (
                    <>
                      আপনার মেইন ওয়েবসাইটের ব্যাকএন্ড থেকে কপি করা <code>x-api-key</code> দিয়ে এই এন্ডপয়েন্ট কল করুন।
                    </>
                  ) : (
                    <>
                      Call this endpoint from your main website backend using the copied <code>x-api-key</code>.
                    </>
                  )
                }
                footer={
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        copyText(
                          INTEGRATION_SAMPLE,
                          "integration-docs",
                        )
                      }
                    >
                      {copiedId === "integration-docs" ? (
                        <Check className="h-4 w-4 text-emerald-500" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                      {copiedId === "integration-docs"
                        ? lang === "bn" ? "কপি হয়েছে" : "Copied"
                        : lang === "bn" ? "কোড কপি করুন" : "Copy Code"}
                    </Button>
                    <Button type="button" variant="outline" onClick={() => setDocsModalOpen(false)}>
                      {lang === "bn" ? "বন্ধ করুন" : "Close"}
                    </Button>
                  </>
                }
              >
                <div className="relative">
                  <button
                    type="button"
                    onClick={() =>
                      copyText(
                        INTEGRATION_SAMPLE,
                        "integration-docs",
                      )
                    }
                    className="absolute right-3 top-3 inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-900/90 text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
                    title={lang === "bn" ? "কপি করুন" : "Copy"}
                    aria-label={lang === "bn" ? "কপি করুন" : "Copy"}
                  >
                    {copiedId === "integration-docs" ? (
                      <Check className="h-4 w-4 text-emerald-400" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </button>
                  <pre className="m-0 max-h-[420px] overflow-auto rounded-xl border border-slate-800 bg-slate-950/90 p-4 pr-12 font-mono text-xs leading-relaxed text-slate-200">{INTEGRATION_SAMPLE}</pre>
                </div>
              </AppModal>
            </>
          )}

          {/* ══════════════════ TAB: WALLETS & NUMBERS ══════════════════ */}
          {tab === "wallets" && (
            <>
              <SectionScaffold
                eyebrow={lang === "bn" ? "পেমেন্ট রিসিভার নম্বর" : "RECEIVER WALLETS"}
                title={lang === "bn" ? "ওয়ালেট ও নম্বর" : "Wallets & Numbers"}
                loading={initialLoading}
                subtitle={
                  lang === "bn"
                    ? "প্রোভাইডার সিলেক্ট করে আপনার পার্সোনাল বা এজেন্ট নম্বর যোগ করুন।"
                    : "Manage your bKash, Nagad, and Rocket receiver numbers."
                }
                action={
                  <Button
                    type="button"
                    onClick={() => {
                      setEditingWallet(null);
                      setWalletForm({ method: "bkash", number: "", label: "Personal" });
                      setWalletErrors({});
                      setWalletModalOpen(true);
                    }}
                  >
                    <Plus className="h-4 w-4" />
                    {lang === "bn" ? "নম্বর যোগ করুন" : "Add Number"}
                  </Button>
                }
                stats={[
                  {
                    label: lang === "bn" ? "মোট নম্বর" : "Total Numbers",
                    value: wallets.length,
                    sub: lang === "bn" ? `সক্রিয়: ${wallets.filter((w) => w.isActive).length}` : `Active: ${wallets.filter((w) => w.isActive).length}`,
                    icon: <Wallet className="h-4 w-4" />,
                    tone: "blue",
                  },
                  {
                    label: lang === "bn" ? "বিকাশ" : "bKash",
                    value: wallets.filter((w) => w.method === "bkash" && w.isActive).length,
                    sub: lang === "bn" ? "সক্রিয় বিকাশ নম্বর" : "Active bKash",
                    icon: <CreditCard className="h-4 w-4" />,
                    tone: "bkash",
                  },
                  {
                    label: lang === "bn" ? "নগদ" : "Nagad",
                    value: wallets.filter((w) => w.method === "nagad" && w.isActive).length,
                    sub: lang === "bn" ? "সক্রিয় নগদ নম্বর" : "Active Nagad",
                    icon: <CreditCard className="h-4 w-4" />,
                    tone: "nagad",
                  },
                  {
                    label: lang === "bn" ? "রকেট" : "Rocket",
                    value: wallets.filter((w) => w.method === "rocket" && w.isActive).length,
                    sub: lang === "bn" ? "সক্রিয় রকেট নম্বর" : "Active Rocket",
                    icon: <CreditCard className="h-4 w-4" />,
                    tone: "rocket",
                  },
                ]}
                filters={
                  <>
                    <Select
                      value={walletMethodFilter || "__all__"}
                      onValueChange={(v) => {
                        setWalletMethodFilter(v === "__all__" ? "" : (v as Method));
                        setWalletPage(1);
                      }}
                    >
                      <SelectTrigger className="w-[155px]">
                        <SelectValue placeholder="All providers" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__all__">{lang === "bn" ? "সব প্রোভাইডার" : "All providers"}</SelectItem>
                        {METHODS.map((m) => (
                          <SelectItem key={m} value={m}>{providerLabel(m)}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <Select
                      value={walletStatusFilter || "__all__"}
                      onValueChange={(v) => {
                        setWalletStatusFilter(v === "__all__" ? "" : (v as "active" | "paused"));
                        setWalletPage(1);
                      }}
                    >
                      <SelectTrigger className="w-[155px]">
                        <SelectValue placeholder="All statuses" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__all__">{lang === "bn" ? "সব অবস্থা" : "All statuses"}</SelectItem>
                        <SelectItem value="active">{lang === "bn" ? "সক্রিয়" : "Active"}</SelectItem>
                        <SelectItem value="paused">{lang === "bn" ? "পজড" : "Paused"}</SelectItem>
                      </SelectContent>
                    </Select>
                  </>
                }
                pagination={{
                  page: walletPage,
                  pageSize: PAGE_SIZE,
                  total: filteredWallets.length,
                  lang,
                  onPageChange: setWalletPage,
                }}
              >
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{lang === "bn" ? "সময়" : "Added"}</TableHead>
                      <TableHead>{lang === "bn" ? "প্রোভাইডার" : "Provider"}</TableHead>
                      <TableHead>{lang === "bn" ? "নম্বর" : "Number"}</TableHead>
                      <TableHead>{lang === "bn" ? "লেবেল" : "Label"}</TableHead>
                      <TableHead>QR</TableHead>
                      <TableHead>{lang === "bn" ? "অবস্থা" : "Status"}</TableHead>
                      <TableHead className="text-right">{lang === "bn" ? "অ্যাকশন" : "Action"}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {initialLoading && <TableSkeletonRows columns={["time", "pill", "text", "text", "pill", "badge", "icons"]} />}
                    {!initialLoading && pagedWallets.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                          {lang === "bn" ? "কোনো নম্বর যোগ করা হয়নি।" : "No wallets added yet. Fallback Settings will be used."}
                        </TableCell>
                      </TableRow>
                    )}
                    {pagedWallets.map((w) => (
                      <TableRow key={w.id}>
                        <TableCell className="font-digits text-xs text-muted-foreground">{fmtTime(w.createdAt, lang)}</TableCell>
                        <TableCell><ProviderPill method={w.method as Method} /></TableCell>
                        <TableCell className="font-digits text-sm text-muted-foreground">{w.number}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{w.label}</TableCell>
                        <TableCell><WalletQrCell wallet={w} lang={lang} onChanged={load} /></TableCell>
                        <TableCell>
                          <button type="button" onClick={() => toggleWallet(w)} className="cursor-pointer">
                            <Badge variant={w.isActive ? "success" : "outline"}>
                              {w.isActive ? (lang === "bn" ? "সক্রিয়" : "Active") : (lang === "bn" ? "পজড" : "Paused")}
                            </Badge>
                          </button>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingWallet(w);
                                setWalletForm({
                                  method: w.method as Method,
                                  number: w.number,
                                  label: w.label,
                                });
                                setWalletErrors({});
                                setWalletModalOpen(true);
                              }}
                              className="inline-flex items-center justify-center p-1 text-blue-500 transition-colors hover:text-blue-400"
                              aria-label={lang === "bn" ? "এডিট" : "Edit"}
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ kind: "wallet", item: w })}
                              className="inline-flex items-center justify-center p-1 text-red-500 transition-colors hover:text-red-400"
                              aria-label={lang === "bn" ? "ডিলিট" : "Delete"}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </SectionScaffold>

              {/* Modal: Add / Edit MFS Number */}
              <AppModal
                open={walletModalOpen}
                onOpenChange={(open) => {
                  setWalletModalOpen(open);
                  if (!open) setEditingWallet(null);
                }}
                title={
                  editingWallet
                    ? lang === "bn" ? "MFS নম্বর এডিট করুন" : "Edit MFS Number"
                    : lang === "bn" ? "নতুন MFS নম্বর যোগ করুন" : "Add MFS Provider Number"
                }
                description={
                  lang === "bn"
                    ? "প্রোভাইডার সিলেক্ট করে আপনার পার্সোনাল নম্বর দিন।"
                    : "Select a provider and enter your personal number."
                }
                footer={
                  <>
                    <Button type="button" variant="outline" onClick={() => setWalletModalOpen(false)}>
                      {lang === "bn" ? "বাতিল" : "Cancel"}
                    </Button>
                    <Button type="submit" form="create-wallet-form" loading={busy}>
                      {!busy && (editingWallet ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />)}
                      {busy
                        ? lang === "bn" ? "সেভ হচ্ছে…" : "Saving…"
                        : editingWallet
                          ? lang === "bn" ? "আপডেট করুন" : "Save Changes"
                          : lang === "bn" ? "নম্বর যোগ করুন" : "Add Number"}
                    </Button>
                  </>
                }
              >
                <form id="create-wallet-form" onSubmit={onCreateWallet} className="space-y-4" noValidate>
                  <div className="space-y-2">
                    <Label>{lang === "bn" ? "প্রোভাইডার সিলেক্ট করুন *" : "Select Provider *"}</Label>
                    <div className="grid grid-cols-3 gap-2.5">
                      {METHODS.map((m) => {
                        const active = walletForm.method === m;
                        return (
                          <button
                            key={m}
                            type="button"
                            aria-label={LABEL[m]}
                            onClick={() => {
                              const next = { ...walletForm, method: m };
                              setWalletForm(next);
                              if (next.number.trim()) {
                                const check = createWalletSchema.safeParse(next);
                                setWalletErrors(
                                  check.success ? {} : formatWalletErrors(extractFieldErrors(check.error), next.number, m),
                                );
                              }
                            }}
                            className={`flex h-16 items-center justify-center rounded-xl border p-2.5 transition-all ${
                              active
                                ? "border-[#0a7cff] bg-[#0a7cff]/10 ring-2 ring-[#0a7cff]/25 shadow-sm"
                                : "border-slate-200 bg-slate-50 hover:bg-slate-100 dark:border-slate-700/80 dark:bg-[#131c31] dark:hover:bg-[#19243d]"
                            }`}
                          >
                            <ProviderLogo method={m} size={36} />
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label>{LABEL[walletForm.method]} {lang === "bn" ? "নম্বর *" : "Number *"}</Label>
                      <Input
                        className={`mono ${walletErrors.number ? "input-invalid" : ""}`}
                        value={walletForm.number}
                        onChange={(e) => {
                          const val = e.target.value;
                          const next = { ...walletForm, number: val };
                          setWalletForm(next);
                          if (!val.trim()) {
                            setWalletErrors((prev) => ({ ...prev, number: "" }));
                          } else {
                            const check = createWalletSchema.safeParse(next);
                            setWalletErrors(
                              check.success ? {} : formatWalletErrors(extractFieldErrors(check.error), val),
                            );
                          }
                        }}
                        placeholder={
                          walletForm.method === "bkash"
                            ? "01700000000"
                            : walletForm.method === "nagad"
                              ? "01800000000"
                              : "019000000001"
                        }
                      />
                      {walletErrors.number && <p className="field-error">{walletErrors.number}</p>}
                    </div>
                    <div className="space-y-1.5">
                      <Label>{lang === "bn" ? "লেবেল (চেনার জন্য)" : "Label (Optional note)"}</Label>
                      <Input
                        className={walletErrors.label ? "input-invalid" : ""}
                        value={walletForm.label}
                        onChange={(e) => {
                          const next = { ...walletForm, label: e.target.value };
                          setWalletForm(next);
                          if (next.number.trim()) {
                            const check = createWalletSchema.safeParse(next);
                            setWalletErrors(
                              check.success ? {} : formatWalletErrors(extractFieldErrors(check.error), next.number),
                            );
                          }
                        }}
                        placeholder="Personal"
                      />
                      {walletErrors.label && <p className="field-error">{walletErrors.label}</p>}
                    </div>
                  </div>
                </form>
              </AppModal>
            </>
          )}

          {/* ══════════════════ TAB: TRANSACTIONS ══════════════════ */}
          {tab === "transactions" && (
            <SectionScaffold
              eyebrow={lang === "bn" ? "বিলিং ও পেমেন্ট" : "BILLING & PAYMENTS"}
              title={lang === "bn" ? "লেনদেনের তালিকা" : "Payment Transactions"}
              loading={initialLoading}
              subtitle={
                lang === "bn"
                  ? "সব ওয়েবসাইট থেকে আসা পেমেন্ট সেশন, TrxID এবং ভেরিফিকেশন স্ট্যাটাস।"
                  : "Every payment session across all connected websites, TrxIDs, and verification status."
              }
              action={<TestOrderButton lang={lang} />}
              stats={[
                {
                  label: lang === "bn" ? "মোট ভেরিফাইড" : "Verified Paid",
                  value: `৳${stats.totalPaidVolume}`,
                  sub: lang === "bn" ? `${stats.totalPaidCount} টি অর্ডার` : `${stats.totalPaidCount} orders`,
                  icon: <Check className="h-4 w-4" />,
                  tone: "emerald",
                },
                {
                  label: lang === "bn" ? "পেন্ডিং" : "Pending",
                  value: counts.PENDING ?? 0,
                  sub: lang === "bn" ? "পেমেন্টের অপেক্ষায়" : "Awaiting transfer",
                  icon: <Clock className="h-4 w-4" />,
                  tone: "amber",
                },
                {
                  label: lang === "bn" ? "মেয়াদোত্তীর্ণ" : "Expired",
                  value: counts.EXPIRED ?? 0,
                  sub: lang === "bn" ? "সময় শেষ" : "Timed out",
                  icon: <ShieldAlert className="h-4 w-4" />,
                  tone: "rose",
                },
                {
                  label: lang === "bn" ? "মোট এন্ট্রি" : "Filtered Entries",
                  value: paymentsTotal,
                  sub: lang === "bn" ? "বর্তমান ফিল্টার অনুযায়ী" : "Matching current filter",
                  icon: <ReceiptText className="h-4 w-4" />,
                  tone: "cyan",
                },
              ]}
              filters={
                <>
                  <SearchInput
                    value={filters.q}
                    placeholder={lang === "bn" ? "অর্ডার আইডি, TrxID বা নম্বর খুঁজুন" : "Search order ID, TrxID or number"}
                    clearLabel={lang === "bn" ? "মুছুন" : "Clear"}
                    onSearch={(q) => {
                      setFilters((f) => ({ ...f, q }));
                      setTxPage(1);
                    }}
                  />
                  <Select
                    value={filters.websiteId || "__all__"}
                    onValueChange={(v) => {
                      setFilters({ ...filters, websiteId: v === "__all__" ? "" : v });
                      setTxPage(1);
                    }}
                  >
                    <SelectTrigger className="w-[175px]">
                      <SelectValue placeholder="All websites" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all__">{lang === "bn" ? "সব ওয়েবসাইট" : "All websites"}</SelectItem>
                      {websites.map((w) => (
                        <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Select
                    value={filters.method || "__all__"}
                    onValueChange={(v) => {
                      setFilters({ ...filters, method: v === "__all__" ? "" : v });
                      setTxPage(1);
                      setSmsPage(1);
                    }}
                  >
                    <SelectTrigger className="w-[150px]">
                      <SelectValue placeholder="All providers" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all__">{lang === "bn" ? "সব প্রোভাইডার" : "All providers"}</SelectItem>
                      {METHODS.map((m) => (
                        <SelectItem key={m} value={m}>{providerLabel(m)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Select
                    value={filters.paymentStatus || "__all__"}
                    onValueChange={(v) => {
                      setFilters({ ...filters, paymentStatus: v === "__all__" ? "" : v });
                      setTxPage(1);
                    }}
                  >
                    <SelectTrigger className="w-[155px]">
                      <SelectValue placeholder="All statuses" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all__">{lang === "bn" ? "সব অবস্থা" : "All statuses"}</SelectItem>
                      <SelectItem value="PENDING">{lang === "bn" ? "পেন্ডিং" : "Pending"}</SelectItem>
                      <SelectItem value="PAID">{lang === "bn" ? "পেইড" : "Paid"}</SelectItem>
                      <SelectItem value="EXPIRED">{lang === "bn" ? "মেয়াদোত্তীর্ণ" : "Expired"}</SelectItem>
                    </SelectContent>
                  </Select>
                </>
              }
              pagination={{
                page: txPage,
                pageSize: PAGE_SIZE,
                total: paymentsTotal,
                lang,
                onPageChange: setTxPage,
              }}
            >
              <Table className={listClass}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{lang === "bn" ? "সময়" : "Time"}</TableHead>
                    <TableHead>{lang === "bn" ? "ওয়েবসাইট" : "Source Website"}</TableHead>
                    <TableHead>{lang === "bn" ? "অর্ডার" : "Order"}</TableHead>
                    <TableHead>{lang === "bn" ? "প্রোভাইডার" : "Provider"}</TableHead>
                    <TableHead>{lang === "bn" ? "পরিমাণ" : "Amount"}</TableHead>
                    <TableHead>{lang === "bn" ? "সেন্ডার → রিসিভার" : "From → To"}</TableHead>
                    <TableHead>{lang === "bn" ? "অবস্থা" : "Status"}</TableHead>
                    <TableHead>TrxID</TableHead>
                    <TableHead className="text-right">{lang === "bn" ? "অ্যাকশন" : "Action"}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {initialLoading && <TableSkeletonRows columns={["time", "site", "text", "short", "short", "long", "badge", "text", "buttonAndIcon"]} />}
                  {!initialLoading && payments.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={9} className="py-8 text-center text-muted-foreground">
                        {lang === "bn" ? "কোনো লেনদেন পাওয়া যায়নি।" : "No payments found."}
                      </TableCell>
                    </TableRow>
                  )}
                  {payments.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="font-digits text-xs text-muted-foreground">{fmtTime(p.createdAt, lang)}</TableCell>
                      <TableCell>
                        <PaymentSite
                          payment={p}
                          lang={lang}
                          sub={p.websiteDomain && <div className="text-xs text-muted-foreground">{p.websiteDomain}</div>}
                        />
                      </TableCell>
                      <TableCell className="font-digits text-sm text-muted-foreground">{p.orderId}</TableCell>
                      <TableCell className="text-sm font-medium">{p.method ? providerLabel(p.method as Method) : "—"}</TableCell>
                      <TableCell className="font-digits text-sm text-foreground/90">৳{fmtDigits(p.amount, lang)}</TableCell>
                      <TableCell className="font-digits text-sm text-muted-foreground">{p.senderNumber || "—"} → {p.receiverNumber || "—"}</TableCell>
                      <TableCell>
                        <Badge variant={statusBadgeVariant(p.status)}>
                          {p.status === "paid"
                            ? lang === "bn" ? "পেইড" : "Paid"
                            : p.status === "pending"
                              ? lang === "bn" ? "পেন্ডিং" : "Pending"
                              : lang === "bn" ? "মেয়াদোত্তীর্ণ" : "Expired"}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-digits text-sm text-muted-foreground">{p.trxId ?? "—"}</TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-2">
                          <Button type="button" variant="outline" size="sm" onClick={() => setDetailsId(p.id)}>
                            {p.status === "paid"
                              ? lang === "bn" ? "বিস্তারিত" : "Details"
                              : lang === "bn" ? "অনুমোদন" : "Approve"}
                          </Button>
                          <a
                            href={`/pay/${p.id}?theme=${resolvedTheme}&lang=${lang}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center justify-center p-1 text-blue-500 transition-colors hover:text-blue-400"
                            title={lang === "bn" ? "চেকআউট খুলুন" : "Open checkout"}
                          >
                            <ExternalLink className="h-4 w-4" />
                          </a>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </SectionScaffold>
          )}

          <PaymentDetailsModal
            paymentId={detailsId}
            paid={[...payments, ...dashboard.recentPayments].some((p) => p.id === detailsId && p.status === "paid")}
            lang={lang}
            onClose={() => {
              setDetailsId(null);
              load();
            }}
          />

          <SmsDetailsModal
            sms={viewSms}
            lang={lang}
            statusLabel={smsStatusLabel}
            statusVariant={statusBadgeVariant}
            providerName={viewSms?.method ? providerLabel(viewSms.method as Method) : "—"}
            formatTime={(iso) => fmtTime(iso, lang)}
            onClose={() => setViewSms(null)}
          />

          {/* ══════════════════ TAB: SMS LOGS ══════════════════ */}
          {tab === "sms" && (
            <SectionScaffold
              eyebrow={lang === "bn" ? "সিস্টেম অডিট" : "SYSTEM AUDIT"}
              title={lang === "bn" ? "এসএমএস অডিট লগ" : "Incoming SMS Audit Logs"}
              loading={initialLoading}
              subtitle={
                lang === "bn"
                  ? "অ্যান্ড্রয়েড অ্যাপ থেকে আসা প্রতিটি এসএমএস — অটো-ম্যাচ, পার্সড এবং স্পুফড রিজেকশন।"
                  : "Every SMS received from the Android companion app — matched, parsed, unparsed, and spoof rejections."
              }
              stats={[
                {
                  label: lang === "bn" ? "ম্যাচড এসএমএস" : "Matched SMS",
                  value: smsCounts.MATCHED ?? 0,
                  sub: lang === "bn" ? "পেমেন্ট ভেরিফাইড" : "Claimed by orders",
                  icon: <Check className="h-4 w-4" />,
                  tone: "emerald",
                },
                {
                  label: lang === "bn" ? "পার্সড" : "Parsed",
                  value: smsCounts.PARSED ?? 0,
                  sub: lang === "bn" ? "Quick Verify-এর জন্য রেডি" : "Ready for Quick Verify",
                  icon: <MessageSquareText className="h-4 w-4" />,
                  tone: "amber",
                },
                {
                  label: lang === "bn" ? "রিজেক্টেড" : "Rejected",
                  value: smsCounts.REJECTED ?? 0,
                  sub: lang === "bn" ? "হোয়াইটলিস্টের বাইরের নম্বর" : "Non-whitelisted sender",
                  icon: <ShieldAlert className="h-4 w-4" />,
                  tone: "rose",
                },
                {
                  label: lang === "bn" ? "মোট এসএমএস" : "Filtered Logs",
                  value: smsTotal,
                  sub: lang === "bn" ? "বর্তমান ফিল্টার অনুযায়ী" : "Matching current filter",
                  icon: <Activity className="h-4 w-4" />,
                  tone: "cyan",
                },
              ]}
              filters={
                <>
                  <SearchInput
                    value={filters.smsQ}
                    placeholder={lang === "bn" ? "TrxID, নম্বর বা মেসেজ খুঁজুন" : "Search TrxID, number or message"}
                    clearLabel={lang === "bn" ? "মুছুন" : "Clear"}
                    onSearch={(smsQ) => {
                      setFilters((f) => ({ ...f, smsQ }));
                      setSmsPage(1);
                    }}
                  />
                  <Select
                    value={filters.method || "__all__"}
                    onValueChange={(v) => {
                      setFilters({ ...filters, method: v === "__all__" ? "" : v });
                      setTxPage(1);
                      setSmsPage(1);
                    }}
                  >
                    <SelectTrigger className="w-[150px]">
                      <SelectValue placeholder={lang === "bn" ? "সব প্রোভাইডার" : "All providers"} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all__">{lang === "bn" ? "সব প্রোভাইডার" : "All providers"}</SelectItem>
                      {METHODS.map((m) => (
                        <SelectItem key={m} value={m}>{providerLabel(m)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Select
                    value={filters.smsStatus || "__all__"}
                    onValueChange={(v) => {
                      setFilters({ ...filters, smsStatus: v === "__all__" ? "" : v });
                      setSmsPage(1);
                    }}
                  >
                    <SelectTrigger className="w-[170px]">
                      <SelectValue placeholder={lang === "bn" ? "সব এসএমএস অবস্থা" : "All SMS statuses"} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all__">{lang === "bn" ? "সব এসএমএস অবস্থা" : "All SMS statuses"}</SelectItem>
                      <SelectItem value="PARSED">{lang === "bn" ? "পার্সড" : "Parsed"}</SelectItem>
                      <SelectItem value="MATCHED">{lang === "bn" ? "ম্যাচড" : "Matched"}</SelectItem>
                      <SelectItem value="UNPARSED">{lang === "bn" ? "আনপার্সড" : "Unparsed"}</SelectItem>
                      <SelectItem value="REJECTED">{lang === "bn" ? "রিজেক্টেড" : "Rejected"}</SelectItem>
                    </SelectContent>
                  </Select>
                </>
              }
              pagination={{
                page: smsPage,
                pageSize: PAGE_SIZE,
                total: smsTotal,
                lang,
                onPageChange: setSmsPage,
              }}
            >
              <Table className={listClass}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{lang === "bn" ? "সময়" : "Received"}</TableHead>
                    <TableHead>{lang === "bn" ? "সেন্ডার আইডি" : "Sender ID"}</TableHead>
                    <TableHead>{lang === "bn" ? "অবস্থা" : "Status"}</TableHead>
                    <TableHead>{lang === "bn" ? "প্রোভাইডার" : "Provider"}</TableHead>
                    <TableHead>{lang === "bn" ? "পরিমাণ" : "Amount"}</TableHead>
                    <TableHead>{lang === "bn" ? "নম্বর" : "From"}</TableHead>
                    <TableHead>TrxID</TableHead>
                    <TableHead>{lang === "bn" ? "পেমেন্ট" : "Payment"}</TableHead>
                    <TableHead className="text-right">{lang === "bn" ? "বিস্তারিত" : "Details"}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {initialLoading && <TableSkeletonRows columns={["time", "text", "badge", "short", "short", "text", "text", "text", "iconButton"]} />}
                  {!initialLoading && smsLogs.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={9} className="py-8 text-center text-muted-foreground">
                        {filters.smsQ || filters.smsStatus || filters.method
                          ? lang === "bn" ? "কোনো এসএমএস পাওয়া যায়নি।" : "No SMS found."
                          : lang === "bn" ? "এখনো কোনো এসএমএস লগ নেই।" : "No SMS logs yet."}
                      </TableCell>
                    </TableRow>
                  )}
                  {smsLogs.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="font-digits text-xs text-muted-foreground">{fmtTime(s.createdAt, lang)}</TableCell>
                      <TableCell className="font-digits text-sm text-muted-foreground">{s.senderId}</TableCell>
                      <TableCell>
                        <Badge variant={statusBadgeVariant(s.status)}>
                          {smsStatusLabel(s.status)}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm font-medium">{s.method ? providerLabel(s.method as Method) : "—"}</TableCell>
                      <TableCell className="font-digits text-sm">{s.amount ? `৳${fmtDigits(s.amount, lang)}` : "—"}</TableCell>
                      <TableCell className="font-digits text-sm text-muted-foreground">{s.fromNumber ?? "—"}</TableCell>
                      <TableCell className="font-digits text-sm text-muted-foreground">{s.trxId ?? "—"}</TableCell>
                      <TableCell className="font-digits text-sm text-muted-foreground" title={s.matchedPaymentId ?? ""}>{short(s.matchedPaymentId)}</TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          onClick={() => setViewSms(s)}
                          title={lang === "bn" ? "বিস্তারিত দেখুন" : "View details"}
                          aria-label={lang === "bn" ? "বিস্তারিত দেখুন" : "View details"}
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </SectionScaffold>
          )}

          {/* ══════════════════ TAB: SETTINGS ══════════════════ */}
          {tab === "notifications" && (
            <NotificationsSection lang={lang} version={notifVersion} markRead={markNotificationsRead} />
          )}

          {tab === "settings" && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <div className="mb-1.5 inline-flex items-center gap-2 rounded-full border border-border bg-card/70 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#0a7cff]" />
                    {lang === "bn" ? "সিস্টেম কনফিগারেশন" : "SYSTEM CONFIGURATION"}
                  </div>
                  <h1 className="text-2xl font-bold tracking-tight">
                    {lang === "bn" ? "সিস্টেম ও পেমেন্ট সেটিংস" : "System & Payment Settings"}
                  </h1>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {lang === "bn"
                      ? "পেমেন্টের সময়সীমা, অটো-ম্যাচ উইন্ডো এবং অ্যান্ড্রয়েড এসএমএস অ্যাপ কনফিগারেশন পরিচালনা করুন।"
                      : "Manage payment expiry, auto-match window, and Android SMS companion settings."}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <Card>
                  <CardHeader className="flex-row flex-wrap items-start justify-between gap-2 space-y-0">
                    <div>
                      <CardTitle className="text-base">
                        {lang === "bn" ? "পেমেন্ট সময়সীমা ও অটো-ম্যাচ" : "Payment Timing & Auto-Match"}
                      </CardTitle>
                      <CardDescription className="mt-1">
                        {lang === "bn"
                          ? "প্রতিটি পেমেন্ট সেশন কতক্ষণ সক্রিয় থাকবে এবং কত সময়ের মধ্যে আসা SMS অটো-ম্যাচ হবে তা নির্ধারণ করুন।"
                          : "Configure how long checkout sessions stay active and the time window for automatic SMS matching."}
                      </CardDescription>
                    </div>
                    <Badge variant="outline" className="font-digits text-xs">
                      {settingsLoading ? (
                        <SkeletonText className="w-14" />
                      ) : settings.source === "database" ? (
                        lang === "bn" ? "ডাটাবেজ" : "Database"
                      ) : (
                        lang === "bn" ? ".env ডিফল্ট" : ".env defaults"
                      )}
                    </Badge>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded-xl border border-border bg-muted/20 px-4 py-3">
                        <div className="text-xs text-muted-foreground">
                          {lang === "bn" ? "পেমেন্টের মেয়াদ" : "Payment Expiry"}
                        </div>
                        <div className="font-digits mt-1 text-lg font-semibold">
                          {settingsLoading ? (
                            <SkeletonText />
                          ) : !settings.paymentTtlMinutes ? (
                            "—"
                          ) : (
                            `${fmtDigits(settings.paymentTtlMinutes, lang)} ${lang === "bn" ? "মিনিট" : "min"}`
                          )}
                        </div>
                      </div>
                      <div className="rounded-xl border border-border bg-muted/20 px-4 py-3">
                        <div className="text-xs text-muted-foreground">
                          {lang === "bn" ? "অটো-ম্যাচ সময়সীমা" : "Auto-Match Window"}
                        </div>
                        <div className="font-digits mt-1 text-lg font-semibold">
                          {settingsLoading ? (
                            <SkeletonText />
                          ) : !settings.matchWindowMinutes ? (
                            "—"
                          ) : (
                            `${fmtDigits(settings.matchWindowMinutes, lang)} ${lang === "bn" ? "মিনিট" : "min"}`
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <span className="font-digits text-xs text-muted-foreground">
                        {settingsLoading
                          ? <SkeletonText className="w-44" />
                          : !settings.paymentTtlMinutes
                          ? lang === "bn" ? "লোড করা যায়নি" : "Could not load"
                          : settings.updatedAt
                          ? `${lang === "bn" ? "সর্বশেষ আপডেট:" : "Last updated:"} ${fmtTime(settings.updatedAt, lang)}`
                          : lang === "bn" ? "এখনো সেভ করা হয়নি" : "Using default configuration"}
                      </span>
                      <Button
                        type="button"
                        disabled={settingsLoading || !settings.paymentTtlMinutes}
                        onClick={() => {
                          setTimingForm({
                            paymentTtlMinutes: settings.paymentTtlMinutes,
                            matchWindowMinutes: settings.matchWindowMinutes,
                          });
                          setSettingsErrors({});
                          setTimingModalOpen(true);
                        }}
                      >
                        <Pencil className="h-4 w-4" />
                        {lang === "bn" ? "পরিবর্তন করুন" : "Edit Timing"}
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">
                      {lang === "bn" ? "অ্যান্ড্রয়েড অ্যাপ ও SMS ইনজেশন" : "Android Companion & SMS Ingest"}
                    </CardTitle>
                    <CardDescription className="mt-1">
                      {lang === "bn"
                        ? "আপনার অ্যান্ড্রয়েড অ্যাপ থেকে ইনকামিং SMS পাঠাতে এই এন্ডপয়েন্ট ও সিকিউরিটি হেডার ব্যবহার করুন।"
                        : "Use this endpoint and security headers in your Android companion app to forward incoming MFS SMS."}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="space-y-1.5">
                      <Label>{lang === "bn" ? "অ্যাপ সেটআপ কোড" : "App Setup Code"}</Label>
                      <p className="text-xs text-muted-foreground">
                        {lang === "bn"
                          ? "ফোনের ব্রাউজারে এই পেজ খুলে কোডটি কপি করে অ্যাপে পেস্ট করুন। এতে গোপন কী আছে, কাউকে দেবেন না।"
                          : "Open this page in the phone's browser, copy the code and paste it into the app. It contains secret keys, never share it."}
                      </p>
                      <Button type="button" variant="outline" size="sm" loading={copyingConfig} onClick={copyAppConfig}>
                        {copiedId === "app-config" ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                        {lang === "bn" ? "সেটআপ কোড কপি করুন" : "Copy setup code"}
                      </Button>
                    </div>

                    <div className="space-y-1.5">
                      <Label>{lang === "bn" ? "SMS ইনজেশন এন্ডপয়েন্ট" : "SMS Ingest Endpoint"}</Label>
                      <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2">
                        <code className="flex-1 truncate font-mono text-xs">
                          {hydrated ? `${window.location.origin}/api/sms/ingest` : "/api/sms/ingest"}
                        </code>
                        <button
                          type="button"
                          onClick={() =>
                            copyText(
                              `${window.location.origin}/api/sms/ingest`,
                              "sms-ingest-url",
                            )
                          }
                          className="p-1 text-muted-foreground transition-colors hover:text-foreground"
                          title={lang === "bn" ? "কপি করুন" : "Copy"}
                        >
                          {copiedId === "sms-ingest-url" ? (
                            <Check className="h-4 w-4 text-emerald-500" />
                          ) : (
                            <Copy className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label>{lang === "bn" ? "প্রয়োজনীয় হেডার (HMAC ভেরিফিকেশন)" : "Required Headers (HMAC Verification)"}</Label>
                      <div className="flex flex-wrap gap-1.5">
                        {["x-api-key", "x-signature", "x-timestamp"].map((h) => (
                          <code key={h} className="rounded-md border border-border bg-muted/40 px-2 py-1 font-mono text-xs">
                            {h}
                          </code>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label>{lang === "bn" ? "অনুমোদিত সেন্ডার আইডি (Whitelist)" : "Whitelisted Sender IDs"}</Label>
                      <div className="flex flex-wrap gap-1.5">
                        {["bKash", "BKASH", "Nagad", "NAGAD", "16216", "Rocket", "ROCKET"].map((sid) => (
                          <Badge key={sid} variant="outline" className="font-mono text-xs">
                            {sid}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <Card className="lg:col-span-2">
                  <CardHeader>
                    <CardTitle className="text-base">
                      {lang === "bn" ? "ডিসপ্লে ও ইন্টারফেস পছন্দসমূহ" : "Display & Interface Preferences"}
                    </CardTitle>
                    <CardDescription className="mt-1">
                      {lang === "bn"
                        ? "অ্যাডমিন প্যানেলের ভাষা, থিম এবং লাইভ ডাটা রিফ্রেশ নিয়ন্ত্রণ করুন।"
                        : "Customize admin panel language, theme mode, and live data auto-refresh."}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <div className="flex items-center justify-between rounded-xl border border-border bg-muted/20 px-4 py-3">
                        <div>
                          <div className="text-sm font-medium">{lang === "bn" ? "ভাষা" : "Language"}</div>
                          <div className="text-xs text-muted-foreground">
                            {lang === "bn" ? "বাংলা নির্বাচিত" : "English selected"}
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setLang(lang === "bn" ? "en" : "bn")}
                        >
                          <Languages className="h-3.5 w-3.5" />
                          {lang === "bn" ? "English" : "বাংলা"}
                        </Button>
                      </div>

                      <div className="flex items-center justify-between rounded-xl border border-border bg-muted/20 px-4 py-3">
                        <div>
                          <div className="text-sm font-medium">{lang === "bn" ? "থিম মোড" : "Theme Mode"}</div>
                          <div className="text-xs text-muted-foreground">
                            {theme === "system"
                              ? lang === "bn" ? "সিস্টেম অনুযায়ী" : "System default"
                              : theme === "dark"
                                ? lang === "bn" ? "ডার্ক মোড" : "Dark mode"
                                : lang === "bn" ? "লাইট মোড" : "Light mode"}
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            setTheme((t) => (t === "system" ? "light" : t === "light" ? "dark" : "system"))
                          }
                        >
                          {resolvedTheme === "dark" ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
                          {theme === "system"
                            ? lang === "bn" ? "সিস্টেম" : "System"
                            : theme === "dark"
                              ? lang === "bn" ? "ডার্ক" : "Dark"
                              : lang === "bn" ? "লাইট" : "Light"}
                        </Button>
                      </div>

                      <div className="flex items-center justify-between rounded-xl border border-border bg-muted/20 px-4 py-3">
                        <div>
                          <div className="text-sm font-medium">{lang === "bn" ? "লাইভ রিফ্রেশ" : "Live Refresh"}</div>
                          <div className="text-xs text-muted-foreground">
                            {autoRefresh
                              ? lang === "bn" ? "রিয়েল-টাইম লাইভ স্ট্রিম চালু" : "Real-time live stream on"
                              : lang === "bn" ? "বন্ধ আছে" : "Paused"}
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant={autoRefresh ? "default" : "outline"}
                          size="sm"
                          onClick={() => setLiveModalOpen(true)}
                        >
                          {autoRefresh
                            ? lang === "bn" ? "চালু" : "On"
                            : lang === "bn" ? "বন্ধ" : "Off"}
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>

              <BrandSettingsCard lang={lang} />

              {/* Modal: Edit Timing Settings */}
              <AppModal
                open={timingModalOpen}
                onOpenChange={setTimingModalOpen}
                title={lang === "bn" ? "সময়সীমা পরিবর্তন করুন" : "Edit Timing Settings"}
                description={
                  lang === "bn" ? (
                    <>
                      পেমেন্টের মেয়াদ ও অটো-ম্যাচ সময়সীমা (<span className="font-digits">১</span> থেকে{" "}
                      <span className="font-digits">১৪৪০</span> মিনিট) নির্ধারণ করুন।
                    </>
                  ) : (
                    "Configure payment expiry and auto-match window (1 to 1440 minutes)."
                  )
                }
                footer={
                  <>
                    <Button type="button" variant="outline" onClick={() => setTimingModalOpen(false)}>
                      {lang === "bn" ? "বাতিল" : "Cancel"}
                    </Button>
                    <Button type="submit" form="timing-settings-form" loading={settingsSaving}>
                      {settingsSaving
                        ? lang === "bn" ? "সেভ হচ্ছে…" : "Saving…"
                        : lang === "bn" ? "সেটিংস সেভ করুন" : "Save Settings"}
                    </Button>
                  </>
                }
              >
                <form id="timing-settings-form" onSubmit={onSaveSettings} className="space-y-4" noValidate>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label>{lang === "bn" ? "পেমেন্টের মেয়াদ (মিনিট)" : "Payment Expiry (minutes)"}</Label>
                      <Input
                        type="number"
                        min={1}
                        max={1440}
                        className={`font-digits ${settingsErrors.paymentTtlMinutes ? "input-invalid" : ""}`}
                        value={timingForm.paymentTtlMinutes}
                        onChange={(e) => {
                          setTimingForm({ ...timingForm, paymentTtlMinutes: e.target.value });
                          if (settingsErrors.paymentTtlMinutes) setSettingsErrors({ ...settingsErrors, paymentTtlMinutes: "" });
                        }}
                      />
                      {settingsErrors.paymentTtlMinutes && <p className="field-error">{settingsErrors.paymentTtlMinutes}</p>}
                    </div>
                    <div className="space-y-1.5">
                      <Label>{lang === "bn" ? "অটো-ম্যাচ সময়সীমা (মিনিট)" : "Auto-Match Window (minutes)"}</Label>
                      <Input
                        type="number"
                        min={1}
                        max={1440}
                        className={`font-digits ${settingsErrors.matchWindowMinutes ? "input-invalid" : ""}`}
                        value={timingForm.matchWindowMinutes}
                        onChange={(e) => {
                          setTimingForm({ ...timingForm, matchWindowMinutes: e.target.value });
                          if (settingsErrors.matchWindowMinutes) setSettingsErrors({ ...settingsErrors, matchWindowMinutes: "" });
                        }}
                      />
                      {settingsErrors.matchWindowMinutes && <p className="field-error">{settingsErrors.matchWindowMinutes}</p>}
                    </div>
                  </div>
                </form>
              </AppModal>

              {/* Modal: Toggle Live Auto-Refresh */}
              <AppModal
                open={liveModalOpen}
                onOpenChange={setLiveModalOpen}
                title={lang === "bn" ? "লাইভ অটো-রিফ্রেশ" : "Live Auto-Refresh"}
                description={
                  autoRefresh
                    ? lang === "bn"
                      ? "বর্তমানে রিয়েল-টাইম স্ট্রিমের মাধ্যমে নতুন লেনদেন ও SMS তাৎক্ষণিকভাবে আপডেট হচ্ছে। আপনি কি এটি বন্ধ করতে চান?"
                      : "Dashboard data currently updates instantaneously via real-time stream. Do you want to pause it?"
                    : lang === "bn"
                      ? "লাইভ অটো-রিফ্রেশ চালু করলে নতুন লেনদেন ও SMS আসার সাথে সাথেই আপডেট হবে।"
                      : "Enabling live auto-refresh updates transactions and SMS logs instantaneously."
                }
                maxWidthClass="max-w-md"
                footer={
                  <>
                    <Button type="button" variant="outline" onClick={() => setLiveModalOpen(false)}>
                      {lang === "bn" ? "বাতিল" : "Cancel"}
                    </Button>
                    <Button
                      type="button"
                      variant={autoRefresh ? "destructive" : "default"}
                      onClick={() => {
                        const next = !autoRefresh;
                        setAutoRefresh(next);
                        setLiveModalOpen(false);
                        toast.success(
                          next
                            ? lang === "bn" ? "লাইভ রিফ্রেশ চালু হয়েছে।" : "Live refresh enabled."
                            : lang === "bn" ? "লাইভ রিফ্রেশ বন্ধ করা হয়েছে।" : "Live refresh paused.",
                        );
                      }}
                    >
                      {autoRefresh
                        ? lang === "bn" ? "হ্যাঁ, বন্ধ করুন" : "Yes, Turn Off"
                        : lang === "bn" ? "হ্যাঁ, চালু করুন" : "Yes, Turn On"}
                    </Button>
                  </>
                }
              >
                <p className="text-sm text-muted-foreground">
                  {autoRefresh
                    ? lang === "bn" ? "বন্ধ করলে প্রয়োজন অনুযায়ী ম্যানুয়ালি রিফ্রেশ করতে পারবেন।" : "When paused, you can refresh manually whenever needed."
                    : lang === "bn" ? "নতুন পেমেন্ট ও এসএমএস তাৎক্ষণিক দেখার জন্য এটি চালু রাখা সুবিধাজনক।" : "Keeping this enabled is recommended for real-time payment monitoring."}
                </p>
              </AppModal>
            </div>
          )}
        </div>
      </div>

      {/* Common Delete Confirmation Modal */}
      <ConfirmModal
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={
          deleteTarget?.kind === "website"
            ? lang === "bn" ? "API Key মুছে ফেলবেন?" : "Delete API Key?"
            : lang === "bn" ? "নম্বরটি মুছে ফেলবেন?" : "Delete Number?"
        }
        description={
          deleteTarget?.kind === "website"
            ? lang === "bn"
              ? `"${deleteTarget.item.name}" মুছে ফেললে এটি দিয়ে নতুন পেমেন্ট তৈরি করা যাবে না।`
              : `Deleting "${deleteTarget.item.name}" will stop new payments using this API key.`
            : deleteTarget?.kind === "wallet"
              ? lang === "bn"
                ? `${LABEL[deleteTarget.item.method as Method]} নম্বর (${deleteTarget.item.number}) স্থায়ীভাবে মুছে ফেলা হবে।`
                : `This will permanently remove ${LABEL[deleteTarget.item.method as Method]} number ${deleteTarget.item.number}.`
              : ""
        }
        cancelLabel={lang === "bn" ? "বাতিল" : "Cancel"}
        confirmLabel={lang === "bn" ? "হ্যাঁ, মুছুন" : "Yes, Delete"}
        loading={deleting}
        onConfirm={confirmDelete}
      />

    </div>
  );
}
