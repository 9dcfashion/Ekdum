import { addDays, resolveDateRange, type DateRangePreset } from "@/lib/dates";

/** Periods the food cost page offers besides "today" (the default). */
export const FOOD_COST_PRESETS = ["yesterday", "7d", "30d", "custom"] as const satisfies readonly DateRangePreset[];

/** food_cost_report refuses longer periods (to − from must be at most 366 days). */
export const FOOD_COST_MAX_DAYS = 366;

/** A real calendar date from a URL ("2026-02-30" and "2026-13-01" are not), or undefined. */
export function realDate(value: string | null | undefined): string | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  if (value < "2000-01-01" || value > "2100-12-31") return undefined;
  const t = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === value ? value : undefined;
}

/**
 * The period for the food cost report from the page's search params: a preset,
 * or custom dates (bad ones fall back to today, reversed ones are swapped), cut
 * to the most the database allows.
 */
export function foodCostPeriod(
  range: string | null | undefined,
  custom: { from?: string | null; to?: string | null } = {},
  now: Date = new Date(),
): { preset: DateRangePreset; from: string; to: string } {
  const preset: DateRangePreset = (FOOD_COST_PRESETS as readonly string[]).includes(range ?? "") ? (range as DateRangePreset) : "today";
  const r = resolveDateRange(preset, { from: realDate(custom.from), to: realDate(custom.to) }, now);
  const earliest = addDays(r.to, -FOOD_COST_MAX_DAYS);
  return { preset, from: r.from < earliest ? earliest : r.from, to: r.to };
}
