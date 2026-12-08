import { SORT_STEP } from "./sort";

/**
 * Sizes of a dish ("Regular", "Large", "Half", "Full") are their own product rows
 * with `variant_of` = the main dish (docs/RESTAURANTS.md §1.8), so each size has
 * its own price, GST, stock and report line. Editing a dish keeps those rows in
 * step with the form: matching sizes are updated, new ones inserted, and sizes
 * taken off the menu are deleted, or switched off when old orders or bills use them.
 *
 * A size that was taken off the menu but could not be deleted keeps
 * `is_menu_item = false` (and `is_active = false`), which is how it is told apart
 * from a size that is only off because the whole dish is switched off. Typing the
 * same size name again brings that row back instead of adding a duplicate.
 */

/** A size row as stored. */
export interface ExistingSize {
  id: string;
  label: string;
  /** False once the size was taken off the menu (kept only because of its history). */
  on_menu: boolean;
}

/** A size row the form wants. `id` is set for sizes loaded into the form. */
export interface WantedSize {
  id?: string | null;
  label: string;
  price_paise: number;
}

export interface SizePlan {
  /** Existing rows to update (and to put back on the menu when `restore`). */
  update: Array<{ id: string; label: string; price_paise: number; sort: number; restore: boolean }>;
  /** New size rows to insert. */
  insert: Array<{ label: string; price_paise: number; sort: number }>;
  /** Rows to take off the menu: delete when unused, otherwise switch off. */
  remove: string[];
}

/** Most sizes a dish may have. */
export const MAX_SIZES = 10;
/** A dish that "comes in sizes" needs at least this many. */
export const MIN_SIZES = 2;

/** The size name normalised for matching: trimmed, single spaces, case-insensitive. */
export function sizeKey(label: string): string {
  return label.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Clean spacing of a size name as typed ("  large " → "large", "Extra  large" → "Extra large"). */
export function cleanLabel(label: string): string {
  return label.trim().replace(/\s+/g, " ");
}

/**
 * Product name of a size row: "Cold coffee (Large)". The shop POS, bills and
 * reports read the product name, so it carries the size.
 */
export function sizeProductName(dishName: string, label: string): string {
  return `${cleanLabel(dishName)} (${cleanLabel(label)})`;
}

/**
 * Work out how to turn the stored size rows into the wanted list.
 * Matching, in order: the same id; else an unclaimed row with the same size name
 * (one still on the menu first, then one taken off earlier). Rows on the menu
 * that nothing claims are removed; rows already off the menu are left alone.
 * Sort numbers follow the wanted order: 10, 20, 30 …
 */
export function planSizeSync(existing: readonly ExistingSize[], wanted: readonly WantedSize[]): SizePlan {
  const byId = new Map(existing.map((s) => [s.id, s]));
  const claimed = new Set<string>();
  const plan: SizePlan = { update: [], insert: [], remove: [] };

  // Ids first, so a renamed size keeps its own row even when another row has its old name.
  const matches = wanted.map((w) => {
    const row = w.id ? byId.get(w.id) : undefined;
    if (row && !claimed.has(row.id)) {
      claimed.add(row.id);
      return row;
    }
    return undefined;
  });

  wanted.forEach((w, i) => {
    const label = cleanLabel(w.label);
    const sort = (i + 1) * SORT_STEP;
    let row = matches[i];
    if (!row) {
      const key = sizeKey(label);
      const free = existing.filter((s) => !claimed.has(s.id) && sizeKey(s.label) === key);
      row = free.find((s) => s.on_menu) ?? free[0];
      if (row) claimed.add(row.id);
    }
    if (row) plan.update.push({ id: row.id, label, price_paise: w.price_paise, sort, restore: !row.on_menu });
    else plan.insert.push({ label, price_paise: w.price_paise, sort });
  });

  for (const s of existing) if (s.on_menu && !claimed.has(s.id)) plan.remove.push(s.id);
  return plan;
}

/** Price shown for a dish with sizes, and saved on its main row: the cheapest size. */
export function fromPrice(sizes: ReadonlyArray<{ price_paise: number }>): number {
  return sizes.length === 0 ? 0 : Math.min(...sizes.map((s) => s.price_paise));
}

/** Ready-made size names offered in the editor. */
export const SIZE_PRESETS: ReadonlyArray<{ label: string; sizes: string[] }> = [
  { label: "Regular / Large", sizes: ["Regular", "Large"] },
  { label: "Half / Full", sizes: ["Half", "Full"] },
  { label: "Small / Medium / Large", sizes: ["Small", "Medium", "Large"] },
  { label: "250 ml / 500 ml", sizes: ["250 ml", "500 ml"] },
];
