"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ActionError, runAction, unwrap } from "@/lib/actions";
import type { AppContext } from "@/lib/auth/context";
import { fetchAll } from "@/lib/products/queries";
import type { FoodType } from "@/lib/types/db";
import { quickDishSchema } from "@/lib/validation/onboarding";
import { findMenuPack, menuNameKey, missingPackDishes, starterDishRow, starterSizeRows } from "./packs";
import { SORT_STEP, nextSort } from "./sort";

/**
 * Starter menus and the quick "add a dish" of onboarding. Dishes are `products`
 * rows, so both need `products.manage`; both also work before onboarding is done.
 * PostgREST has no transactions, so a pack whose sizes cannot be saved is undone.
 */

const PRODUCTS = { perm: "products.manage", allowDuringOnboarding: true } as const;

interface AddedDish {
  id: string;
  name: string;
  food_type: FoodType | null;
}

/** Every screen that lists dishes or products. */
function refresh() {
  revalidatePath("/app/menu", "layout");
  revalidatePath("/app/orders", "layout");
  revalidatePath("/app/products");
  revalidatePath("/app/pos");
  revalidatePath("/onboarding");
}

/** Names of the business's dishes and products (main rows only: a size carries its dish's name). */
async function productNames(ctx: AppContext): Promise<string[]> {
  try {
    const rows = await fetchAll<{ id: string; name: string }>((from, to) =>
      ctx.supabase
        .from("products")
        .select("id, name")
        .eq("business_id", ctx.business.id)
        .is("variant_of", null)
        .order("id", { ascending: true })
        .range(from, to),
    );
    return rows.map((r) => r.name);
  } catch {
    throw new ActionError("Could not read your menu. Please try again.");
  }
}

/** New dishes go to the kitchen station when the business has exactly one (the usual "Kitchen"). */
async function defaultStationId(ctx: AppContext): Promise<string | null> {
  const { data } = await ctx.supabase
    .from("kitchen_stations")
    .select("id")
    .eq("business_id", ctx.business.id)
    .eq("is_active", true)
    .limit(2);
  const rows = (data ?? []) as Array<{ id: string }>;
  return rows.length === 1 ? rows[0].id : null;
}

/** The ids of top-level categories with these names, creating the missing ones at the end of the menu. */
async function ensureCategories(ctx: AppContext, names: string[]): Promise<{ ids: Map<string, string>; created: string[] }> {
  const biz = ctx.business.id;
  const read = async () =>
    (unwrap(
      await ctx.supabase.from("product_categories").select("id, name, sort_order").eq("business_id", biz).is("parent_id", null).limit(2000),
    ) ?? []) as Array<{ id: string; name: string; sort_order: number | null }>;

  const existing = await read();
  const ids = new Map(existing.map((c) => [menuNameKey(c.name), c.id]));
  const wanted = names.filter((n) => !ids.has(menuNameKey(n)));
  if (wanted.length === 0) return { ids, created: [] };

  let sort = nextSort(existing.map((c) => ({ sort: Number(c.sort_order ?? 0) })));
  const rows = wanted.map((name) => {
    const row = { business_id: biz, name, parent_id: null, sort_order: sort, created_by: ctx.user.id };
    sort += SORT_STEP;
    return row;
  });
  const { data, error } = await ctx.supabase.from("product_categories").insert(rows).select("id, name");
  if (error) {
    // Someone added one of these categories a moment ago: use theirs.
    if (error.code !== "23505") unwrap({ data: null, error });
    for (const c of await read()) ids.set(menuNameKey(c.name), c.id);
    if (names.some((n) => !ids.has(menuNameKey(n)))) throw new ActionError("Could not add the menu sections. Please try again.");
    return { ids, created: [] };
  }
  const created = (data ?? []) as Array<{ id: string; name: string }>;
  for (const c of created) ids.set(menuNameKey(c.name), c.id);
  return { ids, created: created.map((c) => c.id) };
}

/** Where the next dish goes in each category: after its last dish. */
async function nextDishSorts(ctx: AppContext, categoryIds: string[]): Promise<Map<string, number>> {
  const rows = (unwrap(
    await ctx.supabase
      .from("products")
      .select("category_id, menu_sort")
      .eq("business_id", ctx.business.id)
      .eq("is_menu_item", true)
      .is("variant_of", null)
      .in("category_id", categoryIds)
      .limit(5000),
  ) ?? []) as Array<{ category_id: string; menu_sort: number | null }>;
  const result = new Map<string, number>();
  for (const id of categoryIds) {
    result.set(id, nextSort(rows.filter((r) => r.category_id === id).map((r) => ({ sort: Number(r.menu_sort ?? 0) }))));
  }
  return result;
}

/**
 * Add a starter menu: its sections (categories) and the dishes the business does
 * not have yet, with sizes as their own rows. Returns how many dishes were added.
 */
export async function addMenuPackAction(input: unknown) {
  return runAction(z.object({ pack: z.string().trim().min(1).max(40) }), input, PRODUCTS, async (data, ctx) => {
    const pack = findMenuPack(data.pack);
    if (!pack) throw new ActionError("This starter menu is not available any more. Reload the page.");
    const biz = ctx.business.id;

    const missing = missingPackDishes(pack, await productNames(ctx));
    if (missing.length === 0) return { added: 0, dishes: [] as AddedDish[] };

    const { ids: categoryIds, created } = await ensureCategories(
      ctx,
      missing.map((c) => c.name),
    );
    const categoryOf = (name: string) => categoryIds.get(menuNameKey(name)) as string;
    const [station, sorts] = await Promise.all([defaultStationId(ctx), nextDishSorts(ctx, missing.map((c) => categoryOf(c.name)))]);

    const owner = { business_id: biz, created_by: ctx.user.id };
    const mains = missing.flatMap((category) => {
      const categoryId = categoryOf(category.name);
      let sort = sorts.get(categoryId) ?? SORT_STEP;
      return category.dishes.map((d) => {
        const row = { ...starterDishRow(d, { category_id: categoryId, station_id: station, menu_sort: sort }), ...owner };
        sort += SORT_STEP;
        return row;
      });
    });

    const inserted = (unwrap(await ctx.supabase.from("products").insert(mains).select("id, name, food_type")) ?? []) as AddedDish[];
    const idOf = new Map(inserted.map((r) => [menuNameKey(r.name), r.id]));

    const sizes = missing.flatMap((category) =>
      category.dishes.flatMap((d) => {
        const mainId = idOf.get(menuNameKey(d.name));
        if (!mainId) return [];
        return starterSizeRows(d, mainId, { category_id: categoryOf(category.name), station_id: station }).map((row) => ({ ...row, ...owner }));
      }),
    );
    if (sizes.length > 0) {
      const { error } = await ctx.supabase.from("products").insert(sizes);
      if (error) {
        // Do not leave dishes without their sizes behind. Deleting a dish deletes its sizes too.
        await ctx.supabase.from("products").delete().eq("business_id", biz).in("id", inserted.map((r) => r.id));
        if (created.length > 0) await ctx.supabase.from("product_categories").delete().eq("business_id", biz).in("id", created);
        unwrap({ data: null, error });
      }
    }

    refresh();
    return { added: inserted.length, dishes: inserted };
  });
}

/** Add one dish (name, price, veg / non-veg / egg) with the restaurant defaults. Onboarding's quick add. */
export async function quickAddDishAction(input: unknown) {
  return runAction(quickDishSchema, input, PRODUCTS, async (data, ctx) => {
    const biz = ctx.business.id;
    const taken = new Set((await productNames(ctx)).map(menuNameKey));
    if (taken.has(menuNameKey(data.name))) {
      const message = "A dish or product with this name already exists";
      throw new ActionError(message, { name: [message] });
    }

    const [station, existing] = await Promise.all([
      defaultStationId(ctx),
      ctx.supabase
        .from("products")
        .select("menu_sort")
        .eq("business_id", biz)
        .eq("is_menu_item", true)
        .is("variant_of", null)
        .is("category_id", null)
        .limit(5000),
    ]);
    const sorts = ((existing.data ?? []) as Array<{ menu_sort: number | null }>).map((r) => ({ sort: Number(r.menu_sort ?? 0) }));

    const row = starterDishRow(
      { name: data.name, price_paise: data.price, food_type: data.food_type },
      { category_id: null, station_id: station, menu_sort: nextSort(sorts) },
    );
    const dish = unwrap(
      await ctx.supabase
        .from("products")
        .insert({ ...row, business_id: biz, created_by: ctx.user.id })
        .select("id, name, food_type")
        .single(),
    ) as AddedDish;
    refresh();
    return dish;
  });
}
