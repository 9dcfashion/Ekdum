import "server-only";
import type { AppContext } from "@/lib/auth/context";
import { istDateString } from "@/lib/dates";
import { categoryOptions, fetchAll, loadGstRates, type CategoryOption } from "@/lib/products/queries";
import { loadStations } from "@/lib/restaurant/queries";
import type { FoodType, KitchenStationRow } from "@/lib/restaurant/types";
import type { ProductCategory } from "@/lib/types/db";
import type { MenuCategoryRow } from "./sections";
import { inMenuOrder } from "./sort";

/**
 * Server loaders for the menu manager (/app/menu). They read with the signed-in
 * user's client, so RLS applies: dishes need `products.view`; stations, add-on
 * groups and their links are readable by every member.
 */

type Ctx = Pick<AppContext, "supabase" | "business" | "can">;

const PRODUCT_COLUMNS =
  "id, name, description, category_id, food_type, image_path, station_id, variant_of, variant_label, has_variants, " +
  "is_menu_item, is_active, menu_sort, sold_out_on, sale_price_paise, price_includes_tax, gst_rate, hsn_code, unit_code, " +
  "track_inventory, updated_at";

/** A products row as the menu screens read it. */
export interface MenuProduct {
  id: string;
  name: string;
  description: string | null;
  category_id: string | null;
  food_type: FoodType | null;
  image_path: string | null;
  station_id: string | null;
  variant_of: string | null;
  variant_label: string | null;
  has_variants: boolean;
  is_menu_item: boolean;
  is_active: boolean;
  menu_sort: number;
  sold_out_on: string | null;
  sale_price_paise: number;
  price_includes_tax: boolean;
  gst_rate: number;
  hsn_code: string | null;
  unit_code: string;
  track_inventory: boolean;
  updated_at: string;
}

function normalise(p: MenuProduct): MenuProduct {
  return {
    ...p,
    menu_sort: Number(p.menu_sort ?? 0),
    sale_price_paise: Number(p.sale_price_paise ?? 0),
    gst_rate: Number(p.gst_rate ?? 0),
  };
}

function asRows<T>(result: { data: unknown; error: { message: string } | null }): { data: T[] | null; error: { message: string } | null } {
  return { data: (result.data as T[] | null) ?? null, error: result.error };
}

/** Sort key of a product in its list: menu order, then name. */
const productOrder = (p: MenuProduct) => ({ id: p.id, name: p.name, sort: p.menu_sort });

// ── The menu list ────────────────────────────────────────────────────────────

export interface ManagerSize {
  id: string;
  label: string;
  price_paise: number;
  is_active: boolean;
  sold_out: boolean;
}

export interface ManagerDish {
  id: string;
  name: string;
  description: string | null;
  category_id: string | null;
  food_type: FoodType | null;
  image_path: string | null;
  station_id: string | null;
  is_active: boolean;
  has_sizes: boolean;
  /** The dish price (for a dish with sizes, its cheapest size). */
  price_paise: number;
  /** Sizes on the menu, in menu order. */
  sizes: ManagerSize[];
  /** Sold out for today: the dish itself, or every size. */
  sold_out: boolean;
  /** Some sizes (not all) are sold out today. */
  sold_out_partly: boolean;
  menu_sort: number;
  /** Names of the add-on groups attached to the dish, in display order. */
  group_names: string[];
}

export interface MenuManagerData {
  /** Every product category of the business (menu sections are built from these). */
  categories: MenuCategoryRow[];
  /** Menu dishes (main rows), in menu order within each category. */
  dishes: ManagerDish[];
  stations: KitchenStationRow[];
  /** IST date the sold-out flags were read for. */
  today: string;
}

/** Everything the menu list shows: dishes with sizes, sold-out state, stations and add-on groups. */
export async function loadMenuManager(ctx: Ctx): Promise<MenuManagerData> {
  const biz = ctx.business.id;
  const today = istDateString();
  const [mains, sizeRows, categoriesRes, stations, links, groupsRes] = await Promise.all([
    fetchAll<MenuProduct>((from, to) =>
      ctx.supabase
        .from("products")
        .select(PRODUCT_COLUMNS)
        .eq("business_id", biz)
        .eq("is_menu_item", true)
        .is("variant_of", null)
        .order("id", { ascending: true })
        .range(from, to)
        .then(asRows<MenuProduct>),
    ),
    fetchAll<MenuProduct>((from, to) =>
      ctx.supabase
        .from("products")
        .select(PRODUCT_COLUMNS)
        .eq("business_id", biz)
        .eq("is_menu_item", true)
        .not("variant_of", "is", null)
        .order("id", { ascending: true })
        .range(from, to)
        .then(asRows<MenuProduct>),
    ),
    ctx.supabase.from("product_categories").select("id, name, parent_id, sort_order").eq("business_id", biz).limit(2000),
    loadStations(ctx, { includeInactive: true }),
    fetchAll<{ product_id: string; group_id: string; sort_order: number }>((from, to) =>
      ctx.supabase
        .from("product_modifier_groups")
        .select("product_id, group_id, sort_order")
        .eq("business_id", biz)
        .order("product_id", { ascending: true })
        .order("group_id", { ascending: true })
        .range(from, to),
    ),
    ctx.supabase.from("modifier_groups").select("id, name, sort_order").eq("business_id", biz).limit(1000),
  ]);
  if (categoriesRes.error || groupsRes.error) throw new Error("Could not load the menu. Please try again.");

  const groupRows = (groupsRes.data ?? []) as Array<{ id: string; name: string; sort_order: number }>;
  const groupRank = new Map(
    inMenuOrder(groupRows.map((g) => ({ id: g.id, name: g.name, sort: Number(g.sort_order ?? 0) }))).map((g, i) => [g.id, i]),
  );
  const groupName = new Map(groupRows.map((g) => [g.id, g.name]));
  const groupsByDish = new Map<string, Array<{ id: string; sort: number }>>();
  for (const l of links) {
    const list = groupsByDish.get(l.product_id) ?? [];
    list.push({ id: l.group_id, sort: Number(l.sort_order ?? 0) });
    groupsByDish.set(l.product_id, list);
  }

  const sizesByDish = new Map<string, MenuProduct[]>();
  for (const s of sizeRows.map(normalise)) {
    const list = sizesByDish.get(s.variant_of!) ?? [];
    list.push(s);
    sizesByDish.set(s.variant_of!, list);
  }

  const dishes: ManagerDish[] = inMenuOrder(mains.map(normalise).map((p) => ({ ...productOrder(p), p }))).map(({ p }) => {
    const sizes: ManagerSize[] = p.has_variants
      ? [...(sizesByDish.get(p.id) ?? [])]
          .sort((a, b) => a.menu_sort - b.menu_sort || a.sale_price_paise - b.sale_price_paise)
          .map((s) => ({
            id: s.id,
            label: s.variant_label ?? s.name,
            price_paise: s.sale_price_paise,
            is_active: s.is_active,
            sold_out: s.sold_out_on === today || p.sold_out_on === today,
          }))
      : [];
    const live = sizes.filter((s) => s.is_active);
    const soldOutSizes = live.filter((s) => s.sold_out).length;
    const ownSoldOut = p.sold_out_on === today;
    return {
      id: p.id,
      name: p.name,
      description: p.description,
      category_id: p.category_id,
      food_type: p.food_type,
      image_path: p.image_path,
      station_id: p.station_id,
      is_active: p.is_active,
      has_sizes: p.has_variants,
      price_paise: p.has_variants && live.length > 0 ? Math.min(...live.map((s) => s.price_paise)) : p.sale_price_paise,
      sizes,
      sold_out: ownSoldOut || (live.length > 0 && soldOutSizes === live.length),
      sold_out_partly: !ownSoldOut && soldOutSizes > 0 && soldOutSizes < live.length,
      menu_sort: p.menu_sort,
      group_names: (groupsByDish.get(p.id) ?? [])
        .sort((a, b) => a.sort - b.sort || (groupRank.get(a.id) ?? 0) - (groupRank.get(b.id) ?? 0))
        .map((g) => groupName.get(g.id))
        .filter((n): n is string => !!n),
    };
  });

  const categories: MenuCategoryRow[] = ((categoriesRes.data ?? []) as Array<{ id: string; name: string; parent_id: string | null; sort_order: number }>).map(
    (c) => ({ id: c.id, name: c.name, parent_id: c.parent_id, sort: Number(c.sort_order ?? 0) }),
  );

  return { categories, dishes, stations, today };
}

// ── The dish editor ──────────────────────────────────────────────────────────

export interface DishForEdit {
  dish: MenuProduct;
  /** Sizes on the menu, in menu order. */
  sizes: Array<{ id: string; label: string; price_paise: number; track_inventory: boolean }>;
  /** Attached add-on groups, in display order. */
  group_ids: string[];
}

/** A dish with its sizes and add-on groups. Null when it does not exist in this business. */
export async function loadDish(ctx: Ctx, id: string): Promise<DishForEdit | null> {
  const biz = ctx.business.id;
  const [dishRes, sizesRes, linksRes] = await Promise.all([
    ctx.supabase.from("products").select(PRODUCT_COLUMNS).eq("business_id", biz).eq("id", id).maybeSingle(),
    ctx.supabase
      .from("products")
      .select(PRODUCT_COLUMNS)
      .eq("business_id", biz)
      .eq("variant_of", id)
      .eq("is_menu_item", true)
      .limit(100),
    ctx.supabase.from("product_modifier_groups").select("group_id, sort_order").eq("business_id", biz).eq("product_id", id).limit(200),
  ]);
  if (dishRes.error || sizesRes.error || linksRes.error) throw new Error("Could not load the dish. Please try again.");
  if (!dishRes.data) return null;
  const dish = normalise(dishRes.data as unknown as MenuProduct);
  const sizes = ((sizesRes.data ?? []) as unknown as MenuProduct[])
    .map(normalise)
    .sort((a, b) => a.menu_sort - b.menu_sort || a.sale_price_paise - b.sale_price_paise)
    .map((s) => ({ id: s.id, label: s.variant_label ?? s.name, price_paise: s.sale_price_paise, track_inventory: s.track_inventory }));
  const group_ids = ((linksRes.data ?? []) as Array<{ group_id: string; sort_order: number }>)
    .sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0))
    .map((l) => l.group_id);
  return { dish, sizes: dish.has_variants ? sizes : [], group_ids };
}

export interface DishFormGroup {
  id: string;
  name: string;
  min_select: number;
  max_select: number | null;
  is_active: boolean;
  /** Names of its switched-on add-ons with prices, for the picker. */
  modifiers: Array<{ name: string; price_paise: number }>;
}

export interface DishFormOptions {
  categories: CategoryOption[];
  /** Active GST rates (the editor offers only these). */
  gstRates: Array<{ rate: number; label: string }>;
  /** Every GST rate, to name a retired one a dish still carries. */
  allRates: Array<{ rate: number; label: string; is_active: boolean }>;
  stations: Array<{ id: string; name: string; is_active: boolean }>;
  groups: DishFormGroup[];
}

/** Choices for the dish editor: categories, GST rates, stations and add-on groups. */
export async function loadDishFormOptions(ctx: Ctx): Promise<DishFormOptions> {
  const biz = ctx.business.id;
  const [categoriesRes, rates, stations, groupsRes, modifiersRes] = await Promise.all([
    ctx.supabase.from("product_categories").select("id, business_id, name, parent_id, sort_order").eq("business_id", biz).limit(2000),
    loadGstRates(ctx),
    loadStations(ctx, { includeInactive: true }),
    ctx.supabase.from("modifier_groups").select("id, name, min_select, max_select, sort_order, is_active").eq("business_id", biz).limit(1000),
    ctx.supabase.from("modifiers").select("id, group_id, name, price_paise, sort_order, is_active").eq("business_id", biz).limit(5000),
  ]);
  if (categoriesRes.error || groupsRes.error || modifiersRes.error) throw new Error("Could not load the menu settings. Please try again.");

  const modifiersByGroup = new Map<string, Array<{ id: string; name: string; sort: number; price_paise: number }>>();
  for (const m of (modifiersRes.data ?? []) as Array<{
    id: string;
    group_id: string;
    name: string;
    price_paise: number;
    sort_order: number;
    is_active: boolean;
  }>) {
    if (!m.is_active) continue;
    const list = modifiersByGroup.get(m.group_id) ?? [];
    list.push({ id: m.id, name: m.name, sort: Number(m.sort_order ?? 0), price_paise: Number(m.price_paise ?? 0) });
    modifiersByGroup.set(m.group_id, list);
  }
  const groupRows = (groupsRes.data ?? []) as Array<{
    id: string;
    name: string;
    min_select: number;
    max_select: number | null;
    sort_order: number;
    is_active: boolean;
  }>;
  const groups = inMenuOrder(groupRows.map((g) => ({ ...g, sort: Number(g.sort_order ?? 0) }))).map((g) => ({
    id: g.id,
    name: g.name,
    min_select: Number(g.min_select ?? 0),
    max_select: g.max_select === null || g.max_select === undefined ? null : Number(g.max_select),
    is_active: g.is_active,
    modifiers: inMenuOrder(modifiersByGroup.get(g.id) ?? []).map(({ name, price_paise }) => ({ name, price_paise })),
  }));

  // Same ordering as the menu: categories in menu order, each followed by its sub-categories.
  const categories = (categoriesRes.data ?? []) as ProductCategory[];
  const sorted = inMenuOrder(categories.map((c) => ({ ...c, sort: Number(c.sort_order ?? 0) })));
  return {
    categories: categoryOptions(sorted),
    gstRates: rates.filter((r) => r.is_active).map((r) => ({ rate: r.rate, label: r.label })),
    allRates: rates.map((r) => ({ rate: r.rate, label: r.label, is_active: r.is_active })),
    stations: stations.map((s) => ({ id: s.id, name: s.name, is_active: s.is_active })),
    groups,
  };
}

// ── Add-on groups ────────────────────────────────────────────────────────────

export interface ManagerModifier {
  id: string;
  name: string;
  price_paise: number;
  sort_order: number;
  is_active: boolean;
}

export interface ManagerModifierGroup {
  id: string;
  name: string;
  min_select: number;
  max_select: number | null;
  sort_order: number;
  is_active: boolean;
  modifiers: ManagerModifier[];
  /** Menu dishes the group is attached to (empty when the user may not see products). */
  dishes: Array<{ id: string; name: string; food_type: FoodType | null; is_active: boolean }>;
  /** How many dishes it is attached to (counted even when names are not visible). */
  dish_count: number;
}

/** Add-on groups with their add-ons and the dishes that use them, in display order. */
export async function loadModifierGroups(ctx: Ctx): Promise<ManagerModifierGroup[]> {
  const biz = ctx.business.id;
  const [groupsRes, modifiersRes, links] = await Promise.all([
    ctx.supabase.from("modifier_groups").select("id, name, min_select, max_select, sort_order, is_active").eq("business_id", biz).limit(1000),
    ctx.supabase.from("modifiers").select("id, group_id, name, price_paise, sort_order, is_active").eq("business_id", biz).limit(5000),
    fetchAll<{ product_id: string; group_id: string }>((from, to) =>
      ctx.supabase
        .from("product_modifier_groups")
        .select("product_id, group_id")
        .eq("business_id", biz)
        .order("product_id", { ascending: true })
        .order("group_id", { ascending: true })
        .range(from, to),
    ),
  ]);
  if (groupsRes.error || modifiersRes.error) throw new Error("Could not load the add-ons. Please try again.");

  const productIds = [...new Set(links.map((l) => l.product_id))];
  const products = new Map<string, { id: string; name: string; food_type: FoodType | null; is_active: boolean; menu_sort: number }>();
  if (productIds.length > 0 && ctx.can("products.view")) {
    for (let i = 0; i < productIds.length; i += 200) {
      const { data } = await ctx.supabase
        .from("products")
        .select("id, name, food_type, is_active, menu_sort")
        .eq("business_id", biz)
        .in("id", productIds.slice(i, i + 200));
      for (const p of (data ?? []) as Array<{ id: string; name: string; food_type: FoodType | null; is_active: boolean; menu_sort: number }>) {
        products.set(p.id, p);
      }
    }
  }

  const modifiersByGroup = new Map<string, ManagerModifier[]>();
  for (const m of (modifiersRes.data ?? []) as Array<ManagerModifier & { group_id: string }>) {
    const list = modifiersByGroup.get(m.group_id) ?? [];
    list.push({
      id: m.id,
      name: m.name,
      price_paise: Number(m.price_paise ?? 0),
      sort_order: Number(m.sort_order ?? 0),
      is_active: m.is_active,
    });
    modifiersByGroup.set(m.group_id, list);
  }
  const linksByGroup = new Map<string, string[]>();
  for (const l of links) {
    const list = linksByGroup.get(l.group_id) ?? [];
    list.push(l.product_id);
    linksByGroup.set(l.group_id, list);
  }

  const groups = (groupsRes.data ?? []) as Array<Omit<ManagerModifierGroup, "modifiers" | "dishes" | "dish_count">>;
  return inMenuOrder(groups.map((g) => ({ ...g, sort: Number(g.sort_order ?? 0) }))).map((g) => {
    const ids = linksByGroup.get(g.id) ?? [];
    const dishes = ids
      .map((id) => products.get(id))
      .filter((p): p is NonNullable<typeof p> => !!p)
      .sort((a, b) => a.name.localeCompare(b.name, "en-IN", { sensitivity: "base" }))
      .map(({ id, name, food_type, is_active }) => ({ id, name, food_type, is_active }));
    return {
      id: g.id,
      name: g.name,
      min_select: Number(g.min_select ?? 0),
      max_select: g.max_select === null || g.max_select === undefined ? null : Number(g.max_select),
      sort_order: Number(g.sort_order ?? 0),
      is_active: g.is_active,
      modifiers: inMenuOrder((modifiersByGroup.get(g.id) ?? []).map((m) => ({ ...m, sort: m.sort_order }))).map((m) => ({
        id: m.id,
        name: m.name,
        price_paise: m.price_paise,
        sort_order: m.sort_order,
        is_active: m.is_active,
      })),
      dishes,
      dish_count: ids.length,
    };
  });
}

// ── Kitchen stations ─────────────────────────────────────────────────────────

export interface ManagerStation extends KitchenStationRow {
  /** Menu dishes sent to this station (main dishes; sizes follow their dish). */
  dish_count: number;
  dish_names: string[];
}

/** Every station (switched-off ones too) with the menu dishes that go to it. */
export async function loadStationsWithDishes(ctx: Ctx): Promise<ManagerStation[]> {
  const stations = await loadStations(ctx, { includeInactive: true });
  const dishes = ctx.can("products.view")
    ? await fetchAll<{ id: string; name: string; station_id: string; menu_sort: number }>((from, to) =>
        ctx.supabase
          .from("products")
          .select("id, name, station_id, menu_sort")
          .eq("business_id", ctx.business.id)
          .eq("is_menu_item", true)
          .is("variant_of", null)
          .not("station_id", "is", null)
          .order("id", { ascending: true })
          .range(from, to),
      )
    : [];
  const byStation = new Map<string, string[]>();
  for (const d of inMenuOrder(dishes.map((d) => ({ ...d, sort: Number(d.menu_sort ?? 0) })))) {
    const list = byStation.get(d.station_id) ?? [];
    list.push(d.name);
    byStation.set(d.station_id, list);
  }
  return stations.map((s) => {
    const names = byStation.get(s.id) ?? [];
    return { ...s, dish_count: names.length, dish_names: names };
  });
}
