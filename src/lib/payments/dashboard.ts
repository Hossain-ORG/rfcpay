/** Date handling for the admin dashboard. Everything is in Bangladesh time (UTC+6, no DST). Pure module. */

export const DASH_PERIODS = ["day", "month", "year", "all"] as const;
export type DashPeriod = (typeof DASH_PERIODS)[number];

const BD_OFFSET_MS = 6 * 60 * 60_000;

/** Calendar date in Bangladesh, "YYYY-MM-DD". */
export function bdDate(d: Date = new Date()): string {
  return new Date(d.getTime() + BD_OFFSET_MS).toISOString().slice(0, 10);
}

const PERIOD: Record<Exclude<DashPeriod, "all">, { re: RegExp; next: (y: number, m: number, d: number) => number }> = {
  day: { re: /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, next: (y, m, d) => Date.UTC(y, m - 1, d + 1) },
  month: { re: /^(\d{4})-(0[1-9]|1[0-2])$/, next: (y, m) => Date.UTC(y, m, 1) },
  year: { re: /^(\d{4})$/, next: (y) => Date.UTC(y + 1, 0, 1) },
};

/** [from, to) for "2026-12-17", "2026-12" or "2026"; `{}` for "all"; null when `date` is malformed. */
export function periodRange(period: DashPeriod, date: string): { from?: Date; to?: Date } | null {
  if (period === "all") return {};
  const { re, next } = PERIOD[period];
  const match = re.exec(date);
  if (!match) return null;
  const [y, m = 1, d = 1] = match.slice(1).map(Number);
  return { from: new Date(Date.UTC(y, m - 1, d) - BD_OFFSET_MS), to: new Date(next(y, m, d) - BD_OFFSET_MS) };
}

/** Postgres to_char format of the chart bucket for each period. */
export const BUCKET_FORMAT: Record<DashPeriod, string> = { day: "HH24", month: "DD", year: "MM", all: "YYYY-MM-DD" };

export interface DashRow {
  bucket: string;
  status: "pending" | "paid" | "expired";
  /** Null while the customer has not picked one yet. */
  method: "bkash" | "nagad" | "rocket" | null;
  count: number;
  amount: number;
}
