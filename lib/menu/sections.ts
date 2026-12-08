import { inMenuOrder, type SortableRow } from "./sort";

/**
 * Menu sections in the order the order screen and the QR menu show them
 * (lib/restaurant/queries.ts → loadOrderMenu): each top-level category in its
 * menu order followed by its sub-categories, then dishes without a category.
 * Only categories that hold menu dishes appear (product categories are shared
 * with shop products, so many are not on the menu at all).
 */

export interface MenuCategoryRow {
  id: string;
  name: string;
  parent_id: string | null;
  sort: number;
}

export interface MenuSection<T> {
  /** Null for the dishes without a category. */
  id: string | null;
  name: string;
  /** The parent category of a sub-category. */
  parent: { id: string; name: string } | null;
  /** The dishes of this category (not of its sub-categories), in the order given. */
  dishes: T[];
}

/** The section name for dishes without a category ("Menu" when nothing has a category). */
export function otherSectionName(hasCategories: boolean): string {
  return hasCategories ? "Other" : "Menu";
}

/** Categories that are on the menu: they hold menu dishes, or (top level) one of their sub-categories does. */
function visibleCategoryIds(categories: readonly MenuCategoryRow[], used: ReadonlySet<string>): Set<string> {
  const known = new Set(categories.map((c) => c.id));
  const visible = new Set<string>();
  for (const c of categories) {
    if (!used.has(c.id)) continue;
    visible.add(c.id);
    if (c.parent_id && known.has(c.parent_id)) visible.add(c.parent_id);
  }
  return visible;
}

function isTop(c: MenuCategoryRow, known: ReadonlySet<string>): boolean {
  return !c.parent_id || !known.has(c.parent_id);
}

/** Group dishes into menu sections. `dishes` should already be in menu order within a category. */
export function buildSections<T extends { category_id: string | null }>(
  categories: readonly MenuCategoryRow[],
  dishes: readonly T[],
): Array<MenuSection<T>> {
  const known = new Set(categories.map((c) => c.id));
  const byCategory = new Map<string | null, T[]>();
  for (const d of dishes) {
    const key = d.category_id && known.has(d.category_id) ? d.category_id : null;
    const list = byCategory.get(key) ?? [];
    list.push(d);
    byCategory.set(key, list);
  }
  const used = new Set([...byCategory.keys()].filter((k): k is string => k !== null));
  const visible = visibleCategoryIds(categories, used);

  const sections: Array<MenuSection<T>> = [];
  const shown = categories.filter((c) => visible.has(c.id));
  for (const top of inMenuOrder(shown.filter((c) => isTop(c, known)))) {
    sections.push({ id: top.id, name: top.name, parent: null, dishes: byCategory.get(top.id) ?? [] });
    for (const child of inMenuOrder(shown.filter((c) => c.parent_id === top.id))) {
      sections.push({ id: child.id, name: child.name, parent: { id: top.id, name: top.name }, dishes: byCategory.get(child.id) ?? [] });
    }
  }
  const other = byCategory.get(null);
  if (other) sections.push({ id: null, name: otherSectionName(sections.length > 0), parent: null, dishes: other });
  return sections;
}

/**
 * The categories a category moves among on the menu: those with the same parent
 * that are on the menu (hold menu dishes). Empty when the category is not on the menu.
 */
export function categorySiblings(
  categories: readonly MenuCategoryRow[],
  usedCategoryIds: ReadonlySet<string>,
  id: string,
): SortableRow[] {
  const known = new Set(categories.map((c) => c.id));
  const visible = visibleCategoryIds(categories, usedCategoryIds);
  const self = categories.find((c) => c.id === id);
  if (!self || !visible.has(id)) return [];
  const top = isTop(self, known);
  return categories
    .filter((c) => visible.has(c.id) && (top ? isTop(c, known) : c.parent_id === self.parent_id))
    .map((c) => ({ id: c.id, name: c.name, sort: c.sort }));
}
