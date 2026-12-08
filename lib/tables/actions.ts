"use server";

import { revalidatePath } from "next/cache";
import { ActionError, runAction, unwrap } from "@/lib/actions";
import type { AppContext } from "@/lib/auth/context";
import { ACTIVE_ORDER_STATUSES } from "@/lib/restaurant/types";
import {
  activeSchema,
  areaSchema,
  bulkTablesSchema,
  moveSchema,
  tableIdSchema,
  tableSchema,
} from "@/lib/validation/tables";
import {
  MAX_AREAS_PER_OUTLET,
  MAX_TABLES_PER_OUTLET,
  bulkPreview,
  bulkTableNames,
  compareTables,
  nameKey,
  reorder,
} from "./names";
import { newQrToken } from "./token";

/**
 * Areas and tables of a restaurant outlet. Signed-in staff with `tables.manage`
 * write these rows directly; RLS checks the permission and outlet access again,
 * and the guard triggers keep every row inside its business and outlet.
 */

const PERM = { perm: "tables.manage" } as const;
const ORDER_PERMS = ["orders.take", "kitchen.use", "sales.create", "sales.view_all"] as const;

const AREA_TAKEN = "An area with this name already exists here";
const TABLE_TAKEN = "A table with this name already exists here";

interface PgError {
  code?: string;
  message?: string;
  details?: string | null;
  hint?: string | null;
}

/** The tables screen, the QR sheet and the live floor plan on the orders board. */
function refresh() {
  revalidatePath("/app/tables", "layout");
  revalidatePath("/app/orders", "layout");
}

/** Like unwrap(), with a friendly message (on the name field) when a name is already used. */
function check<T>(result: { data: T; error: PgError | null }, taken: string): T {
  if (result.error?.code === "23505" && /name_uniq/.test(`${result.error.message ?? ""} ${result.error.details ?? ""}`)) {
    throw new ActionError(taken, { name: [taken] });
  }
  return unwrap(result);
}

/** The outlet must be one this person can open, and it must run as a restaurant. */
function restaurantOutlet(ctx: AppContext, outletId: string) {
  const outlet = ctx.outlets.find((o) => o.id === outletId);
  if (!outlet) throw new ActionError("This outlet was not found, or you don't have access to it.");
  if (outlet.kind !== "restaurant") {
    throw new ActionError("Tables are only for restaurant and café outlets. Turn on restaurant mode under Settings → Restaurant.");
  }
  return outlet;
}

async function assertAreaInOutlet(ctx: AppContext, areaId: string | null, outletId: string) {
  if (!areaId) return;
  const { data } = await ctx.supabase
    .from("dining_areas")
    .select("id")
    .eq("id", areaId)
    .eq("business_id", ctx.business.id)
    .eq("outlet_id", outletId)
    .maybeSingle();
  if (!data) throw new ActionError("That area was not found. Refresh the page and pick it again.", { area_id: ["Pick an area"] });
}

async function nextSortOrder(ctx: AppContext, table: "dining_areas" | "dining_tables", outletId: string): Promise<number> {
  const { data } = await ctx.supabase
    .from(table)
    .select("sort_order")
    .eq("business_id", ctx.business.id)
    .eq("outlet_id", outletId)
    .order("sort_order", { ascending: false })
    .limit(1);
  return Number((data?.[0] as { sort_order?: number } | undefined)?.sort_order ?? 0) + 10;
}

async function countRows(ctx: AppContext, table: "dining_areas" | "dining_tables", outletId: string): Promise<number> {
  const { count } = await ctx.supabase
    .from(table)
    .select("id", { count: "exact", head: true })
    .eq("business_id", ctx.business.id)
    .eq("outlet_id", outletId);
  return count ?? 0;
}

async function applyOrder(ctx: AppContext, table: "dining_areas" | "dining_tables", changes: Array<{ id: string; sort_order: number }>) {
  const results = await Promise.all(
    changes.map((c) => ctx.supabase.from(table).update({ sort_order: c.sort_order }).eq("id", c.id).eq("business_id", ctx.business.id)),
  );
  const failed = results.find((r) => r.error);
  if (failed) unwrap(failed);
}

/** True when a running order sits at the table (only checked for staff who can see orders). */
async function tableIsBusy(ctx: AppContext, tableId: string): Promise<boolean> {
  if (!ctx.can(ORDER_PERMS)) return false;
  const { count } = await ctx.supabase
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq("business_id", ctx.business.id)
    .eq("table_id", tableId)
    .in("status", [...ACTIVE_ORDER_STATUSES]);
  return (count ?? 0) > 0;
}

// ── Areas ────────────────────────────────────────────────────────────────────

/** Add an area (Indoor, Terrace…) or rename / switch off an existing one. */
export async function saveAreaAction(input: unknown) {
  return runAction(areaSchema, input, PERM, async (data, ctx) => {
    restaurantOutlet(ctx, data.outlet_id);
    if (data.id) {
      const row = check(
        await ctx.supabase
          .from("dining_areas")
          .update({ name: data.name, is_active: data.is_active })
          .eq("id", data.id)
          .eq("business_id", ctx.business.id)
          .eq("outlet_id", data.outlet_id)
          .select("id")
          .maybeSingle(),
        AREA_TAKEN,
      );
      if (!row) throw new ActionError("This area was not found. Refresh the page.");
      refresh();
      return { id: data.id };
    }
    if ((await countRows(ctx, "dining_areas", data.outlet_id)) >= MAX_AREAS_PER_OUTLET) {
      throw new ActionError(`An outlet can have up to ${MAX_AREAS_PER_OUTLET} areas.`);
    }
    const row = check(
      await ctx.supabase
        .from("dining_areas")
        .insert({
          business_id: ctx.business.id,
          outlet_id: data.outlet_id,
          name: data.name,
          is_active: data.is_active,
          sort_order: await nextSortOrder(ctx, "dining_areas", data.outlet_id),
          created_by: ctx.user.id,
        })
        .select("id")
        .single(),
      AREA_TAKEN,
    ) as { id: string };
    refresh();
    return { id: row.id };
  });
}

/** Delete an area. Its tables stay and move to "No area". */
export async function deleteAreaAction(input: unknown) {
  return runAction(tableIdSchema, input, PERM, async ({ id }, ctx) => {
    const rows = unwrap(
      await ctx.supabase.from("dining_areas").delete().eq("id", id).eq("business_id", ctx.business.id).select("id"),
    ) as Array<{ id: string }> | null;
    if (!rows?.length) throw new ActionError("This area was not found. Refresh the page.");
    refresh();
  });
}

/** Move an area one place up or down (areas in use first, as on the screen). */
export async function moveAreaAction(input: unknown) {
  return runAction(moveSchema, input, PERM, async ({ id, direction }, ctx) => {
    const { data: area } = await ctx.supabase
      .from("dining_areas")
      .select("outlet_id")
      .eq("id", id)
      .eq("business_id", ctx.business.id)
      .maybeSingle();
    if (!area) throw new ActionError("This area was not found. Refresh the page.");
    const rows = (
      unwrap(
        await ctx.supabase
          .from("dining_areas")
          .select("id, name, sort_order, is_active")
          .eq("business_id", ctx.business.id)
          .eq("outlet_id", (area as { outlet_id: string }).outlet_id)
          .limit(500),
      ) as Array<{ id: string; name: string; sort_order: number; is_active: boolean }>
    )
      .map((r) => ({ ...r, sort_order: Number(r.sort_order) }))
      .sort((a, b) => Number(b.is_active) - Number(a.is_active) || compareTables(a, b));
    const changes = reorder(rows, id, direction);
    if (!changes) return;
    await applyOrder(ctx, "dining_areas", changes);
    refresh();
  });
}

// ── Tables ───────────────────────────────────────────────────────────────────

/** Add one table or change one (name, seats, area, in use). */
export async function saveTableAction(input: unknown) {
  return runAction(tableSchema, input, PERM, async (data, ctx) => {
    restaurantOutlet(ctx, data.outlet_id);
    await assertAreaInOutlet(ctx, data.area_id, data.outlet_id);
    const fields = { name: data.name, seats: data.seats, area_id: data.area_id, is_active: data.is_active };
    if (data.id) {
      const row = check(
        await ctx.supabase
          .from("dining_tables")
          .update(fields)
          .eq("id", data.id)
          .eq("business_id", ctx.business.id)
          .eq("outlet_id", data.outlet_id)
          .select("id")
          .maybeSingle(),
        TABLE_TAKEN,
      );
      if (!row) throw new ActionError("This table was not found. Refresh the page.");
      refresh();
      return { id: data.id };
    }
    if ((await countRows(ctx, "dining_tables", data.outlet_id)) >= MAX_TABLES_PER_OUTLET) {
      throw new ActionError(`An outlet can have up to ${MAX_TABLES_PER_OUTLET} tables.`);
    }
    const row = check(
      await ctx.supabase
        .from("dining_tables")
        .insert({
          ...fields,
          business_id: ctx.business.id,
          outlet_id: data.outlet_id,
          sort_order: await nextSortOrder(ctx, "dining_tables", data.outlet_id),
          qr_token: newQrToken(),
          created_by: ctx.user.id,
        })
        .select("id")
        .single(),
      TABLE_TAKEN,
    ) as { id: string };
    refresh();
    return { id: row.id };
  });
}

/** Add T1–T10 in one go. Names that already exist are skipped. */
export async function addTablesAction(input: unknown) {
  return runAction(bulkTablesSchema, input, PERM, async (data, ctx) => {
    restaurantOutlet(ctx, data.outlet_id);
    await assertAreaInOutlet(ctx, data.area_id, data.outlet_id);

    const existing = (
      unwrap(
        await ctx.supabase
          .from("dining_tables")
          .select("name")
          .eq("business_id", ctx.business.id)
          .eq("outlet_id", data.outlet_id)
          .limit(2000),
      ) as Array<{ name: string }>
    ).map((t) => t.name);
    const taken = new Set(existing.map(nameKey));
    const wanted = bulkTableNames(data.prefix, data.start, data.count);
    const fresh = wanted.filter((n) => !taken.has(nameKey(n)));
    const skipped = wanted.filter((n) => taken.has(nameKey(n)));

    if (fresh.length === 0) {
      throw new ActionError("All of these tables already exist. Start from a higher number.", {
        start: ["These tables already exist"],
      });
    }
    if (existing.length + fresh.length > MAX_TABLES_PER_OUTLET) {
      throw new ActionError(
        `An outlet can have up to ${MAX_TABLES_PER_OUTLET} tables. You can add ${Math.max(0, MAX_TABLES_PER_OUTLET - existing.length)} more.`,
      );
    }

    let sort = await nextSortOrder(ctx, "dining_tables", data.outlet_id);
    check(
      await ctx.supabase.from("dining_tables").insert(
        fresh.map((name) => {
          const row = {
            business_id: ctx.business.id,
            outlet_id: data.outlet_id,
            area_id: data.area_id,
            name,
            seats: data.seats,
            sort_order: sort,
            qr_token: newQrToken(),
            created_by: ctx.user.id,
          };
          sort += 10;
          return row;
        }),
      ),
      "Someone just added a table with one of these names. Refresh the page and try again.",
    );
    refresh();
    return { added: fresh.length, skipped: skipped.length ? bulkPreview(skipped) : null };
  });
}

/** Switch a table off (hidden from the floor plan, no new orders at it) or back on. */
export async function setTableActiveAction(input: unknown) {
  return runAction(activeSchema, input, PERM, async ({ id, is_active }, ctx) => {
    const row = unwrap(
      await ctx.supabase
        .from("dining_tables")
        .update({ is_active })
        .eq("id", id)
        .eq("business_id", ctx.business.id)
        .select("id")
        .maybeSingle(),
    );
    if (!row) throw new ActionError("This table was not found. Refresh the page.");
    refresh();
  });
}

/** Delete a table. Not while an order is running at it. */
export async function deleteTableAction(input: unknown) {
  return runAction(tableIdSchema, input, PERM, async ({ id }, ctx) => {
    if (await tableIsBusy(ctx, id)) {
      throw new ActionError("An order is running at this table. Settle it or move it to another table first.");
    }
    const rows = unwrap(
      await ctx.supabase.from("dining_tables").delete().eq("id", id).eq("business_id", ctx.business.id).select("id"),
    ) as Array<{ id: string }> | null;
    if (!rows?.length) throw new ActionError("This table was not found. Refresh the page.");
    refresh();
  });
}

/** Move a table one place up or down inside its area. */
export async function moveTableAction(input: unknown) {
  return runAction(moveSchema, input, PERM, async ({ id, direction }, ctx) => {
    const { data: table } = await ctx.supabase
      .from("dining_tables")
      .select("outlet_id, area_id")
      .eq("id", id)
      .eq("business_id", ctx.business.id)
      .maybeSingle();
    if (!table) throw new ActionError("This table was not found. Refresh the page.");
    const { outlet_id, area_id } = table as { outlet_id: string; area_id: string | null };
    let query = ctx.supabase
      .from("dining_tables")
      .select("id, name, sort_order")
      .eq("business_id", ctx.business.id)
      .eq("outlet_id", outlet_id);
    query = area_id ? query.eq("area_id", area_id) : query.is("area_id", null);
    const rows = (unwrap(await query.limit(2000)) as Array<{ id: string; name: string; sort_order: number }>)
      .map((r) => ({ ...r, sort_order: Number(r.sort_order) }))
      .sort(compareTables);
    const changes = reorder(rows, id, direction);
    if (!changes) return;
    await applyOrder(ctx, "dining_tables", changes);
    refresh();
  });
}

/**
 * Give a table a new QR code. The old printed code stops working at once, so
 * the new one must be printed and put on the table.
 */
export async function regenerateTableQrAction(input: unknown) {
  return runAction(tableIdSchema, input, PERM, async ({ id }, ctx) => {
    const row = unwrap(
      await ctx.supabase
        .from("dining_tables")
        .update({ qr_token: newQrToken() })
        .eq("id", id)
        .eq("business_id", ctx.business.id)
        .select("id, name")
        .maybeSingle(),
    ) as { id: string; name: string } | null;
    if (!row) throw new ActionError("This table was not found. Refresh the page.");
    refresh();
    return row;
  });
}
