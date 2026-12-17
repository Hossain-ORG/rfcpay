"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { fmtDigits } from "@/lib/utils";

interface PaginationBarProps {
  page: number;
  pageSize: number;
  total: number;
  lang: "en" | "bn";
  onPageChange: (page: number) => void;
}

export function PaginationBar({ page, pageSize, total, lang, onPageChange }: PaginationBarProps) {
  if (total <= pageSize) return null;

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);

  const pages: (number | "dots")[] = [];
  if (totalPages <= 5) {
    for (let i = 1; i <= totalPages; i++) pages.push(i);
  } else {
    pages.push(1);
    if (safePage > 3) pages.push("dots");
    const start = Math.max(2, safePage - 1);
    const end = Math.min(totalPages - 1, safePage + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (safePage < totalPages - 2) pages.push("dots");
    pages.push(totalPages);
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 bg-muted/20 px-4 py-3 text-xs dark:bg-white/[0.015]">
      <div className="font-digits font-medium text-muted-foreground">
        {lang === "bn"
          ? `পৃষ্ঠা ${fmtDigits(safePage, lang)} / ${fmtDigits(totalPages, lang)} · মোট ${fmtDigits(total, lang)}টি`
          : `Page ${safePage} / ${totalPages} · Total ${total}`}
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          className="inline-flex h-8 items-center gap-1 rounded-full border border-border/70 bg-muted/40 px-3 text-xs font-semibold text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-40 dark:bg-white/[0.04]"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          <span>{lang === "bn" ? "আগের" : "Prev"}</span>
        </button>

        {pages.map((p, idx) =>
          p === "dots" ? (
            <span key={`d-${idx}`} className="px-1.5 text-muted-foreground">
              …
            </span>
          ) : (
            <button
              key={p}
              type="button"
              onClick={() => onPageChange(p)}
              className={`font-digits inline-flex h-8 min-w-[32px] items-center justify-center rounded-lg px-2 text-xs font-bold transition-all ${
                p === safePage
                  ? "bg-gradient-to-r from-[#0a7cff] to-[#0b35c8] text-white shadow-[0_0_12px_rgba(10,124,255,0.4)]"
                  : "border border-border/70 bg-muted/40 text-foreground hover:bg-accent dark:bg-white/[0.04]"
              }`}
            >
              {fmtDigits(p, lang)}
            </button>
          ),
        )}

        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
          className="inline-flex h-8 items-center gap-1 rounded-full border border-border/70 bg-muted/40 px-3 text-xs font-semibold text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-40 dark:bg-white/[0.04]"
        >
          <span>{lang === "bn" ? "পরের" : "Next"}</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
