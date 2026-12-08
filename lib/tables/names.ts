/**
 * Table names, bulk "T1–T10" creation and display helpers. Pure (no server or
 * browser APIs), shared by the tables screen, its actions and the QR sheet.
 */

/** `dining_tables.name` is 1..20 characters. */
export const TABLE_NAME_MAX = 20;
/** `dining_areas.name` is 1..40 characters. */
export const AREA_NAME_MAX = 40;
/** Seats at one table (`dining_tables.seats` is 1..50). */
export const MAX_SEATS = 50;
/** Tables one "add tables" call may create. */
export const MAX_BULK_TABLES = 100;
/** A sane ceiling per outlet; the floor plan loads at most 2,000 rows. */
export const MAX_TABLES_PER_OUTLET = 500;
export const MAX_AREAS_PER_OUTLET = 50;

/** Collapse runs of spaces and trim, as names are stored. */
export function cleanName(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/**
 * The prefix of a bulk add as typed ("T", "Table ", "G-"): runs of spaces collapse
 * and leading space is dropped, but one trailing space stays so "Table " gives "Table 1".
 */
export function cleanPrefix(value: string): string {
  return value.replace(/\s+/g, " ").replace(/^ /, "");
}

/** ["T1", "T2", …] for a bulk add. */
export function bulkTableNames(prefix: string, start: number, count: number): string[] {
  const p = cleanPrefix(prefix);
  return Array.from({ length: Math.max(0, count) }, (_, i) => cleanName(`${p}${start + i}`));
}

/** "T1, T2, T3 … T10": a short preview of a bulk add. */
export function bulkPreview(names: string[]): string {
  if (names.length <= 4) return names.join(", ");
  return `${names.slice(0, 3).join(", ")} … ${names[names.length - 1]}`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The number after the highest existing "{prefix}{n}" (case-insensitive), so a second bulk add carries on. */
export function nextTableNumber(existingNames: readonly string[], prefix: string): number {
  const pattern = new RegExp(`^${escapeRegExp(cleanPrefix(prefix).trim())}\\s*(\\d+)$`, "i");
  let max = 0;
  for (const name of existingNames) {
    const match = pattern.exec(cleanName(name));
    if (match) max = Math.max(max, Number(match[1]));
  }
  return max + 1;
}

/** Names compared the way the database's unique index does (case-insensitive). */
export function nameKey(name: string): string {
  return cleanName(name).toLowerCase();
}

/** "T4" → "Table T4"; "Table 4", "Patio 2" or "Booth A" stay as they are. */
export function tableLabel(name: string): string {
  return /^(t|tbl)?[\s-]?\d+[a-z]?$/i.test(name) ? `Table ${name}` : name;
}

/** Sort key for tables inside an area: their own order, then natural name order (T2 before T10). */
export function compareTables(a: { sort_order: number; name: string }, b: { sort_order: number; name: string }): number {
  return a.sort_order - b.sort_order || a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" });
}

/**
 * New order of a list after moving one id up or down, renumbered 10, 20, 30…
 * Returns only the rows whose sort order changes, or null when the move is not possible.
 */
export function reorder(
  rows: ReadonlyArray<{ id: string; sort_order: number }>,
  id: string,
  direction: "up" | "down",
): Array<{ id: string; sort_order: number }> | null {
  const index = rows.findIndex((r) => r.id === id);
  const swapWith = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || swapWith < 0 || swapWith >= rows.length) return null;
  const ordered = [...rows];
  [ordered[index], ordered[swapWith]] = [ordered[swapWith], ordered[index]];
  return ordered
    .map((r, i) => ({ id: r.id, sort_order: (i + 1) * 10, changed: r.sort_order !== (i + 1) * 10 }))
    .filter((r) => r.changed)
    .map(({ id: rowId, sort_order }) => ({ id: rowId, sort_order }));
}
