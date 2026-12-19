"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, BellDot, CalendarClock, Check, CheckCheck, CreditCard, KeyRound, MailOpen, MessageSquareText, ReceiptText, Settings } from "lucide-react";
import { SectionScaffold } from "@/components/admin/SectionScaffold";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 10;

type Filter = "all" | "unread" | "read";

interface NotificationRow {
  id: string;
  type: string;
  titleEn: string;
  titleBn: string;
  bodyEn: string;
  bodyBn: string;
  href: string;
  seen: boolean;
  at: number;
}

const fmtTime = (at: number, lang: "en" | "bn") =>
  new Date(at).toLocaleString(lang === "bn" ? "bn-BD" : "en-US", { dateStyle: "medium", timeStyle: "short" });

function TypeIcon({ type }: { type: string }) {
  const cls = "h-4 w-4";
  if (type === "payment") return <ReceiptText className={cls} />;
  if (type === "sms") return <MessageSquareText className={cls} />;
  if (type === "wallet") return <CreditCard className={cls} />;
  if (type === "website") return <KeyRound className={cls} />;
  return <Settings className={cls} />;
}

/**
 * Every notification, filtered by read / unread, with the counts of each.
 * `version` changes when a notification arrives or is read elsewhere (the bell), so the list reloads.
 * `markRead` is the console's: it updates the bell and tells the server.
 */
export function NotificationsSection({
  lang,
  version,
  markRead,
}: {
  lang: "en" | "bn";
  version: number;
  markRead: (id?: string) => Promise<void>;
}) {
  const t = (bn: string, en: string) => (lang === "bn" ? bn : en);
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<NotificationRow[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState({ all: 0, unread: 0, read: 0, today: 0 });
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const q = new URLSearchParams({ filter, page: String(page), pageSize: String(PAGE_SIZE) });
    try {
      const res = await fetch(`/api/admin/notifications?${q}`, { cache: "no-store" });
      if (!res.ok) return;
      const d = await res.json();
      setRows(d.notifications);
      setTotal(d.total);
      setCounts(d.counts);
    } catch {
      // Kept as it was; the next live event tries again.
    } finally {
      setLoading(false);
    }
  }, [filter, page]);

  useEffect(() => {
    void load();
  }, [load, version]);

  // A page emptied by marking its rows read (in the unread filter) steps back.
  useEffect(() => {
    const last = Math.max(1, Math.ceil(total / PAGE_SIZE));
    if (page > last) setPage(last);
  }, [total, page]);

  /** The console bumps `version` once the server has it, which reloads this list. */
  const read = (id?: string) => void markRead(id);

  return (
    <SectionScaffold
      eyebrow={t("সিস্টেম অ্যালার্ট", "SYSTEM ALERTS")}
      title={t("নোটিফিকেশন", "Notifications")}
      subtitle={t(
        "সব নোটিফিকেশন এক জায়গায়। ৯০ দিনের পুরোনো নোটিফিকেশন নিজে থেকেই মুছে যায়।",
        "Every notification in one place. Notifications older than 90 days are removed automatically.",
      )}
      lang={lang}
      loading={loading}
      action={
        counts.unread > 0 ? (
          <Button type="button" onClick={() => read()}>
            <CheckCheck className="h-4 w-4" />
            {t("সব পড়া হয়েছে", "Mark all as read")}
          </Button>
        ) : undefined
      }
      stats={[
        {
          label: t("মোট নোটিফিকেশন", "All notifications"),
          value: counts.all,
          sub: t("শেষ ৯০ দিনের", "From the last 90 days"),
          icon: <Bell className="h-4 w-4" />,
          tone: "blue",
        },
        {
          label: t("পড়া হয়নি", "Unread"),
          value: counts.unread,
          sub: t("এখনো দেখা হয়নি", "Not opened yet"),
          icon: <BellDot className="h-4 w-4" />,
          tone: "rose",
        },
        {
          label: t("পড়া হয়েছে", "Read"),
          value: counts.read,
          sub: t("দেখা হয়ে গেছে", "Already seen"),
          icon: <MailOpen className="h-4 w-4" />,
          tone: "emerald",
        },
        {
          label: t("আজকের", "Today"),
          value: counts.today,
          sub: t("আজ এসেছে", "Arrived today"),
          icon: <CalendarClock className="h-4 w-4" />,
          tone: "cyan",
        },
      ]}
      filters={
        <Select
          value={filter}
          onValueChange={(v) => {
            setFilter(v as Filter);
            setPage(1);
          }}
        >
          <SelectTrigger className="w-[170px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("সব নোটিফিকেশন", "All notifications")}</SelectItem>
            <SelectItem value="unread">{t("পড়া হয়নি", "Unread")}</SelectItem>
            <SelectItem value="read">{t("পড়া হয়েছে", "Read")}</SelectItem>
          </SelectContent>
        </Select>
      }
      pagination={{ page, pageSize: PAGE_SIZE, total, lang, onPageChange: setPage }}
    >
      <div className="divide-y divide-border/60">
        {loading &&
          Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="flex items-center gap-3 px-5 py-4">
              <Skeleton className="h-9 w-9 rounded-lg" />
              <div className="flex-1 space-y-2">
                <SkeletonText className="w-48" />
                <SkeletonText className="w-72" />
              </div>
            </div>
          ))}
        {!loading && rows.length === 0 && (
          <div className="px-5 py-12 text-center text-sm text-muted-foreground">
            {filter === "unread"
              ? t("পড়া হয়নি এমন কোনো নোটিফিকেশন নেই।", "No unread notifications.")
              : filter === "read"
                ? t("পড়া হয়েছে এমন কোনো নোটিফিকেশন নেই।", "No read notifications.")
                : t("এখনো কোনো নোটিফিকেশন নেই।", "No notifications yet.")}
          </div>
        )}
        {!loading &&
          rows.map((n) => (
            <div
              key={n.id}
              className={cn("flex items-start gap-3 px-5 py-3.5 transition-colors hover:bg-accent/40", !n.seen && "bg-[#0a7cff]/[0.05]")}
            >
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0a7cff]/10 text-[#0a7cff]">
                <TypeIcon type={n.type} />
              </span>
              <button
                type="button"
                className="min-w-0 flex-1 text-left"
                onClick={() => {
                  if (!n.seen) void markRead(n.id);
                  router.push(n.href);
                }}
              >
                <span className={cn("flex items-center gap-2 text-sm text-foreground", n.seen ? "font-medium" : "font-bold")}>
                  {lang === "bn" ? n.titleBn : n.titleEn}
                  {!n.seen && <span className="h-2 w-2 shrink-0 rounded-full bg-[#0a7cff]" />}
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{lang === "bn" ? n.bodyBn : n.bodyEn}</span>
                <span className="font-digits mt-1 block text-[11px] text-muted-foreground/80">{fmtTime(n.at, lang)}</span>
              </button>
              <div className="shrink-0 self-center">
                {n.seen ? (
                  <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                    <Check className="h-3.5 w-3.5" />
                    {t("পড়া হয়েছে", "Read")}
                  </span>
                ) : (
                  <Button type="button" variant="outline" size="sm" onClick={() => read(n.id)}>
                    <Check className="h-3.5 w-3.5" />
                    {t("পড়া হয়েছে", "Mark as read")}
                  </Button>
                )}
              </div>
            </div>
          ))}
      </div>
    </SectionScaffold>
  );
}
