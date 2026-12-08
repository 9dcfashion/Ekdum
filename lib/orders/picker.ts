import { formatINR, type Paise } from "@/lib/money";
import type { FoodType, MenuCategory, MenuDish, OrderItemRow } from "@/lib/restaurant/types";

/**
 * Pure helpers for the menu picker on the order screen: filtering by category,
 * search and veg-only, price labels, and how many of each dish the order holds.
 */

/** Chip key of a category ("other" for dishes without one). */
export function categoryKey(category: Pick<MenuCategory, "id">): string {
  return category.id ?? "other";
}

export const ALL_CATEGORIES = "all";

/** Lower case, accents and punctuation removed, spaces collapsed (Latin letters, digits and Devanagari kept). */
export function normalizeSearch(text: string | null | undefined): string {
  return (text ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9ऀ-ॿ]+/g, " ")
    .trim();
}

/** Every word of the search appears in the dish name, its sizes or its description. */
export function dishMatches(dish: MenuDish, query: string): boolean {
  const words = normalizeSearch(query).split(" ").filter(Boolean);
  if (words.length === 0) return true;
  const haystack = normalizeSearch(
    [dish.name, dish.description ?? "", ...dish.variants.map((v) => v.variant_label)].join(" "),
  );
  // Each word must start a word of the dish ("pan" finds "Paneer tikka", not "Japanese").
  const tokens = haystack.split(" ");
  return words.every((w) => tokens.some((t) => t.startsWith(w)));
}

export interface MenuFilter {
  /** A `categoryKey` or ALL_CATEGORIES. Ignored while searching (search looks everywhere). */
  category: string;
  query: string;
  vegOnly: boolean;
}

/** Veg-only keeps dishes marked veg (eggs and unmarked dishes are left out). */
function passesVeg(dish: MenuDish, vegOnly: boolean): boolean {
  return !vegOnly || dish.food_type === "veg";
}

/** Categories with only the dishes that pass the filter; empty categories are dropped. */
export function filterMenu(categories: readonly MenuCategory[], filter: MenuFilter): MenuCategory[] {
  const searching = normalizeSearch(filter.query).length > 0;
  const result: MenuCategory[] = [];
  for (const category of categories) {
    if (!searching && filter.category !== ALL_CATEGORIES && categoryKey(category) !== filter.category) continue;
    const dishes = category.dishes.filter((d) => passesVeg(d, filter.vegOnly) && (!searching || dishMatches(d, filter.query)));
    if (dishes.length > 0) result.push({ ...category, dishes });
  }
  return result;
}

/** Chips: every category that still has dishes under the veg filter, with a count. */
export function categoryChips(categories: readonly MenuCategory[], vegOnly: boolean): Array<{ key: string; name: string; count: number }> {
  return categories
    .map((c) => ({ key: categoryKey(c), name: c.name, count: c.dishes.filter((d) => passesVeg(d, vegOnly)).length }))
    .filter((c) => c.count > 0);
}

/** A dish that opens the choice dialog (sizes or add-ons) instead of being added with one tap. */
export function needsChoice(dish: Pick<MenuDish, "has_variants" | "modifier_group_ids">): boolean {
  return dish.has_variants || dish.modifier_group_ids.length > 0;
}

/** "₹120" for whole rupees, "₹120.50" otherwise. */
export function formatPrice(paise: Paise): string {
  const text = formatINR(paise);
  return text.endsWith(".00") ? text.slice(0, -3) : text;
}

/** "₹120", or "from ₹90" when the sizes cost different amounts. */
export function dishPriceLabel(dish: Pick<MenuDish, "has_variants" | "variants" | "sale_price_paise" | "from_price_paise">): string {
  if (dish.has_variants && dish.variants.length > 0) {
    const prices = new Set(dish.variants.map((v) => v.sale_price_paise));
    return prices.size > 1 ? `from ${formatPrice(dish.from_price_paise)}` : formatPrice(dish.variants[0].sale_price_paise);
  }
  return formatPrice(dish.sale_price_paise);
}

/** Every sellable product id (dishes and their sizes) → the dish it belongs to. */
export function dishIndex(categories: readonly MenuCategory[]): Map<string, MenuDish> {
  const index = new Map<string, MenuDish>();
  for (const category of categories) {
    for (const dish of category.dishes) {
      index.set(dish.id, dish);
      for (const v of dish.variants) index.set(v.id, dish);
    }
  }
  return index;
}

/** Product id (dish or size) → veg / non-veg / egg, from the dish it belongs to. */
export function foodTypeIndex(categories: readonly MenuCategory[]): Map<string, FoodType | null> {
  const result = new Map<string, FoodType | null>();
  for (const [id, dish] of dishIndex(categories)) result.set(id, dish.food_type);
  return result;
}

/**
 * How many of each dish (sizes counted under their dish) the order holds,
 * cancelled items left out, plus taps still on their way to the server.
 */
export function dishQuantities(
  items: readonly Pick<OrderItemRow, "product_id" | "quantity" | "status">[],
  index: ReadonlyMap<string, Pick<MenuDish, "id">>,
  pendingTaps: Readonly<Record<string, number>> = {},
): Map<string, number> {
  const result = new Map<string, number>();
  for (const item of items) {
    if (item.status === "void" || !item.product_id) continue;
    const dishId = index.get(item.product_id)?.id ?? item.product_id;
    result.set(dishId, (result.get(dishId) ?? 0) + Number(item.quantity));
  }
  for (const [dishId, n] of Object.entries(pendingTaps)) {
    if (n > 0) result.set(dishId, (result.get(dishId) ?? 0) + n);
  }
  return result;
}

/** Number of dishes on the menu (for the empty state). */
export function menuDishCount(categories: readonly MenuCategory[]): number {
  return categories.reduce((sum, c) => sum + c.dishes.length, 0);
}
