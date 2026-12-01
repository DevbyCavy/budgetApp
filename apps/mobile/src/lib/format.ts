import { isRealDate } from "@budget/shared";
import type { Currency } from "./types";

/** "1234567.5" → "$1,234,567.50". Works on the decimal string, so no float rounding. */
export function formatMoney(amount: string, currency: Currency): string {
  const negative = amount.startsWith("-");
  const [whole = "0", frac = ""] = amount.replace("-", "").split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const value = `${grouped}.${frac.padEnd(2, "0").slice(0, 2)}`;
  const prefix = currency === "USD" ? "$" : "ZiG ";
  return `${negative ? "-" : ""}${prefix}${value}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2027-04-20" → "20 Apr 2027". */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
}

/** "25 Nov 2026" for a real YYYY-MM-DD date, or null (for showing what someone typed). */
export function formatDateIfValid(iso: string): string | null {
  return isRealDate(iso) ? formatDate(iso) : null;
}

/** Today on this device, YYYY-MM-DD. */
export function today(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Normalises what people type: "1 200" → "1200", "1,200.50" → "1200.50", "12,5" → "12.5". */
export function cleanAmount(input: string): string {
  const s = input.replace(/\s/g, "");
  if (/^\d+,\d{1,2}$/.test(s)) return s.replace(",", ".");
  return s.replace(/,/g, "");
}

export const SOURCE_LABELS = {
  salary: "Salary",
  incentive: "Incentive",
  side_deal: "Side deal",
  other: "Other",
} as const;

/** Goal priority presets; any weight from 1 to 100 is valid, these are just the common ones. */
export const PRIORITIES = [
  { value: 1, label: "Low" },
  { value: 3, label: "Medium" },
  { value: 5, label: "High" },
];
