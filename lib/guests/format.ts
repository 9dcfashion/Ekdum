/**
 * Small, pure formatting helpers for the guest screens (client and server).
 */
import { normaliseMobile } from "@/lib/gst";

export const MONTHS = [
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
] as const;

/** ISO weekday (1 = Monday … 7 = Sunday). */
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

export const TIME_BANDS = ["morning", "afternoon", "evening", "night"] as const;
export type TimeBand = (typeof TIME_BANDS)[number];

/**
 * A phone number with the last five digits hidden: "+919829012345" → "98290 •••••".
 * Lists are often seen by guests at the counter, so they never show a whole number.
 */
export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  const n = normaliseMobile(phone);
  if (n) return `${n.slice(3, 8)} •••••`;
  const digits = phone.replace(/\D/g, "");
  return digits.length > 4 ? `${digits.slice(0, digits.length - 5)}•••••` : "•••••";
}

/** Whole rupees for summary tiles: 682000 → "₹6,820" (bills keep paise; see formatINR). */
export function formatRupeesShort(paise: number): string {
  const rupees = Math.round((Number.isFinite(paise) ? paise : 0) / 100);
  return `₹${rupees.toLocaleString("en-IN")}`;
}

/** "Rohan Sharma" → "RS"; one word → its first two letters. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

/** How long ago a visit was, in plain words. */
export function daysAgoLabel(days: number | null | undefined): string {
  if (days === null || days === undefined || !Number.isFinite(days)) return "No visits yet";
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 60) return `${days} days ago`;
  if (days < 365) return `${Math.floor(days / 30)} months ago`;
  const years = Math.floor(days / 365);
  return years === 1 ? "Over a year ago" : `Over ${years} years ago`;
}

/** How soon a date comes: "Today", "Tomorrow", "In 3 days". */
export function inDaysLabel(days: number): string {
  if (days <= 0) return "Today";
  if (days === 1) return "Tomorrow";
  return `In ${days} days`;
}

/** Whole days from one "YYYY-MM-DD" date to another (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  const a = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)));
  const b = Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)));
  return Math.round((b - a) / 86_400_000);
}

/** [5] → "Friday", [5, 6] → "Fri & Sat". Unknown values are skipped. */
export function weekdaysLabel(days: readonly number[] | null | undefined): string {
  const valid = (days ?? []).filter((d) => Number.isInteger(d) && d >= 1 && d <= 7);
  if (valid.length === 0) return "";
  if (valid.length === 1) return WEEKDAYS[valid[0] - 1];
  return valid.map((d) => WEEKDAYS[d - 1].slice(0, 3)).join(" & ");
}

export function isTimeBand(value: unknown): value is TimeBand {
  return typeof value === "string" && (TIME_BANDS as readonly string[]).includes(value);
}

/**
 * When the guest usually comes: "Fri & Sat evening", "Friday", "In the morning".
 * Null when there is no pattern yet.
 */
export function usualLabel(days: readonly number[] | null | undefined, band: string | null | undefined): string | null {
  const dayText = weekdaysLabel(days);
  const bandText = isTimeBand(band) ? band : null;
  if (dayText && bandText) return `${dayText} ${bandText}`;
  if (dayText) return dayText;
  if (bandText) return `In the ${bandText}`;
  return null;
}

/** "2000-12-12" → "12 December" (the year is never shown). */
export function dayMonthLabel(date: string | null | undefined): string {
  const parts = dateParts(date);
  if (!parts) return "";
  return `${parts.day} ${MONTHS[parts.month - 1]}`;
}

/** "YYYY-MM-DD" → numbers, or null when it is not a date string. */
export function dateParts(date: string | null | undefined): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date ?? "");
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

/** Days in a month; with no year, February has 29 (birthdays may fall on 29 February). */
export function daysInMonth(month: number, year?: number): number {
  const y = year ?? 2000; // a leap year
  return new Date(Date.UTC(y, month, 0)).getUTCDate();
}

/**
 * A day and month (and the year we already had, if any) → the date we store.
 * Guests give a birthday as "12 December", so a missing year is stored as 2000
 * (a leap year, so 29 February is possible); the year is never shown.
 */
export function dayMonthToDate(day: number, month: number, keepYear?: number | null): string {
  const year = keepYear && day <= daysInMonth(month, keepYear) ? keepYear : 2000;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
