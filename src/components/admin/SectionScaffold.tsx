"use client";

import * as React from "react";
import { PaginationBar } from "@/components/ui/pagination-bar";
import { Skeleton } from "@/components/ui/skeleton";
import { fmtDigits } from "@/lib/utils";

export type StatTone = "emerald" | "amber" | "rose" | "cyan" | "blue" | "bkash" | "nagad" | "rocket";

export interface StatCardItem {
  label: string;
  value: string | number;
  sub: string;
  icon: React.ReactNode;
  tone: StatTone;
}

const TONE_STYLES: Record<
  StatTone,
  { card: string; icon: string; bar: string }
> = {
  emerald: {
    card: "bg-gradient-to-br from-emerald-500/[0.09] via-card to-card border-emerald-500/20",
    icon: "bg-emerald-500 text-white shadow-emerald-500/30",
    bar: "from-emerald-400/70 via-emerald-500/30 to-transparent",
  },
  amber: {
    card: "bg-gradient-to-br from-amber-500/[0.09] via-card to-card border-amber-500/20",
    icon: "bg-amber-500 text-white shadow-amber-500/30",
    bar: "from-amber-400/70 via-amber-500/30 to-transparent",
  },
  rose: {
    card: "bg-gradient-to-br from-rose-500/[0.09] via-card to-card border-rose-500/20",
    icon: "bg-rose-500 text-white shadow-rose-500/30",
    bar: "from-rose-400/70 via-rose-500/30 to-transparent",
  },
  cyan: {
    card: "bg-gradient-to-br from-cyan-500/[0.09] via-card to-card border-cyan-500/20",
    icon: "bg-cyan-500 text-white shadow-cyan-500/30",
    bar: "from-cyan-400/70 via-cyan-500/30 to-transparent",
  },
  blue: {
    card: "bg-gradient-to-br from-blue-500/[0.09] via-card to-card border-blue-500/20",
    icon: "bg-gradient-to-r from-[#0a7cff] to-[#0b35c8] text-white shadow-blue-500/30",
    bar: "from-blue-400/50 via-blue-500/20 to-transparent",
  },
  bkash: {
    card: "bg-gradient-to-br from-[#e2136e]/[0.11] via-card to-card border-[#e2136e]/25",
    icon: "bg-[#e2136e] text-white shadow-[#e2136e]/30",
    bar: "from-[#e2136e]/60 via-[#e2136e]/20 to-transparent",
  },
  nagad: {
    card: "bg-gradient-to-br from-[#f6921e]/[0.11] via-card to-card border-[#f6921e]/25",
    icon: "bg-[#f6921e] text-white shadow-[#f6921e]/30",
    bar: "from-[#f6921e]/60 via-[#f6921e]/20 to-transparent",
  },
  rocket: {
    card: "bg-gradient-to-br from-[#8c3494]/[0.14] via-card to-card border-[#8c3494]/30",
    icon: "bg-[#8c3494] text-white shadow-[#8c3494]/30",
    bar: "from-[#8c3494]/60 via-[#8c3494]/25 to-transparent",
  },
};

export function StatGlowGrid({
  items,
  lang = "en",
  loading = false,
}: {
  items: StatCardItem[];
  lang?: "en" | "bn";
  loading?: boolean;
}) {
  return (
    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((item, i) => {
        const s = TONE_STYLES[item.tone];
        return (
          <div
            key={i}
            className={`relative overflow-hidden rounded-xl border px-3.5 py-2.5 shadow-sm ${s.card}`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11.5px] font-semibold text-muted-foreground">{item.label}</div>
              <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full shadow-sm ${s.icon}`}>
                {item.icon}
              </div>
            </div>
            {loading ? (
              <>
                <Skeleton className="mt-2 h-6 w-16" />
                <Skeleton className="mt-1.5 h-3 w-24" />
              </>
            ) : (
              <>
                <div className="font-digits mt-1 text-xl font-extrabold leading-tight tracking-tight text-foreground">
                  {fmtDigits(item.value, lang)}
                </div>
                <div className="mt-0.5 text-[11px] text-muted-foreground">{fmtDigits(item.sub, lang)}</div>
              </>
            )}
            <div className={`absolute bottom-0 left-0 right-0 h-[1px] bg-gradient-to-r ${s.bar}`} />
          </div>
        );
      })}
    </div>
  );
}

interface SectionScaffoldProps {
  eyebrow: string;
  title: string;
  subtitle: string;
  lang?: "en" | "bn";
  loading?: boolean;
  action?: React.ReactNode;
  stats: StatCardItem[];
  filters?: React.ReactNode;
  children: React.ReactNode;
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
    lang: "en" | "bn";
    onPageChange: (page: number) => void;
  };
}

export function SectionScaffold({
  eyebrow,
  title,
  subtitle,
  lang,
  loading = false,
  action,
  stats,
  filters,
  children,
  pagination,
}: SectionScaffoldProps) {
  const effectiveLang = lang ?? pagination?.lang ?? "en";
  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground shadow-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-primary" />
            <span>{eyebrow}</span>
          </div>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-foreground">{title}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{subtitle}</p>
        </div>
        {action && <div>{action}</div>}
      </div>

      {/* 4 Stat Glow Cards */}
      <StatGlowGrid items={stats} lang={effectiveLang} loading={loading} />

      {/* Filter Bar */}
      {filters && <div className="flex flex-wrap items-center gap-2.5">{filters}</div>}

      {/* Unified Table + Pagination Card */}
      <div className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm [&>div:first-child]:rounded-none [&>div:first-child]:border-0 [&>div:first-child]:shadow-none">
        {loading ? (
          <div className="space-y-3 p-4">
            <Skeleton className="h-9 w-full rounded-lg" />
            {Array.from({ length: 5 }).map((_, idx) => (
              <Skeleton key={idx} className="h-11 w-full rounded-lg" />
            ))}
          </div>
        ) : (
          <>
            {children}
            {pagination && (
              <PaginationBar
                page={pagination.page}
                pageSize={pagination.pageSize}
                total={pagination.total}
                lang={pagination.lang}
                onPageChange={pagination.onPageChange}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
