import type { FoodType } from "@/lib/restaurant/types";
import { productImageUrl } from "@/lib/storage";
import type { PublicAddOnGroup, PublicDish, PublicDishSize, PublicMenuCategory } from "./types";

/**
 * Turns the rows the public menu loader reads into menu sections. Pure: the loader
 * (./load.ts) does the querying, this file decides what a guest sees and in which
 * order, mirroring the staff order screen (lib/restaurant/queries.ts loadOrderMenu)
 * so guests and captains always see the same menu.
 */

/** A `products` row as the loader selects it (dishes and their sizes alike). */
export interface RawMenuProduct {
  id: string;
  name: string;
  description: string | null;
  category_id: string | null;
  food_type: FoodType | null;
  image_path: string | null;
  variant_of: string | null;
  variant_label: string | null;
  has_variants: boolean;
  menu_sort: number | string | null;
  sold_out_on: string | null;
  sale_price_paise: number | string;
  price_includes_tax: boolean;
  gst_rate: number | string;
}

export interface RawCategory {
  id: string;
  name: string;
  parent_id: string | null;
  sort_order: number | string | null;
}

export interface RawGroupLink {
  product_id: string;
  group_id: string;
  sort_order: number | string | null;
}

export interface RawModifierGroup {
  id: string;
  name: string;
  min_select: number | string;
  max_select: number | string | null;
  sort_order: number | string | null;
}

export interface RawModifier {
  id: string;
  group_id: string;
  name: string;
  price_paise: number | string;
  sort_order: number | string | null;
}

export interface MenuRows {
  /** Active menu dishes (`is_menu_item`, not a size). */
  dishes: readonly RawMenuProduct[];
  /** Active size rows of the business (`variant_of` set); sizes of other dishes are ignored. */
  sizes: readonly RawMenuProduct[];
  categories: readonly RawCategory[];
  links: readonly RawGroupLink[];
  /** Active add-on groups. */
  groups: readonly RawModifierGroup[];
  /** Active add-ons. */
  modifiers: readonly RawModifier[];
  /** IST date (YYYY-MM-DD) to evaluate `sold_out_on` against. */
  today: string;
}

export interface MenuSections {
  categories: PublicMenuCategory[];
  add_on_groups: PublicAddOnGroup[];
}

const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : num(v));
const byName = (a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base" }) || (a < b ? -1 : a > b ? 1 : 0);
const bySortThenName = (a: { sort: number; name: string }, b: { sort: number; name: string }) => a.sort - b.sort || byName(a.name, b.name);

/** Key of a section for tabs and anchors. */
export function categoryKey(id: string | null): string {
  return id ?? "other";
}

export function buildMenuSections(rows: MenuRows, imageUrl: (path: string | null) => string | null = productImageUrl): MenuSections {
  // ── Add-on groups: only those with at least one active add-on ──
  const addOnsByGroup = new Map<string, Array<{ id: string; name: string; price_paise: number; sort: number }>>();
  for (const m of rows.modifiers) {
    const list = addOnsByGroup.get(m.group_id) ?? [];
    list.push({ id: m.id, name: m.name, price_paise: Math.max(Math.round(num(m.price_paise)), 0), sort: num(m.sort_order) });
    addOnsByGroup.set(m.group_id, list);
  }
  const groups = rows.groups
    .filter((g) => (addOnsByGroup.get(g.id) ?? []).length > 0)
    .map((g) => ({ ...g, sort: num(g.sort_order) }))
    .sort(bySortThenName);
  const groupRank = new Map(groups.map((g, i) => [g.id, i]));
  const groupById = new Map<string, PublicAddOnGroup>(
    groups.map((g) => [
      g.id,
      {
        id: g.id,
        name: g.name,
        min_select: num(g.min_select),
        max_select: numOrNull(g.max_select),
        add_ons: (addOnsByGroup.get(g.id) ?? []).sort(bySortThenName).map(({ id, name, price_paise }) => ({ id, name, price_paise })),
      },
    ]),
  );

  const linksByProduct = new Map<string, Array<{ group_id: string; sort: number }>>();
  for (const link of rows.links) {
    if (!groupById.has(link.group_id)) continue;
    const list = linksByProduct.get(link.product_id) ?? [];
    if (!list.some((l) => l.group_id === link.group_id)) list.push({ group_id: link.group_id, sort: num(link.sort_order) });
    linksByProduct.set(link.product_id, list);
  }
  const groupIdsFor = (productId: string) =>
    (linksByProduct.get(productId) ?? [])
      .sort((a, b) => a.sort - b.sort || (groupRank.get(a.group_id) ?? 0) - (groupRank.get(b.group_id) ?? 0))
      .map((l) => l.group_id);

  // ── Dishes and their sizes ──
  const soldOut = (p: RawMenuProduct) => p.sold_out_on === rows.today;
  const dishRows = rows.dishes.filter((d) => !d.variant_of);
  const dishById = new Map(dishRows.map((d) => [d.id, d]));
  const sizesByDish = new Map<string, PublicDishSize[]>();
  const sizeSort = new Map<string, number>();
  for (const s of rows.sizes) {
    const parent = s.variant_of ? dishById.get(s.variant_of) : undefined;
    if (!parent || !parent.has_variants) continue;
    const list = sizesByDish.get(parent.id) ?? [];
    list.push({
      id: s.id,
      label: (s.variant_label ?? s.name).trim(),
      price_paise: num(s.sale_price_paise),
      price_includes_tax: s.price_includes_tax !== false,
      gst_rate: num(s.gst_rate),
      // A size cannot be ordered when it or its main dish is sold out today.
      sold_out: soldOut(s) || soldOut(parent),
    });
    sizeSort.set(s.id, num(s.menu_sort));
    sizesByDish.set(parent.id, list);
  }

  const dishes: Array<PublicDish & { category_id: string | null }> = [];
  for (const d of [...dishRows].map((r) => ({ ...r, sort: num(r.menu_sort) })).sort(bySortThenName)) {
    const sizes = d.has_variants
      ? (sizesByDish.get(d.id) ?? []).sort(
          (a, b) => (sizeSort.get(a.id) ?? 0) - (sizeSort.get(b.id) ?? 0) || a.price_paise - b.price_paise,
        )
      : [];
    // A menu card whose sizes are all switched off cannot be ordered: leave it off the menu.
    if (d.has_variants && sizes.length === 0) continue;
    const price = num(d.sale_price_paise);
    const available = sizes.filter((s) => !s.sold_out);
    const priced = available.length > 0 ? available : sizes;
    dishes.push({
      id: d.id,
      category_id: d.category_id,
      name: d.name.trim(),
      description: d.description?.trim() || null,
      food_type: d.food_type,
      image_url: imageUrl(d.image_path),
      price_paise: price,
      from_price_paise: priced.length > 0 ? Math.min(...priced.map((s) => s.price_paise)) : price,
      price_includes_tax: d.price_includes_tax !== false,
      gst_rate: num(d.gst_rate),
      has_sizes: d.has_variants,
      sizes,
      add_on_group_ids: groupIdsFor(d.id),
      sold_out: soldOut(d) || (sizes.length > 0 && sizes.every((s) => s.sold_out)),
    });
  }

  // ── Sections: each top-level category followed by its sub-categories, then "Other" ──
  const categoryRows = rows.categories.map((c) => ({ ...c, sort: num(c.sort_order) }));
  const known = new Set(categoryRows.map((c) => c.id));
  const ordered: Array<{ id: string; name: string }> = [];
  for (const top of categoryRows.filter((c) => !c.parent_id || !known.has(c.parent_id)).sort(bySortThenName)) {
    ordered.push(top);
    for (const child of categoryRows.filter((c) => c.parent_id === top.id).sort(bySortThenName)) ordered.push(child);
  }

  const dishesByCategory = new Map<string | null, PublicDish[]>();
  for (const { category_id, ...dish } of dishes) {
    const key = category_id && known.has(category_id) ? category_id : null;
    const list = dishesByCategory.get(key) ?? [];
    list.push(dish);
    dishesByCategory.set(key, list);
  }
  const categories: PublicMenuCategory[] = ordered
    .filter((c) => dishesByCategory.has(c.id))
    .map((c) => ({ id: c.id, key: categoryKey(c.id), name: c.name.trim(), dishes: dishesByCategory.get(c.id)! }));
  const other = dishesByCategory.get(null);
  if (other) categories.push({ id: null, key: categoryKey(null), name: categories.length > 0 ? "Other" : "Menu", dishes: other });

  // Only the add-on groups some dish on the menu uses, in group order.
  const used = new Set(categories.flatMap((c) => c.dishes.flatMap((d) => d.add_on_group_ids)));
  const add_on_groups = groups.filter((g) => used.has(g.id)).map((g) => groupById.get(g.id)!);

  return { categories, add_on_groups };
}
