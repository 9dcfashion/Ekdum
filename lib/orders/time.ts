import { IST_TIMEZONE } from "@/lib/dates";

/**
 * Clock helpers for the order screens. `now` is always passed in (the screens
 * read it from a ticking store), so these stay pure and render the same on the
 * server and the client.
 */

/** Whole minutes from `iso` to `now`, never negative. Null when either is missing or unreadable. */
export function minutesSince(iso: string | null | undefined, now: number): number | null {
  if (!iso || !now) return null;
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return null;
  return Math.max(0, Math.floor((now - at) / 60_000));
}

/** "Just now", "4 min", "1 h 05 min", "3 h". */
export function formatElapsed(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return "";
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${String(rest).padStart(2, "0")} min`;
}

const clockFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: IST_TIMEZONE,
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

/** Time of day in IST: "8:31 pm". Empty for a missing or unreadable timestamp. */
export function formatClock(iso: string | null | undefined): string {
  if (!iso) return "";
  const at = new Date(iso);
  if (!Number.isFinite(at.getTime())) return "";
  return clockFormatter.format(at).replace(/\s?([AP])M$/i, (_m, p: string) => ` ${p.toLowerCase()}m`);
}

/** An order (or table) that has waited longer than the outlet's alert time. */
export function isLate(minutes: number | null | undefined, alertMinutes: number): boolean {
  return minutes !== null && minutes !== undefined && alertMinutes > 0 && minutes >= alertMinutes;
}
