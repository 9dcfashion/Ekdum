"use server";

import { revalidatePath } from "next/cache";
import { ActionError, describeDbError, runAction, unwrap } from "@/lib/actions";
import type { AppContext } from "@/lib/auth/context";
import { fetchAll } from "@/lib/products/queries";
import { BUCKETS, isOwnProductImagePath } from "@/lib/storage";
import {
  dishSchema,
  menuCategorySchema,
  menuIdSchema,
  menuMoveSchema,
  modifierGroupSchema,
  stationSchema,
  type DishData,
} from "@/lib/validation/menu";
import { categorySiblings, type MenuCategoryRow } from "./sections";
import { fromPrice, planSizeSync, sizeProductName, type ExistingSize } from "./sizes";
import { nextSort, planMove, type SortableRow } from "./sort";

/**
 * Server Actions of the menu manager (/app/menu).
 *
 * Dishes are `products` rows, and the products RLS policies need
 * `products.manage`, so saving or deleting a dish (and making a category from
 * the dish editor) checks that. Add-on groups, stations and the menu order are
 * `menu.manage`; reordering also writes products / categories, so it needs
 * `products.manage` as well. Sold out is `setSoldOutAction` in
 * lib/restaurant/actions.ts.
 *
 * PostgREST has no multi-statement transactions, so each save runs its writes in
 * the order that leaves a usable menu if one step fails (and undoes a new dish
 * whose sizes could not be added).
 */

const PRODUCTS = { perm: "products.manage" } as const;
const MENU = { perm: "menu.manage" } as const;

interface DbError {
  message?: string;
  code?: string;
  details?: string | null;
  hint?: string | null;
}

interface DbResult<T> {
  data: T;
  error: DbError | null;
}

type Ctx = AppContext;

/** Unique indexes of the menu tables → the form field and message they belong to. */
const UNIQUE_FIELDS: Array<[RegExp, string, string]> = [
  [/product_categories_name_uniq/, "name", "A category with this name already exists"],
  [/kitchen_stations_name_uniq/, "name", "A station with this name already exists"],
  [/modifier_groups_name_uniq/, "name", "An add-on group with this name already exists"],
  [/modifiers_name_uniq/, "modifiers", "Two add-ons in this group have the same name"],
  [/products_sku_uniq/, "_form", "Another product already uses this code. Try again."],
  [/products_barcode_uniq/, "_form", "Another product already uses this barcode. Try again."],
];

/** Like unwrap(), but puts a duplicate name on the right form field. */
function unwrapMenu<T>(result: DbResult<T>): T {
  if (result.error) {
    const text = `${result.error.message ?? ""} ${result.error.details ?? ""}`;
    if (result.error.code === "23505") {
      for (const [pattern, field, message] of UNIQUE_FIELDS) {
        if (pattern.test(text)) throw new ActionError(message, field === "_form" ? undefined : { [field]: [message] });
      }
    }
    throw new ActionError(describeDbError(result.error));
  }
  return result.data;
}

/** The database refused a delete because old orders, bills or stock moves use the row. */
function inUse(error: DbError): boolean {
  return error.code === "23503" || /append-only|foreign key/i.test(error.message ?? "");
}

function fieldError(field: string, message: string): ActionError {
  return new ActionError(message, { [field]: [message] });
}

/** Every screen that shows the menu: the manager, the order screens, the products list. */
function refreshMenu() {
  revalidatePath("/app/menu", "layout");
  revalidatePath("/app/orders", "layout");
  revalidatePath("/app/products");
}

function refreshStations() {
  refreshMenu();
  revalidatePath("/app/kitchen");
}

async function applySorts(ctx: Ctx, table: string, column: string, moves: Array<{ id: string; sort: number }>) {
  const results = await Promise.all(
    moves.map((m) =>
      ctx.supabase
        .from(table)
        .update({ [column]: m.sort })
        .eq("id", m.id)
        .eq("business_id", ctx.business.id),
    ),
  );
  for (const r of results) unwrap(r);
}

// ── Dishes ───────────────────────────────────────────────────────────────────

interface CurrentDish {
  id: string;
  name: string;
  image_path: string | null;
  variant_of: string | null;
  is_menu_item: boolean;
  category_id: string | null;
  menu_sort: number;
  unit_code: string;
  cess_rate: number;
}

/** Menu dishes (main rows) of one category, for its order. */
async function dishesInCategory(ctx: Ctx, categoryId: string | null): Promise<SortableRow[]> {
  // A fresh query per page: the query builder keeps the filters it is given.
  const rows = await fetchAll<{ id: string; name: string; menu_sort: number }>((from, to) => {
    const query = ctx.supabase
      .from("products")
      .select("id, name, menu_sort")
      .eq("business_id", ctx.business.id)
      .eq("is_menu_item", true)
      .is("variant_of", null);
    return (categoryId ? query.eq("category_id", categoryId) : query.is("category_id", null))
      .order("id", { ascending: true })
      .range(from, to);
  });
  return rows.map((r) => ({ id: r.id, name: r.name, sort: Number(r.menu_sort ?? 0) }));
}

/** Checks the references of a dish (GST rate, category, station, add-on groups, photo) before any write. */
async function checkDishReferences(ctx: Ctx, data: DishData) {
  const biz = ctx.business.id;
  const [rates, category, station, groups] = await Promise.all([
    ctx.supabase.from("gst_rates").select("rate").eq("is_active", true),
    data.category_id
      ? ctx.supabase.from("product_categories").select("id").eq("business_id", biz).eq("id", data.category_id).maybeSingle()
      : Promise.resolve({ data: { id: null }, error: null }),
    data.station_id
      ? ctx.supabase.from("kitchen_stations").select("id").eq("business_id", biz).eq("id", data.station_id).maybeSingle()
      : Promise.resolve({ data: { id: null }, error: null }),
    data.modifier_group_ids.length > 0
      ? ctx.supabase.from("modifier_groups").select("id").eq("business_id", biz).in("id", data.modifier_group_ids)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const rateList = (unwrap(rates) ?? []) as Array<{ rate: number }>;
  if (!rateList.some((r) => Number(r.rate) === data.gst_rate)) {
    throw fieldError("gst_rate", "Pick a GST rate from the list");
  }
  if (!unwrap(category)) throw fieldError("category_id", "This category no longer exists. Pick another one.");
  if (!unwrap(station)) throw fieldError("station_id", "This kitchen station no longer exists. Pick another one.");
  if (((unwrap(groups) ?? []) as unknown[]).length !== data.modifier_group_ids.length) {
    throw fieldError("modifier_group_ids", "One of the add-on groups no longer exists. Reload the page and try again.");
  }
  if (data.image_path && !isOwnProductImagePath(biz, data.image_path)) {
    throw fieldError("image_path", "That photo does not belong to this business. Add it again.");
  }
}

/** Bring the size rows of a dish in line with the form. Returns warnings for sizes that had to be kept. */
async function syncSizes(ctx: Ctx, dishId: string, data: DishData, unitCode: string, cessRate: number): Promise<string[]> {
  const biz = ctx.business.id;
  const existing = (unwrap(
    await ctx.supabase.from("products").select("id, variant_label, is_menu_item").eq("business_id", biz).eq("variant_of", dishId).limit(200),
  ) ?? []) as Array<{ id: string; variant_label: string | null; is_menu_item: boolean }>;
  const plan = planSizeSync(
    existing.map((s): ExistingSize => ({ id: s.id, label: s.variant_label ?? "", on_menu: s.is_menu_item })),
    data.sizes,
  );

  // What every size shares with its dish (docs/RESTAURANTS.md §1.8).
  const shared = {
    category_id: data.category_id,
    food_type: data.food_type,
    station_id: data.station_id,
    gst_rate: data.gst_rate,
    cess_rate: cessRate,
    price_includes_tax: data.price_includes_tax,
    hsn_code: data.hsn_code,
    unit_code: unitCode,
    track_inventory: data.track_inventory,
    is_menu_item: true,
    // A switched-off dish takes its sizes off billing too (the shop POS lists sizes on their own).
    is_active: data.is_active,
    ...(data.track_inventory ? {} : { low_stock_threshold: null }),
  };

  for (const u of plan.update) {
    unwrapMenu(
      await ctx.supabase
        .from("products")
        .update({
          ...shared,
          name: sizeProductName(data.name, u.label),
          variant_label: u.label,
          sale_price_paise: u.price_paise,
          menu_sort: u.sort,
        })
        .eq("id", u.id)
        .eq("business_id", biz),
    );
  }
  if (plan.insert.length > 0) {
    unwrapMenu(
      await ctx.supabase.from("products").insert(
        plan.insert.map((s) => ({
          ...shared,
          business_id: biz,
          created_by: ctx.user.id,
          variant_of: dishId,
          variant_label: s.label,
          name: sizeProductName(data.name, s.label),
          sale_price_paise: s.price_paise,
          menu_sort: s.sort,
          has_variants: false,
        })),
      ),
    );
  }

  const warnings: string[] = [];
  let kept = 0;
  for (const id of plan.remove) {
    const { data: deleted, error } = await ctx.supabase.from("products").delete().eq("id", id).eq("business_id", biz).select("id");
    if (!error && deleted && deleted.length > 0) continue;
    if (error && !inUse(error)) throw new ActionError(describeDbError(error));
    // Used on old orders or bills: keep the row for history, off the menu and off billing.
    const switchedOff = (unwrap(
      await ctx.supabase
        .from("products")
        .update({ is_active: false, is_menu_item: false })
        .eq("id", id)
        .eq("business_id", biz)
        .select("id"),
    ) ?? []) as Array<{ id: string }>;
    if (switchedOff.length > 0) kept += 1;
  }
  if (kept > 0) {
    warnings.push(
      kept === 1
        ? "One removed size is on old orders or bills, so it was switched off instead of deleted."
        : `${kept} removed sizes are on old orders or bills, so they were switched off instead of deleted.`,
    );
  }
  return warnings;
}

/** Attach the chosen add-on groups to the dish, in the chosen order. */
async function syncGroups(ctx: Ctx, dishId: string, wanted: string[]): Promise<string[]> {
  const biz = ctx.business.id;
  const current = ((unwrap(
    await ctx.supabase.from("product_modifier_groups").select("group_id, sort_order").eq("business_id", biz).eq("product_id", dishId),
  ) ?? []) as Array<{ group_id: string; sort_order: number }>)
    .sort((a, b) => Number(a.sort_order) - Number(b.sort_order))
    .map((l) => l.group_id);
  const same = current.length === wanted.length && current.every((g, i) => g === wanted[i]);
  if (same) return [];
  if (!ctx.can("menu.manage")) {
    return ["The add-ons of this dish were not changed: that needs permission to manage the menu."];
  }
  const removed = current.filter((g) => !wanted.includes(g));
  if (removed.length > 0) {
    unwrap(
      await ctx.supabase.from("product_modifier_groups").delete().eq("business_id", biz).eq("product_id", dishId).in("group_id", removed),
    );
  }
  if (wanted.length > 0) {
    unwrap(
      await ctx.supabase.from("product_modifier_groups").upsert(
        wanted.map((groupId, i) => ({ product_id: dishId, group_id: groupId, business_id: biz, sort_order: (i + 1) * 10 })),
        { onConflict: "product_id,group_id" },
      ),
    );
  }
  return [];
}

/**
 * Add or change a dish: the main products row and, for a dish that comes in
 * sizes, one products row per size (the main row is then a menu card only:
 * `has_variants`, never sold directly).
 */
export async function saveDishAction(input: unknown) {
  return runAction(dishSchema, input, PRODUCTS, async (data, ctx) => {
    const biz = ctx.business.id;
    await checkDishReferences(ctx, data);

    let current: CurrentDish | null = null;
    if (data.id) {
      current = unwrap(
        await ctx.supabase
          .from("products")
          .select("id, name, image_path, variant_of, is_menu_item, category_id, menu_sort, unit_code, cess_rate")
          .eq("id", data.id)
          .eq("business_id", biz)
          .maybeSingle(),
      ) as CurrentDish | null;
      if (!current) throw new ActionError("This dish no longer exists");
      if (current.variant_of) throw new ActionError("This is a size of another dish. Open the main dish to change it.");
    }

    // A new dish, a dish moved to another category, or a product joining the menu goes to the end of its category.
    let menuSort = Number(current?.menu_sort ?? 0);
    if (!current || !current.is_menu_item || current.category_id !== data.category_id) {
      menuSort = nextSort((await dishesInCategory(ctx, data.category_id)).filter((d) => d.id !== current?.id));
    }

    const sized = data.has_sizes;
    const mainRow: Record<string, unknown> = {
      name: data.name,
      category_id: data.category_id,
      description: data.description,
      food_type: data.food_type,
      image_path: data.image_path,
      station_id: data.station_id,
      gst_rate: data.gst_rate,
      price_includes_tax: data.price_includes_tax,
      hsn_code: data.hsn_code,
      is_active: data.is_active,
      is_menu_item: true,
      has_variants: sized,
      // A dish with sizes is never sold itself; its row carries the lowest size price for lists.
      sale_price_paise: sized ? fromPrice(data.sizes) : (data.price_paise ?? 0),
      track_inventory: sized ? false : data.track_inventory,
      menu_sort: menuSort,
    };
    if (sized || !data.track_inventory) mainRow.low_stock_threshold = null;

    let id: string;
    const warnings: string[] = [];
    if (current) {
      const updated = unwrapMenu(
        await ctx.supabase.from("products").update(mainRow).eq("id", current.id).eq("business_id", biz).select("id").maybeSingle(),
      ) as { id: string } | null;
      if (!updated) throw new ActionError("This dish no longer exists");
      id = current.id;
      warnings.push(...(await syncSizes(ctx, id, data, current.unit_code, Number(current.cess_rate ?? 0))));
      if (current.image_path && current.image_path !== data.image_path) {
        // Best effort: a leftover file is harmless, and the dish is already saved.
        await ctx.supabase.storage.from(BUCKETS.productImages).remove([current.image_path]);
      }
    } else {
      // Product codes (sku / barcode) are filled in by the database.
      const created = unwrapMenu(
        await ctx.supabase
          .from("products")
          .insert({ ...mainRow, business_id: biz, created_by: ctx.user.id, unit_code: "NOS", cess_rate: 0 })
          .select("id")
          .single(),
      ) as { id: string };
      id = created.id;
      try {
        warnings.push(...(await syncSizes(ctx, id, data, "NOS", 0)));
      } catch (error) {
        // Do not leave a half-made dish behind; the owner can simply save again.
        await ctx.supabase.from("products").delete().eq("id", id).eq("business_id", biz);
        throw error;
      }
    }

    try {
      warnings.push(...(await syncGroups(ctx, id, data.modifier_group_ids)));
    } catch (error) {
      // The dish itself is saved: say so rather than fail (a retry of a new dish would add it twice).
      if (!(error instanceof ActionError)) console.error("[menu] add-on groups not saved", error instanceof Error ? error.message : error);
      const reason = error instanceof ActionError ? error.message : "please try again";
      warnings.push(`The dish was saved, but its add-ons were not changed: ${reason}`);
    }

    refreshMenu();
    return { id, warnings };
  });
}

/** Delete a dish (and its sizes). Refused when old orders or bills use it: switch it off instead. */
export async function deleteDishAction(input: unknown) {
  return runAction(menuIdSchema, input, PRODUCTS, async (data, ctx) => {
    const biz = ctx.business.id;
    const dish = unwrap(
      await ctx.supabase.from("products").select("id, variant_of, image_path").eq("id", data.id).eq("business_id", biz).maybeSingle(),
    ) as { id: string; variant_of: string | null; image_path: string | null } | null;
    if (!dish) throw new ActionError("This dish no longer exists");
    if (dish.variant_of) throw new ActionError("This is a size of another dish. Open the main dish to change it.");

    const { data: deleted, error } = await ctx.supabase.from("products").delete().eq("id", dish.id).eq("business_id", biz).select("id");
    if (error) {
      if (inUse(error)) {
        throw new ActionError(
          'This dish is on old orders, bills or stock records, so it cannot be deleted. Switch off "On the menu" instead to hide it.',
        );
      }
      throw new ActionError(describeDbError(error));
    }
    if (!deleted || deleted.length === 0) throw new ActionError("This dish no longer exists");
    if (dish.image_path) await ctx.supabase.storage.from(BUCKETS.productImages).remove([dish.image_path]);
    refreshMenu();
    return { id: dish.id };
  });
}

/** Move a dish one place up or down within its category. */
export async function moveDishAction(input: unknown) {
  return runAction(menuMoveSchema, input, MENU, async (data, ctx) => {
    if (!ctx.can("products.manage")) {
      throw new ActionError("Changing the order of dishes also needs permission to manage products.");
    }
    const dish = unwrap(
      await ctx.supabase
        .from("products")
        .select("id, category_id, variant_of, is_menu_item")
        .eq("id", data.id)
        .eq("business_id", ctx.business.id)
        .maybeSingle(),
    ) as { id: string; category_id: string | null; variant_of: string | null; is_menu_item: boolean } | null;
    if (!dish || dish.variant_of || !dish.is_menu_item) throw new ActionError("This dish is not on the menu any more");
    const moves = planMove(await dishesInCategory(ctx, dish.category_id), dish.id, data.direction);
    await applySorts(ctx, "products", "menu_sort", moves);
    refreshMenu();
    return { moved: moves.length > 0 };
  });
}

// ── Categories ───────────────────────────────────────────────────────────────

/** Make a category from the dish editor. It goes to the end of the menu (or of its parent). */
export async function createMenuCategoryAction(input: unknown) {
  return runAction(menuCategorySchema, input, PRODUCTS, async (data, ctx) => {
    const biz = ctx.business.id;
    if (data.parent_id) {
      const parent = unwrap(
        await ctx.supabase.from("product_categories").select("id, parent_id").eq("id", data.parent_id).eq("business_id", biz).maybeSingle(),
      ) as { id: string; parent_id: string | null } | null;
      if (!parent) throw fieldError("parent_id", "The parent category no longer exists");
      if (parent.parent_id) throw fieldError("parent_id", "Categories can only be nested one level deep");
    }
    let siblings = ctx.supabase.from("product_categories").select("sort_order").eq("business_id", biz);
    siblings = data.parent_id ? siblings.eq("parent_id", data.parent_id) : siblings.is("parent_id", null);
    const sorts = ((unwrap(await siblings.limit(2000)) ?? []) as Array<{ sort_order: number }>).map((r) => ({ sort: Number(r.sort_order ?? 0) }));
    const row = unwrapMenu(
      await ctx.supabase
        .from("product_categories")
        .insert({ business_id: biz, name: data.name, parent_id: data.parent_id, sort_order: nextSort(sorts), created_by: ctx.user.id })
        .select("id, name, parent_id")
        .single(),
    ) as { id: string; name: string; parent_id: string | null };
    revalidatePath("/app/products", "layout");
    refreshMenu();
    return row;
  });
}

/** Move a menu section one place up or down among the sections next to it. */
export async function moveMenuCategoryAction(input: unknown) {
  return runAction(menuMoveSchema, input, MENU, async (data, ctx) => {
    if (!ctx.can("products.manage")) {
      throw new ActionError("Changing the order of sections also needs permission to manage products.");
    }
    const biz = ctx.business.id;
    const [categoriesRes, dishes] = await Promise.all([
      ctx.supabase.from("product_categories").select("id, name, parent_id, sort_order").eq("business_id", biz).limit(2000),
      fetchAll<{ category_id: string }>((from, to) =>
        ctx.supabase
          .from("products")
          .select("category_id")
          .eq("business_id", biz)
          .eq("is_menu_item", true)
          .is("variant_of", null)
          .not("category_id", "is", null)
          .order("id", { ascending: true })
          .range(from, to),
      ),
    ]);
    const categories: MenuCategoryRow[] = ((unwrap(categoriesRes) ?? []) as Array<{
      id: string;
      name: string;
      parent_id: string | null;
      sort_order: number;
    }>).map((c) => ({ id: c.id, name: c.name, parent_id: c.parent_id, sort: Number(c.sort_order ?? 0) }));
    const siblings = categorySiblings(categories, new Set(dishes.map((d) => d.category_id)), data.id);
    if (siblings.length === 0) throw new ActionError("This category is not on the menu any more");
    const moves = planMove(siblings, data.id, data.direction);
    await applySorts(ctx, "product_categories", "sort_order", moves);
    refreshMenu();
    return { moved: moves.length > 0 };
  });
}

// ── Kitchen stations ─────────────────────────────────────────────────────────

async function stationRows(ctx: Ctx): Promise<SortableRow[]> {
  const rows = (unwrap(
    await ctx.supabase.from("kitchen_stations").select("id, name, sort_order").eq("business_id", ctx.business.id).limit(200),
  ) ?? []) as Array<{ id: string; name: string; sort_order: number }>;
  return rows.map((r) => ({ id: r.id, name: r.name, sort: Number(r.sort_order ?? 0) }));
}

export async function saveStationAction(input: unknown) {
  return runAction(stationSchema, input, MENU, async (data, ctx) => {
    const biz = ctx.business.id;
    let row: { id: string } | null;
    if (data.id) {
      row = unwrapMenu(
        await ctx.supabase
          .from("kitchen_stations")
          .update({ name: data.name, is_active: data.is_active })
          .eq("id", data.id)
          .eq("business_id", biz)
          .select("id")
          .maybeSingle(),
      ) as { id: string } | null;
      if (!row) throw new ActionError("This station no longer exists");
    } else {
      const existing = await stationRows(ctx);
      if (existing.length >= 50) throw new ActionError("You can have at most 50 kitchen stations");
      row = unwrapMenu(
        await ctx.supabase
          .from("kitchen_stations")
          .insert({ business_id: biz, name: data.name, is_active: data.is_active, sort_order: nextSort(existing), created_by: ctx.user.id })
          .select("id")
          .single(),
      ) as { id: string };
    }
    refreshStations();
    return { id: row.id };
  });
}

/** Delete a station. Its dishes (and items already sent) simply have no station afterwards. */
export async function deleteStationAction(input: unknown) {
  return runAction(menuIdSchema, input, MENU, async (data, ctx) => {
    const deleted = (unwrap(
      await ctx.supabase.from("kitchen_stations").delete().eq("id", data.id).eq("business_id", ctx.business.id).select("id"),
    ) ?? []) as Array<{ id: string }>;
    if (deleted.length === 0) throw new ActionError("This station no longer exists");
    refreshStations();
    return { id: data.id };
  });
}

export async function moveStationAction(input: unknown) {
  return runAction(menuMoveSchema, input, MENU, async (data, ctx) => {
    const moves = planMove(await stationRows(ctx), data.id, data.direction);
    await applySorts(ctx, "kitchen_stations", "sort_order", moves);
    refreshStations();
    return { moved: moves.length > 0 };
  });
}

// ── Add-on groups ────────────────────────────────────────────────────────────

async function groupRows(ctx: Ctx): Promise<SortableRow[]> {
  const rows = (unwrap(
    await ctx.supabase.from("modifier_groups").select("id, name, sort_order").eq("business_id", ctx.business.id).limit(1000),
  ) ?? []) as Array<{ id: string; name: string; sort_order: number }>;
  return rows.map((r) => ({ id: r.id, name: r.name, sort: Number(r.sort_order ?? 0) }));
}

/** Save an add-on group together with its add-ons (added, changed and removed in one go). */
export async function saveModifierGroupAction(input: unknown) {
  return runAction(modifierGroupSchema, input, MENU, async (data, ctx) => {
    const biz = ctx.business.id;
    const groupFields = { name: data.name, min_select: data.min_select, max_select: data.max_select, is_active: data.is_active };

    let groupId: string;
    const isNew = !data.id;
    if (data.id) {
      const row = unwrapMenu(
        await ctx.supabase.from("modifier_groups").update(groupFields).eq("id", data.id).eq("business_id", biz).select("id").maybeSingle(),
      ) as { id: string } | null;
      if (!row) throw new ActionError("This add-on group no longer exists");
      groupId = row.id;
    } else {
      const existing = await groupRows(ctx);
      if (existing.length >= 200) throw new ActionError("You can have at most 200 add-on groups");
      const row = unwrapMenu(
        await ctx.supabase
          .from("modifier_groups")
          .insert({ ...groupFields, business_id: biz, sort_order: nextSort(existing), created_by: ctx.user.id })
          .select("id")
          .single(),
      ) as { id: string };
      groupId = row.id;
    }

    try {
      const current = new Set(
        ((unwrap(await ctx.supabase.from("modifiers").select("id").eq("business_id", biz).eq("group_id", groupId)) ?? []) as Array<{
          id: string;
        }>).map((m) => m.id),
      );
      const keep = new Set(data.modifiers.flatMap((m) => (m.id && current.has(m.id) ? [m.id] : [])));
      const removed = [...current].filter((id) => !keep.has(id));
      // Orders keep their own copy of the add-ons they used, so removed ones can simply go.
      if (removed.length > 0) unwrap(await ctx.supabase.from("modifiers").delete().eq("business_id", biz).in("id", removed));

      const inserts: Array<Record<string, unknown>> = [];
      for (const [i, m] of data.modifiers.entries()) {
        const fields = { name: m.name, price_paise: m.price, is_active: m.is_active, sort_order: (i + 1) * 10 };
        if (m.id && keep.has(m.id)) {
          unwrapMenu(await ctx.supabase.from("modifiers").update(fields).eq("id", m.id).eq("business_id", biz));
        } else {
          inserts.push({ ...fields, business_id: biz, group_id: groupId });
        }
      }
      if (inserts.length > 0) unwrapMenu(await ctx.supabase.from("modifiers").insert(inserts));
    } catch (error) {
      if (isNew) await ctx.supabase.from("modifier_groups").delete().eq("id", groupId).eq("business_id", biz);
      throw error;
    }

    refreshMenu();
    return { id: groupId };
  });
}

/** Delete an add-on group with its add-ons; dishes lose it. Past orders keep the add-ons they had. */
export async function deleteModifierGroupAction(input: unknown) {
  return runAction(menuIdSchema, input, MENU, async (data, ctx) => {
    const deleted = (unwrap(
      await ctx.supabase.from("modifier_groups").delete().eq("id", data.id).eq("business_id", ctx.business.id).select("id"),
    ) ?? []) as Array<{ id: string }>;
    if (deleted.length === 0) throw new ActionError("This add-on group no longer exists");
    refreshMenu();
    return { id: data.id };
  });
}

export async function moveModifierGroupAction(input: unknown) {
  return runAction(menuMoveSchema, input, MENU, async (data, ctx) => {
    const moves = planMove(await groupRows(ctx), data.id, data.direction);
    await applySorts(ctx, "modifier_groups", "sort_order", moves);
    refreshMenu();
    return { moved: moves.length > 0 };
  });
}
