import type { PublicDish, PublicMenuCategory } from "./types";

/**
 * Search and the veg-only switch of the public menu. Pure, so the client component
 * and the tests share it.
 */

export interface PublicMenuFilter {
  query: string;
  vegOnly: boolean;
}

/** Lower case, accents and punctuation removed, spaces collapsed (Latin letters, digits and Devanagari kept). */
export function normalizeSearch(text: string | null | undefined): string {
  return (text ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9ऀ-ॿ]+/g, " ")
    .trim();
}

/**
 * Every word of the search starts a word of the dish's name, description or sizes
 * ("pan" finds "Paneer wrap", not "Japanese"; "cold cof" finds "Cold coffee").
 */
export function dishMatches(dish: Pick<PublicDish, "name" | "description" | "sizes">, query: string): boolean {
  const words = normalizeSearch(query).split(" ").filter(Boolean);
  if (words.length === 0) return true;
  const tokens = normalizeSearch([dish.name, dish.description ?? "", ...dish.sizes.map((s) => s.label)].join(" ")).split(" ");
  return words.every((w) => tokens.some((t) => t.startsWith(w)));
}

/** Veg only keeps dishes marked veg: egg, non-veg and unmarked dishes are left out. */
export function passesVeg(dish: Pick<PublicDish, "food_type">, vegOnly: boolean): boolean {
  return !vegOnly || dish.food_type === "veg";
}

export function isFiltering(filter: PublicMenuFilter): boolean {
  return filter.vegOnly || normalizeSearch(filter.query).length > 0;
}

/** Sections with only the dishes that pass the search and veg-only; empty sections are dropped. */
export function filterMenu(categories: readonly PublicMenuCategory[], filter: PublicMenuFilter): PublicMenuCategory[] {
  if (!isFiltering(filter)) return [...categories];
  const result: PublicMenuCategory[] = [];
  for (const category of categories) {
    const dishes = category.dishes.filter((d) => passesVeg(d, filter.vegOnly) && dishMatches(d, filter.query));
    if (dishes.length > 0) result.push({ ...category, dishes });
  }
  return result;
}

export function countDishes(categories: readonly PublicMenuCategory[]): number {
  return categories.reduce((sum, c) => sum + c.dishes.length, 0);
}

/** True when the menu has at least one veg dish (otherwise the veg-only switch is pointless). */
export function hasVegDishes(categories: readonly PublicMenuCategory[]): boolean {
  return categories.some((c) => c.dishes.some((d) => d.food_type === "veg"));
}
