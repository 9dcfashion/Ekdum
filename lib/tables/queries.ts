import "server-only";
import type { AppContext } from "@/lib/auth/context";
import { ACTIVE_ORDER_STATUSES } from "@/lib/restaurant/types";
import { compareTables } from "./names";
import type { SetupArea, SetupTable, TableSetup } from "./types";

export type { SetupArea, SetupTable, TableSetup } from "./types";

/**
 * Loaders for the tables screen and the QR sheet. Unlike `loadTables` in
 * lib/restaurant/queries.ts (the live floor plan) these include switched-off
 * areas and tables and each table's QR token, and need no order permission.
 */

type Ctx = Pick<AppContext, "supabase" | "business" | "can">;

const ORDER_PERMS = ["orders.take", "kitchen.use", "sales.create", "sales.view_all"] as const;

function byAreaRank(areas: SetupArea[]) {
  const rank = new Map(areas.map((a, i) => [a.id, i]));
  return (t: SetupTable) => (t.area_id !== null && rank.has(t.area_id) ? rank.get(t.area_id)! : areas.length);
}

/** Every area and table of the outlet, in display order (area order, then table order). */
export async function loadTableSetup(ctx: Ctx, outletId: string): Promise<TableSetup> {
  const biz = ctx.business.id;
  const [areasRes, tablesRes, ordersRes] = await Promise.all([
    ctx.supabase
      .from("dining_areas")
      .select("id, name, sort_order, is_active")
      .eq("business_id", biz)
      .eq("outlet_id", outletId)
      .limit(500),
    ctx.supabase
      .from("dining_tables")
      .select("id, area_id, name, seats, sort_order, is_active, qr_token")
      .eq("business_id", biz)
      .eq("outlet_id", outletId)
      .limit(2000),
    // Orders are visible only with an order permission; without one nobody is "busy".
    ctx.can(ORDER_PERMS)
      ? ctx.supabase
          .from("orders")
          .select("table_id")
          .eq("business_id", biz)
          .eq("outlet_id", outletId)
          .in("status", [...ACTIVE_ORDER_STATUSES])
          .not("table_id", "is", null)
          .limit(2000)
      : Promise.resolve({ data: [] as Array<{ table_id: string | null }>, error: null }),
  ]);
  if (areasRes.error || tablesRes.error) throw new Error("Could not load the tables. Please try again.");

  const busy = new Set(((ordersRes.data ?? []) as Array<{ table_id: string | null }>).map((o) => o.table_id));

  const areas = ((areasRes.data ?? []) as SetupArea[])
    .map((a) => ({ ...a, sort_order: Number(a.sort_order) }))
    // Areas in use first, in their order; switched-off areas after them.
    .sort(
      (a, b) =>
        Number(b.is_active) - Number(a.is_active) ||
        a.sort_order - b.sort_order ||
        a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" }),
    );
  const rank = byAreaRank(areas);
  const tables = ((tablesRes.data ?? []) as Array<Omit<SetupTable, "busy">>)
    .map((t) => ({ ...t, seats: Number(t.seats), sort_order: Number(t.sort_order), busy: busy.has(t.id) }))
    .sort((a, b) => rank(a) - rank(b) || compareTables(a, b));
  return { areas, tables };
}
