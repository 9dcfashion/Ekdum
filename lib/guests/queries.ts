import "server-only";
import type { AppContext } from "@/lib/auth/context";
import { toSegmentCounts, type GuestSegment, type SegmentCounts } from "./segments";
import { parseGuestListPage, parseGuestStats, type GuestBill, type GuestListPage, type GuestStats } from "./types";

/**
 * Server loaders for the guest screens. They call the guest RPCs as the
 * signed-in user; each RPC checks `customers.view` (the group counts also
 * accept `guests.message`) and counts only bills from outlets the user can
 * open. A visit is a bill, or all the split bills of one order.
 */

type Ctx = Pick<AppContext, "supabase" | "business" | "can">;

interface RpcError {
  message?: string;
  code?: string;
  hint?: string | null;
}

/** Guests in each group, for the whole business (outletId null) or one outlet. */
export async function loadSegmentCounts(ctx: Ctx, outletId: string | null): Promise<SegmentCounts> {
  const { data, error } = await ctx.supabase.rpc("guest_segment_counts", {
    p_business_id: ctx.business.id,
    p_outlet_id: outletId,
  });
  if (error) throw new Error("Could not load the guest groups. Please try again.");
  return toSegmentCounts(data);
}

/** One page of a group, optionally searched by name or phone. */
export async function loadGuestList(
  ctx: Ctx,
  opts: { segment: GuestSegment; outletId: string | null; search: string; page: number; pageSize: number },
): Promise<GuestListPage> {
  const { data, error } = await ctx.supabase.rpc("guest_list", {
    p_business_id: ctx.business.id,
    p_segment: opts.segment,
    p_outlet_id: opts.outletId,
    p_search: opts.search.slice(0, 100) || null,
    p_offset: Math.max(0, (opts.page - 1) * opts.pageSize),
    p_limit: opts.pageSize,
  });
  if (error) throw new Error("Could not load the guest list. Please try again.");
  return parseGuestListPage(data);
}

/** A guest's visit figures; null when the guest is not in this business. */
export async function loadGuestStats(ctx: Ctx, customerId: string): Promise<GuestStats | null> {
  const { data, error } = await ctx.supabase.rpc("guest_stats", { p_customer_id: customerId });
  if (error) {
    const e = error as RpcError;
    if (e.code === "42501" || e.hint === "guest_not_found") return null;
    throw new Error("Could not load this guest's visits. Please try again.");
  }
  return parseGuestStats(data);
}

/**
 * The guest's latest bills, as far as this user may see bills (RLS:
 * `sales.view_all`, or `sales.view_own` for their own). Null when the user
 * cannot see bills at all.
 */
export async function loadRecentBills(ctx: Ctx, customerId: string, limit = 10): Promise<GuestBill[] | null> {
  if (!ctx.can(["sales.view_all", "sales.view_own"])) return null;
  const { data, error } = await ctx.supabase
    .from("sales_invoices")
    .select("id, invoice_number, invoice_date, total_paise, status, outlet_id")
    .eq("business_id", ctx.business.id)
    .eq("customer_id", customerId)
    .order("invoice_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) return [];
  return ((data ?? []) as GuestBill[]).map((b) => ({ ...b, total_paise: Number(b.total_paise) }));
}
