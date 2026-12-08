import "server-only";
import { redirect } from "next/navigation";
import type { AppContext } from "@/lib/auth/context";
import { normalizeSummary } from "./summary";
import type { DayCloseListItem, DayCloseRecord, DaySummary } from "./types";

/**
 * Server loaders for the Day close screen. They read as the signed-in user, so
 * the database decides what is visible: `day_close_summary()` and `day_closes`
 * need `day.close` or `reports.view` plus access to the outlet.
 */

type Ctx = Pick<AppContext, "supabase" | "business">;
type OutletRef = { id: string; name: string };

const CLOSE_COLUMNS =
  "id, outlet_id, close_date, expected_cash_paise, counted_cash_paise, difference_paise, summary, note, closed_by, created_at";

/** Display names of the people who closed days (profiles are visible to co-members). */
async function personNames(ctx: Ctx, ids: Array<string | null>): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return new Map();
  const { data } = await ctx.supabase.from("profiles").select("id, full_name, email").in("id", unique);
  const rows = (data ?? []) as Array<{ id: string; full_name: string | null; email: string | null }>;
  return new Map(rows.map((p) => [p.id, p.full_name?.trim() || p.email?.split("@")[0] || "Unknown"]));
}

/** The day's numbers right now (`day_close_summary`). Sends people without access to /app/no-access. */
export async function loadDaySummary(ctx: Ctx, outlet: OutletRef, date: string): Promise<DaySummary> {
  const { data, error } = await ctx.supabase.rpc("day_close_summary", { p_outlet_id: outlet.id, p_date: date });
  if (error) {
    if (error.code === "42501") redirect("/app/no-access");
    throw new Error("Could not load the day's numbers. Please try again.");
  }
  return normalizeSummary(data, { date, outletId: outlet.id, outletName: outlet.name });
}

/** The close of that day at the outlet, with its stored snapshot, or null when the day is still open. */
export async function loadDayClose(ctx: Ctx, outlet: OutletRef, date: string): Promise<DayCloseRecord | null> {
  const { data, error } = await ctx.supabase
    .from("day_closes")
    .select(CLOSE_COLUMNS)
    .eq("business_id", ctx.business.id)
    .eq("outlet_id", outlet.id)
    .eq("close_date", date)
    .maybeSingle();
  if (error) throw new Error("Could not load the closed day. Please try again.");
  if (!data) return null;
  const row = data as Omit<DayCloseRecord, "summary" | "closed_by_name"> & { summary: unknown };
  const names = await personNames(ctx, [row.closed_by]);
  return {
    ...row,
    expected_cash_paise: Number(row.expected_cash_paise),
    counted_cash_paise: Number(row.counted_cash_paise),
    difference_paise: Number(row.difference_paise),
    summary: normalizeSummary(row.summary, { date, outletId: outlet.id, outletName: outlet.name }),
    closed_by_name: row.closed_by ? (names.get(row.closed_by) ?? null) : null,
  };
}

/** The latest closes of an outlet, newest first (only the headline numbers of each snapshot). */
export async function loadRecentCloses(ctx: Ctx, outletId: string, limit = 14): Promise<DayCloseListItem[]> {
  const { data, error } = await ctx.supabase
    .from("day_closes")
    .select(
      "id, close_date, expected_cash_paise, counted_cash_paise, difference_paise, closed_by, created_at, " +
        "sales_paise:summary->sales->total_paise, bill_count:summary->sales->bill_count",
    )
    .eq("business_id", ctx.business.id)
    .eq("outlet_id", outletId)
    .order("close_date", { ascending: false })
    .limit(limit);
  if (error) throw new Error("Could not load the closed days. Please try again.");
  const rows = (data ?? []) as unknown as Array<{
    id: string;
    close_date: string;
    expected_cash_paise: number | string;
    counted_cash_paise: number | string;
    difference_paise: number | string;
    closed_by: string | null;
    created_at: string;
    sales_paise: number | string | null;
    bill_count: number | string | null;
  }>;
  const names = await personNames(ctx, rows.map((r) => r.closed_by));
  return rows.map((r) => ({
    id: r.id,
    close_date: r.close_date,
    expected_cash_paise: Number(r.expected_cash_paise),
    counted_cash_paise: Number(r.counted_cash_paise),
    difference_paise: Number(r.difference_paise),
    sales_paise: Number(r.sales_paise ?? 0) || 0,
    bill_count: Number(r.bill_count ?? 0) || 0,
    closed_by_name: r.closed_by ? (names.get(r.closed_by) ?? null) : null,
    created_at: r.created_at,
  }));
}
