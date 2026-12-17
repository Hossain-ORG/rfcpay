"use client";

import { bdDate } from "@/lib/payments/dashboard";
import { useEffect, useRef, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fmtDigits } from "@/lib/utils";

export type DashPeriod = "all" | "day" | "month" | "year";

interface DashboardDatePickerProps {
  period: DashPeriod;
  onPeriodChange: (p: DashPeriod) => void;
  day: string;
  onDayChange: (v: string) => void;
  month: string;
  onMonthChange: (v: string) => void;
  year: string;
  onYearChange: (v: string) => void;
  lang: "en" | "bn";
}

const MONTHS_BN_SHORT = ["জানু", "ফেব", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্ট", "অক্টো", "নভেম্বর", "ডিসে"];
const MONTHS_EN_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_BN_FULL = [
  "জানুয়ারি",
  "ফেব্রুয়ারি",
  "মার্চ",
  "এপ্রিল",
  "মে",
  "জুন",
  "জুলাই",
  "আগস্ট",
  "সেপ্টেম্বর",
  "অক্টোবর",
  "নভেম্বর",
  "ডিসেম্বর",
];
const MONTHS_EN_FULL = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const WEEKDAYS_BN = ["রবি", "সোম", "মঙ্গল", "বুধ", "বৃহঃ", "শুক্র", "শনি"];
const WEEKDAYS_EN = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

export function DashboardDatePicker({
  period,
  onPeriodChange,
  day,
  onDayChange,
  month,
  onMonthChange,
  year,
  onYearChange,
  lang,
}: DashboardDatePickerProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const now = new Date();
  const currentYearNum = now.getFullYear();
  const currentMonthIdx = now.getMonth();
  const minYearNum = currentYearNum - 6;
  const yearsList = Array.from({ length: 7 }, (_, i) => String(currentYearNum - i));

  // View state for Day calendar (which month/year is currently browsed)
  const [viewYear, setViewYear] = useState(() => Number(day.slice(0, 4)) || currentYearNum);
  const [viewMonth, setViewMonth] = useState(() => (Number(day.slice(5, 7)) || 1) - 1);

  // View year for Month grid
  const [monthGridYear, setMonthGridYear] = useState(() => Number(month.slice(0, 4)) || currentYearNum);

  useEffect(() => {
    setViewYear(Number(day.slice(0, 4)) || currentYearNum);
    setViewMonth((Number(day.slice(5, 7)) || 1) - 1);
  }, [day, currentYearNum]);

  useEffect(() => {
    setMonthGridYear(Number(month.slice(0, 4)) || currentYearNum);
  }, [month, currentYearNum]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (wrapRef.current?.contains(target)) return;
      // Do not close popover when interacting with Radix Select portal dropdowns
      if (target.closest("[data-radix-popper-content-wrapper]") || target.closest('[role="listbox"]')) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    const canPrevDayMonth = viewYear > minYearNum || (viewYear === minYearNum && viewMonth > 0);
  const canNextDayMonth = viewYear < currentYearNum || (viewYear === currentYearNum && viewMonth < currentMonthIdx);
  const canPrevMonthYear = monthGridYear > minYearNum;
  const canNextMonthYear = monthGridYear < currentYearNum;

  return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const monthsFull = lang === "bn" ? MONTHS_BN_FULL : MONTHS_EN_FULL;
  const monthsShort = lang === "bn" ? MONTHS_BN_SHORT : MONTHS_EN_SHORT;
  const weekdays = lang === "bn" ? WEEKDAYS_BN : WEEKDAYS_EN;

  const buttonLabel = (() => {
    if (period === "day") {
      const [y, m, d] = day.split("-").map(Number);
      const mName = monthsFull[(m || 1) - 1] ?? "";
      return lang === "bn"
        ? `${fmtDigits(d, "bn")} ${mName}, ${fmtDigits(y, "bn")}`
        : `${mName} ${d}, ${y}`;
    }
    if (period === "month") {
      const [y, m] = month.split("-").map(Number);
      const mName = monthsFull[(m || 1) - 1] ?? "";
      return `${mName} ${fmtDigits(y, lang)}`;
    }
    return fmtDigits(year, lang);
  })();

  // Build calendar cells for Day view
  const firstDow = new Date(viewYear, viewMonth, 1).getDay();
  const daysInViewMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const todayIso = bdDate();

  const stepViewMonth = (delta: number) => {
    let nextM = viewMonth + delta;
    let nextY = viewYear;
    if (nextM < 0) {
      nextM = 11;
      nextY -= 1;
    } else if (nextM > 11) {
      nextM = 0;
      nextY += 1;
    }
    setViewMonth(nextM);
    setViewYear(nextY);
  };

  const canPrevDayMonth = viewYear > minYearNum || (viewYear === minYearNum && viewMonth > 0);
  const canNextDayMonth = viewYear < currentYearNum || (viewYear === currentYearNum && viewMonth < currentMonthIdx);
  const canPrevMonthYear = monthGridYear > minYearNum;
  const canNextMonthYear = monthGridYear < currentYearNum;

  return (
    <div className="relative flex flex-wrap items-center gap-2" ref={wrapRef}>
      <Select
        value={period}
        onValueChange={(v) => {
          onPeriodChange(v as DashPeriod);
          setOpen(false);
        }}
      >
        <SelectTrigger className="w-[110px] border-input !bg-background">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{lang === "bn" ? "সব" : "All"}</SelectItem>
          <SelectItem value="day">{lang === "bn" ? "দিন" : "Day"}</SelectItem>
          <SelectItem value="month">{lang === "bn" ? "মাস" : "Month"}</SelectItem>
          <SelectItem value="year">{lang === "bn" ? "বছর" : "Year"}</SelectItem>
        </SelectContent>
      </Select>

      {period !== "all" && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex h-10 items-center gap-2.5 rounded-xl border border-input bg-background px-3.5 text-sm font-medium shadow-sm transition-colors hover:bg-accent/50"
        >
          <span className="font-digits">{buttonLabel}</span>
          <Calendar className="h-4 w-4 text-muted-foreground" />
        </button>
      )}

      {open && period !== "all" && (
        <div className="absolute right-0 top-12 z-50 w-[300px] rounded-2xl border border-border bg-popover p-4 text-popover-foreground shadow-2xl">
          {/* ── DAY PICKER ── */}
          {period === "day" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-1.5">
                <button
                  type="button"
                  disabled={!canPrevDayMonth}
                  onClick={() => stepViewMonth(-1)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-35"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>

                <div className="flex items-center gap-1.5">
                  <Select value={String(viewMonth)} onValueChange={(v) => setViewMonth(Number(v))}>
                    <SelectTrigger className="h-8 w-[108px] px-2 text-xs font-semibold">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {monthsFull.map((mName, idx) => (
                        <SelectItem
                          key={mName}
                          value={String(idx)}
                          disabled={viewYear === currentYearNum && idx > currentMonthIdx}
                        >
                          {mName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Select value={String(viewYear)} onValueChange={(v) => setViewYear(Number(v))}>
                    <SelectTrigger className="font-digits h-8 w-[76px] px-2 text-xs font-semibold">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {yearsList.map((yr) => (
                        <SelectItem key={yr} value={yr} className="font-digits">
                          {fmtDigits(yr, lang)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <button
                  type="button"
                  disabled={!canNextDayMonth}
                  onClick={() => stepViewMonth(1)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-35"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-7 gap-1 text-center">
                {weekdays.map((w) => (
                  <div key={w} className="py-1 text-[11px] font-medium text-muted-foreground">
                    {w}
                  </div>
                ))}

                {Array.from({ length: firstDow }).map((_, i) => (
                  <div key={`empty-${i}`} />
                ))}

                {Array.from({ length: daysInViewMonth }, (_, i) => {
                  const dNum = i + 1;
                  const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(dNum).padStart(2, "0")}`;
                  const isSelected = iso === day;
                  const isFuture = iso > todayIso;
                  return (
                    <button
                      key={iso}
                      type="button"
                      disabled={isFuture}
                      onClick={() => {
                        onDayChange(iso);
                        setOpen(false);
                      }}
                      className={`font-digits flex h-8 w-full items-center justify-center rounded-lg text-xs font-medium transition-colors ${
                        isSelected
                          ? "bg-[#0a7cff] font-semibold text-white shadow-sm"
                          : isFuture
                            ? "cursor-not-allowed text-muted-foreground/35"
                            : "text-foreground hover:bg-accent"
                      }`}
                    >
                      {fmtDigits(dNum, lang)}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* ── MONTH PICKER ── */}
          {period === "month" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={!canPrevMonthYear}
                  onClick={() => setMonthGridYear((y) => y - 1)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-35"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>

                <Select value={String(monthGridYear)} onValueChange={(v) => setMonthGridYear(Number(v))}>
                  <SelectTrigger className="font-digits h-8 w-[90px] px-2.5 text-xs font-semibold">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {yearsList.map((yr) => (
                      <SelectItem key={yr} value={yr} className="font-digits">
                        {fmtDigits(yr, lang)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <button
                  type="button"
                  disabled={!canNextMonthYear}
                  onClick={() => setMonthGridYear((y) => y + 1)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-35"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {monthsShort.map((mLabel, idx) => {
                  const val = `${monthGridYear}-${String(idx + 1).padStart(2, "0")}`;
                  const isSelected = val === month;
                  const isFutureMonth = monthGridYear > currentYearNum || (monthGridYear === currentYearNum && idx > currentMonthIdx);
                  return (
                    <button
                      key={mLabel}
                      type="button"
                      disabled={isFutureMonth}
                      onClick={() => {
                        onMonthChange(val);
                        setOpen(false);
                      }}
                      className={`rounded-xl py-2 text-xs font-medium transition-colors ${
                        isSelected
                          ? "bg-[#0a7cff] font-semibold text-white shadow-sm"
                          : isFutureMonth
                            ? "cursor-not-allowed text-muted-foreground/35"
                            : "text-foreground hover:bg-accent"
                      }`}
                    >
                      {mLabel}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* ── YEAR PICKER ── */}
          {period === "year" && (
            <div className="grid grid-cols-3 gap-2">
              {yearsList.map((yr) => {
                const isSelected = yr === year;
                return (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => {
                      onYearChange(yr);
                      setOpen(false);
                    }}
                    className={`font-digits rounded-xl py-2 text-xs font-medium transition-colors ${
                      isSelected
                        ? "bg-[#0a7cff] font-semibold text-white shadow-sm"
                        : "text-foreground hover:bg-accent"
                    }`}
                  >
                    {fmtDigits(yr, lang)}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
