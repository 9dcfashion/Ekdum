/**
 * Display order of menu things (categories, dishes, add-on groups, stations).
 * Rows carry a sort number; ties fall back to the name, then the id, so the
 * order is stable even when several rows share a number (new rows default to 0).
 * Moving a row renumbers its whole list as 10, 20, 30 … so equal numbers can
 * never leave a row stuck.
 */

export interface SortableRow {
  id: string;
  name: string;
  sort: number;
}

export type MoveDirection = "up" | "down";

/** Gap between neighbours after a renumber, leaving room to insert later. */
export const SORT_STEP = 10;

const collator = new Intl.Collator("en-IN", { numeric: true, sensitivity: "base" });

/** Compare two rows the way every menu list is shown: sort number, then name, then id. */
export function compareMenuOrder(a: SortableRow, b: SortableRow): number {
  return a.sort - b.sort || collator.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** A sorted copy of the rows. */
export function inMenuOrder<T extends SortableRow>(rows: readonly T[]): T[] {
  return [...rows].sort(compareMenuOrder);
}

/**
 * Move one row a place up or down. Returns the new sort numbers of the rows whose
 * number changes (the list renumbered 10, 20, 30 … in its new order); empty when
 * the row is unknown or already at that end.
 */
export function planMove(rows: readonly SortableRow[], id: string, direction: MoveDirection): Array<{ id: string; sort: number }> {
  const ordered = inMenuOrder(rows);
  const index = ordered.findIndex((r) => r.id === id);
  const target = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || target < 0 || target >= ordered.length) return [];
  [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
  return ordered.flatMap((r, i) => (r.sort === (i + 1) * SORT_STEP ? [] : [{ id: r.id, sort: (i + 1) * SORT_STEP }]));
}

/** The sort number that puts a new row at the end of the list. */
export function nextSort(rows: ReadonlyArray<{ sort: number }>): number {
  let max = 0;
  for (const r of rows) if (Number.isFinite(r.sort) && r.sort > max) max = r.sort;
  return max + SORT_STEP;
}

/** Whether a row can move up / down within its list (for disabling the arrows). */
export function moveLimits(rows: readonly SortableRow[], id: string): { up: boolean; down: boolean } {
  const ordered = inMenuOrder(rows);
  const index = ordered.findIndex((r) => r.id === id);
  return { up: index > 0, down: index >= 0 && index < ordered.length - 1 };
}
