import { addDays, istDateString } from "@/lib/dates";
import type { InsightClass, InsightDish, MenuInsightsReport } from "./types";

/*
 * Pure helpers for the "What's selling, and what isn't" page (/app/menu/insights).
 * The database sorts dishes into groups (menu_insights); these only pick the
 * period, word the advice and shape the chart.
 */

// ── Period ───────────────────────────────────────────────────────────────────

export const INSIGHT_PRESETS = ["7d", "30d", "90d"] as const;
export type InsightPreset = (typeof INSIGHT_PRESETS)[number];
export const DEFAULT_INSIGHT_PRESET: InsightPreset = "30d";

const PRESET_DAYS: Record<InsightPreset, number> = { "7d": 7, "30d": 30, "90d": 90 };

export const INSIGHT_PRESET_LABELS: Record<InsightPreset, string> = {
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
};

/** The period for a `?range=` value: the last 7, 30 (default) or 90 IST days, ending today. */
export function insightsPeriod(range: string | null | undefined, now: Date = new Date()): { preset: InsightPreset; from: string; to: string } {
  const preset = (INSIGHT_PRESETS as readonly string[]).includes(range ?? "") ? (range as InsightPreset) : DEFAULT_INSIGHT_PRESET;
  const to = istDateString(now);
  return { preset, from: addDays(to, -(PRESET_DAYS[preset] - 1)), to };
}

// ── Groups and advice ────────────────────────────────────────────────────────

export type InsightGroupKey = Exclude<InsightClass, "unknown">;

export interface InsightGroup {
  key: InsightGroupKey;
  title: string;
  /** What the dishes in this group have in common. */
  meaning: string;
  /** The next step (the price-raise sum is added by priceRaiseHint). */
  nextStep: string;
  /** Chart colour (a CSS variable from the brand's chart tokens). */
  color: string;
}

/** The four groups, in the order the page shows them. */
export const INSIGHT_GROUPS: readonly InsightGroup[] = [
  {
    key: "star",
    title: "Stars",
    meaning: "Sell a lot and make good money.",
    nextStep: "Keep them at the top of the QR menu, with a photo.",
    color: "var(--chart-1)",
  },
  {
    key: "profitable_slow",
    title: "Good money, slow to sell",
    meaning: "Make good money but don't sell much.",
    nextStep: "Push with a live offer or a combo.",
    color: "var(--chart-3)",
  },
  {
    key: "popular_low_profit",
    title: "Popular, low profit",
    meaning: "Sell a lot but keep little of the price.",
    nextStep: "Raise the price a little or trim the cost.",
    color: "var(--chart-2)",
  },
  {
    key: "neither",
    title: "Slow and low profit",
    meaning: "Don't sell much and don't make much.",
    nextStep: "Rework the recipe or take it off the menu.",
    color: "var(--chart-4)",
  },
];

export const UNKNOWN_COLOR = "var(--chart-5)";

const GROUP_BY_KEY = Object.fromEntries(INSIGHT_GROUPS.map((g) => [g.key, g])) as Record<InsightGroupKey, InsightGroup>;

export function insightGroup(key: InsightGroupKey): InsightGroup {
  return GROUP_BY_KEY[key];
}

/** Short label for a dish's group, for tables and tooltips. */
export function classLabel(c: InsightClass): string {
  return c === "unknown" ? "No cost yet" : GROUP_BY_KEY[c].title;
}

/** Dishes split by group, keeping the report's order (highest sales first). */
export function groupDishes(dishes: readonly InsightDish[]): Record<InsightClass, InsightDish[]> {
  const out: Record<InsightClass, InsightDish[]> = { star: [], profitable_slow: [], popular_low_profit: [], neither: [], unknown: [] };
  for (const d of dishes) out[d.class].push(d);
  return out;
}

const wholeRupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 0 });

/** 12000 → "₹120" (whole rupees, Indian grouping). */
export function formatRupees(paise: number): string {
  return wholeRupees.format(Math.round(paise / 100));
}

/** Each extra rupee step the price-raise advice talks about: ₹10. */
export const PRICE_STEP_PAISE = 10_00;

/**
 * "₹10 more on 12 a day is ₹120 a day" for dishes selling `perDay` portions a
 * day in total. Below one a day it talks per week; null when they hardly sell.
 * The sum uses the rounded count so the sentence adds up.
 */
export function priceRaiseHint(perDay: number, stepPaise: number = PRICE_STEP_PAISE): string | null {
  if (!Number.isFinite(perDay) || perDay <= 0) return null;
  const weekly = perDay < 1;
  const count = Math.round(weekly ? perDay * 7 : perDay);
  if (count <= 0) return null;
  const unit = weekly ? "week" : "day";
  return `${formatRupees(stepPaise)} more on ${count} a ${unit} is ${formatRupees(stepPaise * count)} a ${unit}.`;
}

/** Total portions a day across some dishes (for the price-raise advice). */
export function totalPerDay(dishes: readonly InsightDish[]): number {
  return dishes.reduce((sum, d) => sum + (Number.isFinite(d.per_day) ? d.per_day : 0), 0);
}

/**
 * The advice on a group's card. For popular, low-profit dishes it adds what
 * ₹10 more would bring in: "Raise the price a little or trim the cost —
 * ₹10 more on 12 a day is ₹120 a day."
 */
export function nextStepText(key: InsightGroupKey, dishes: readonly InsightDish[]): string {
  const step = GROUP_BY_KEY[key].nextStep;
  if (key !== "popular_low_profit") return step;
  const hint = priceRaiseHint(totalPerDay(dishes));
  return hint ? `${step.replace(/\.$/, "")} — ${hint}` : step;
}

// ── Formatting ───────────────────────────────────────────────────────────────

/** Portions a day: "12", "2.5", "0.3", "<0.1". */
export function formatPerDay(perDay: number | null | undefined): string {
  if (perDay === null || perDay === undefined || !Number.isFinite(perDay) || perDay <= 0) return "0";
  if (perDay < 0.1) return "<0.1";
  if (perDay >= 10) return String(Math.round(perDay));
  const s = perDay.toFixed(1);
  return s.endsWith(".0") ? s.slice(0, -2) : s;
}

/** "78.6%", "-5%", or "—" when unknown. */
export function formatMargin(percent: number | null | undefined): string {
  if (percent === null || percent === undefined || !Number.isFinite(percent)) return "—";
  const s = percent.toFixed(1);
  return `${s.endsWith(".0") ? s.slice(0, -2) : s}%`;
}

// ── Costs explainer ──────────────────────────────────────────────────────────

/**
 * Why some or all profit figures are missing:
 *   no_permission — the user cannot see purchase prices;
 *   none_costed   — no dish sold has a recipe or a purchase price yet;
 *   some_missing  — some dishes have no cost (they sit outside the four groups).
 */
export function costNotice(
  report: Pick<MenuInsightsReport, "can_view_cost" | "totals">,
): "no_permission" | "none_costed" | "some_missing" | null {
  if (report.totals.dishes === 0) return null;
  if (!report.can_view_cost) return "no_permission";
  if (report.totals.dishes_with_cost === 0) return "none_costed";
  if (report.totals.dishes_without_cost > 0) return "some_missing";
  return null;
}

// ── Chart ────────────────────────────────────────────────────────────────────

export interface InsightPoint {
  id: string;
  name: string;
  /** Portions per day (x). */
  x: number;
  /** Margin % (y). */
  y: number;
  class: InsightGroupKey;
  sales_paise: number;
  /** Shown next to the dot; the rest are named in the tooltip and the table. */
  label: string;
}

/** Most dishes named on the chart at once (the biggest sellers); more would overlap. */
export const MAX_CHART_LABELS = 12;

/**
 * Dots for the chart: dishes with a known margin. The `maxLabels` best sellers
 * are named next to their dot.
 */
export function chartPoints(dishes: readonly InsightDish[], maxLabels: number = MAX_CHART_LABELS): InsightPoint[] {
  const known = dishes.filter((d): d is InsightDish & { margin_percent: number; class: InsightGroupKey } => d.margin_percent !== null && d.class !== "unknown");
  const labelled = new Set(
    [...known]
      .sort((a, b) => b.sales_paise - a.sales_paise || a.name.localeCompare(b.name))
      .slice(0, Math.max(0, maxLabels))
      .map((d) => d.product_id),
  );
  return known.map((d) => ({
    id: d.product_id,
    name: d.name,
    x: d.per_day,
    y: d.margin_percent,
    class: d.class,
    sales_paise: d.sales_paise,
    label: labelled.has(d.product_id) ? shortLabel(d.name) : "",
  }));
}

/** Dish names on the chart are cut to 18 characters. */
export function shortLabel(name: string, max = 18): string {
  return name.length <= max ? name : `${name.slice(0, max - 1).trimEnd()}…`;
}

/** Margin axis: whole tens around the data, always showing 0 % and at most 100 %. */
export function marginDomain(values: readonly number[]): [number, number] {
  if (values.length === 0) return [0, 100];
  const lo = Math.min(0, Math.floor(Math.min(...values) / 10) * 10);
  const hi = Math.min(100, Math.max(10, Math.ceil(Math.max(...values) / 10) * 10));
  return [lo, Math.max(hi, lo + 10)];
}

/** Per-day axis: from 0 to a little past the best seller. */
export function perDayDomain(values: readonly number[]): [number, number] {
  const max = values.length ? Math.max(...values) : 0;
  if (max <= 0) return [0, 1];
  const padded = max * 1.1;
  const step = padded > 20 ? 10 : padded > 5 ? 5 : padded > 1 ? 1 : 0.5;
  return [0, Math.ceil(padded / step) * step];
}
