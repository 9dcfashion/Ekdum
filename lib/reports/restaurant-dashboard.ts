import type { FoodType, OrderChannel, OrderType } from "@/lib/restaurant/types";

/**
 * Shape of the jsonb returned by `restaurant_dashboard(p_outlet_id, p_date)`
 * (supabase/migrations/20261208001300_restaurant_dashboard.sql). Money is integer
 * paise; numeric columns (quantities, minutes) arrive as JSON numbers.
 */
export interface RestaurantDashboard {
  outlet: { id: string; name: string; kind: "shop" | "restaurant" };
  /** The IST day shown (YYYY-MM-DD). */
  date: string;
  is_today: boolean;
  generated_at: string;
  sales: {
    total_paise: number;
    bill_count: number;
    average_paise: number;
    discount_paise: number;
    /** Bills of that day cancelled since (not in the total). */
    cancelled_count: number;
  };
  /** The same weekday a week earlier. `same_time_*` only on today: bills made up to this time of day. */
  last_week: {
    date: string;
    total_paise: number;
    bill_count: number;
    same_time_paise: number | null;
    same_time_bill_count: number | null;
  };
  /** Always 24 entries, hour 0 to 23 (IST, by the time the bill was made). */
  by_hour: HourPoint[];
  /** Money received that day by mode (tab collections included; `credit` = tabs given). */
  payment_modes: Array<{ mode: string; amount_paise: number; payment_count: number }>;
  orders: {
    count: number;
    /** Guests of dine-in orders. */
    covers: number;
    /** Always every type, in a fixed order. */
    by_type: Array<{ key: OrderType; count: number; sales_paise: number }>;
    /** Always every channel, in a fixed order. */
    by_channel: Array<{ key: OrderChannel; count: number; sales_paise: number }>;
  };
  /** Right now, whatever day is shown. */
  running: {
    orders: number;
    pending: number;
    open: number;
    billed: number;
    /** Minutes since the oldest running order was opened; null when nothing is running. */
    oldest_minutes: number | null;
    /** Menu value of the running orders: (price + add-ons) × quantity, free dishes left out. */
    value_paise: number;
    tables_busy: number;
    tables_total: number;
  };
  kitchen: {
    alert_minutes: number;
    /** KOTs of the day that still have an item on them. */
    tickets: number;
    /** Items with a sent and a ready time. */
    timed_items: number;
    /** Average minutes from "sent" to "ready"; null when nothing was timed. */
    avg_minutes: number | null;
    slowest_ticket_minutes: number | null;
    late_tickets: number;
    /** Right now: tickets still cooking on running orders, and how many of them are late. */
    cooking_now: number;
    late_now: number;
  };
  top_dishes: TopDish[];
  guests: { new: number; returning: number; walk_in_bills: number };
  cancellations: {
    /** Items cancelled one by one after the KOT. */
    count: number;
    quantity: number;
    value_paise: number;
    /** Whole orders cancelled after something reached the kitchen. */
    orders_count: number;
    /** What the kitchen had of those orders, leaving out items already counted above (so the two add up). */
    orders_value_paise: number;
    recent: LossEntry[];
  };
  free_dishes: { count: number; quantity: number; value_paise: number; recent: LossEntry[] };
}

export interface HourPoint {
  hour: number;
  total_paise: number;
  bill_count: number;
  last_week_paise: number;
}

export interface TopDish {
  product_id: string;
  name: string;
  variant_label: string | null;
  food_type: FoodType | null;
  quantity: number;
  value_paise: number;
}

/** A cancelled item or a free dish: what, how much, why, who. */
export interface LossEntry {
  id: string;
  order_id: string;
  order_no: number;
  name: string;
  variant_label: string | null;
  quantity: number;
  value_paise: number;
  reason: string | null;
  at: string | null;
  by_name: string | null;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** "2026-12-08" → "Tuesday". */
export function weekdayName(date: string): string {
  return WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()] ?? "";
}

/** 0 → "12 am", 9 → "9 am", 12 → "12 pm", 15 → "3 pm". */
export function hourLabel(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  const twelve = h % 12 === 0 ? 12 : h % 12;
  return `${twelve} ${h < 12 ? "am" : "pm"}`;
}

/** "3 pm – 4 pm", for a tooltip. */
export function hourRangeLabel(hour: number): string {
  return `${hourLabel(hour)} – ${hourLabel(hour + 1)}`;
}

export interface Comparison {
  /** What this day is compared with, in words: "this time last Tuesday" or "last Tuesday". */
  label: string;
  basePaise: number;
  deltaPaise: number;
  /** Whole percent change; null when there is nothing to compare with. */
  percent: number | null;
  direction: "up" | "down" | "same" | "none";
}

/**
 * Sales against the same weekday last week. On today the fair comparison is
 * "by this time of day last week"; on a past day it is the whole day.
 */
export function compareWithLastWeek(d: Pick<RestaurantDashboard, "is_today" | "sales" | "last_week">): Comparison {
  const day = weekdayName(d.last_week.date);
  const sameTime = d.is_today && d.last_week.same_time_paise !== null;
  const basePaise = Number(sameTime ? d.last_week.same_time_paise : d.last_week.total_paise) || 0;
  const current = Number(d.sales.total_paise) || 0;
  const deltaPaise = current - basePaise;
  const label = sameTime ? `this time last ${day}` : `last ${day}`;
  if (basePaise === 0) {
    return { label, basePaise, deltaPaise, percent: null, direction: current === 0 ? "same" : "none" };
  }
  const percent = Math.round((deltaPaise / basePaise) * 100);
  return { label, basePaise, deltaPaise, percent, direction: percent > 0 ? "up" : percent < 0 ? "down" : "same" };
}

/**
 * The hours worth drawing: from the first hour with sales (this day or last
 * week) to the last one, stretched to the current hour on today, and at least
 * `minSpan` hours wide so a quiet morning still reads as a chart. Empty when
 * neither day had a sale.
 */
export function chartHours(points: readonly HourPoint[], opts: { nowHour?: number | null; minSpan?: number } = {}): HourPoint[] {
  const minSpan = opts.minSpan ?? 6;
  const active = points.filter((p) => Number(p.total_paise) > 0 || Number(p.last_week_paise) > 0).map((p) => p.hour);
  if (active.length === 0) return [];
  let start = Math.min(...active);
  let end = Math.max(...active);
  if (opts.nowHour != null && opts.nowHour > end) end = opts.nowHour;
  // Widen towards later in the day first (the rest of the shift), then earlier.
  while (end - start + 1 < minSpan) {
    if (end < 23) end += 1;
    else if (start > 0) start -= 1;
    else break;
  }
  const byHour = new Map(points.map((p) => [p.hour, p]));
  const out: HourPoint[] = [];
  for (let h = start; h <= end; h += 1) {
    const p = byHour.get(h);
    out.push({
      hour: h,
      total_paise: Number(p?.total_paise ?? 0),
      bill_count: Number(p?.bill_count ?? 0),
      last_week_paise: Number(p?.last_week_paise ?? 0),
    });
  }
  return out;
}

/** The busiest hour of the day (most sales); null when nothing was sold. */
export function busiestHour(points: readonly HourPoint[]): HourPoint | null {
  let best: HourPoint | null = null;
  for (const p of points) {
    if (Number(p.total_paise) > 0 && (!best || Number(p.total_paise) > Number(best.total_paise))) best = p;
  }
  return best;
}

/** "8 min", "8.5 min", "1 h 5 min". Null → "–". */
export function minutesLabel(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(Number(minutes))) return "–";
  const m = Number(minutes);
  if (m >= 60) {
    const h = Math.floor(m / 60);
    const rest = Math.round(m - h * 60);
    return rest > 0 ? `${h} h ${rest} min` : `${h} h`;
  }
  const rounded = Math.round(m * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)} min`;
}

const TIME = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true });

/** Timestamp → "3:45 pm" (IST). Empty for a missing value. */
export function istTime(at: string | null | undefined): string {
  if (!at) return "";
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? "" : TIME.format(d).toLowerCase();
}

/** Share of a part in a whole, 0..1 (0 when the whole is 0). */
export function shareOf(part: number, whole: number): number {
  const p = Number(part);
  const w = Number(whole);
  return w > 0 && Number.isFinite(p) ? Math.min(Math.max(p / w, 0), 1) : 0;
}

/** "1 bill" / "3 bills". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${Number(n) === 1 ? one : many}`;
}

/**
 * Read `?date=` for the restaurant home screen: a real IST date no later than
 * today; anything else means today.
 */
export function parseDashboardDate(value: string | null | undefined, today: string): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return today;
  const t = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== value) return today;
  return value > today ? today : value;
}
