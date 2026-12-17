import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

export function fmtDigits(val: string | number, lang: "en" | "bn"): string {
  const s = String(val);
  if (lang !== "bn") return s;
  return s.replace(/\d/g, (d) => BN_DIGITS[Number(d)]);
}

export function toEnglishDigits(s: string): string {
  return s.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
}
