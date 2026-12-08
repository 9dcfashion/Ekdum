import { addsGst } from "@/lib/public-menu/format";
import type { PublicAddOnGroup, PublicDish, PublicDishSize, PublicMenuCategory } from "@/lib/public-menu/types";
import type { MenuModifierGroup } from "@/lib/restaurant/types";
import { orderedSelection, selectionPrice, validateSelection } from "@/lib/orders/modifiers";
import { DISH_NOTE_MAX, MAX_ADD_ONS_PER_DISH, MAX_DISH_QUANTITY, MAX_ORDER_LINES } from "./schema";
import type { PlaceOrderItem } from "./types";

/**
 * The guest's cart on the public menu. Pure functions only (no React, no storage),
 * so the maths is unit tested. The cart keeps ids and quantities only; names and
 * prices are always read from the menu on screen (and the database prices the
 * order again), so a cart saved on the phone can never carry a stale price.
 */

/** One cart line as stored on the phone. */
export interface CartLine {
  /** What is ordered: the size's product for a dish with sizes, else the dish. */
  product_id: string;
  /** The menu card the guest tapped (the main dish of a size). */
  dish_id: string;
  quantity: number;
  /** In menu order. */
  modifier_ids: string[];
  note: string | null;
}

/** A dish of the menu by the product id a guest can order. */
export interface MenuEntry {
  dish: PublicDish;
  /** Null for a dish without sizes. */
  size: PublicDishSize | null;
}

export interface MenuIndex {
  products: Map<string, MenuEntry>;
  groups: Map<string, PublicAddOnGroup>;
}

export type LineProblem = "sold_out" | "changed";

/** A cart line as the guest sees it, priced from the menu on screen. */
export interface ResolvedLine {
  key: string;
  line: CartLine;
  dish: PublicDish;
  size: PublicDishSize | null;
  /** "Latte (Large)". */
  label: string;
  /** Names of the chosen add-ons, in menu order. */
  addOns: string[];
  /** Dish (or size) plus add-ons, for one. */
  unitPricePaise: number;
  linePaise: number;
  /** The price shown is before GST. */
  addsGst: boolean;
  /** Why the line cannot be ordered as it is; null when it can. */
  problem: LineProblem | null;
}

export interface ResolvedCart {
  lines: ResolvedLine[];
  /** Number of dishes (sum of quantities) that can be ordered. */
  count: number;
  /** Menu prices of the lines that can be ordered (GST and service charge are worked out on the bill). */
  totalPaise: number;
  /** Lines to remove (sold out) or redo (add-ons changed) before ordering. */
  problems: number;
  /** Some price in the cart is before GST. */
  addsGst: boolean;
}

/** Add-on groups in the shape the order-screen helpers use. */
export function toModifierGroups(groups: readonly PublicAddOnGroup[]): MenuModifierGroup[] {
  return groups.map((g) => ({ id: g.id, name: g.name, min_select: g.min_select, max_select: g.max_select, modifiers: g.add_ons }));
}

/** The add-on groups of a dish, in its display order. */
export function groupsOfDish(dish: Pick<PublicDish, "add_on_group_ids">, index: Pick<MenuIndex, "groups">): MenuModifierGroup[] {
  return toModifierGroups(dish.add_on_group_ids.map((id) => index.groups.get(id)).filter((g): g is PublicAddOnGroup => !!g));
}

export function buildMenuIndex(categories: readonly PublicMenuCategory[], addOnGroups: readonly PublicAddOnGroup[]): MenuIndex {
  const products = new Map<string, MenuEntry>();
  for (const category of categories) {
    for (const dish of category.dishes) {
      if (dish.has_sizes) {
        for (const size of dish.sizes) products.set(size.id, { dish, size });
      } else {
        products.set(dish.id, { dish, size: null });
      }
    }
  }
  return { products, groups: new Map(addOnGroups.map((g) => [g.id, g])) };
}

/** Same dish, size, add-ons and note → the same line (quantities add up). */
export function lineKey(line: Pick<CartLine, "product_id" | "modifier_ids" | "note">): string {
  return [line.product_id, [...line.modifier_ids].sort().join(","), (line.note ?? "").trim().toLowerCase()].join("|");
}

function clampQuantity(n: number): number {
  return Math.min(Math.max(Math.trunc(n), 0), MAX_DISH_QUANTITY);
}

export type AddResult = { ok: true; lines: CartLine[] } | { ok: false; reason: "full" };

/** Add a dish to the cart. A line that matches adds up (up to 99); a new line needs room (30 lines). */
export function addLine(lines: readonly CartLine[], entry: CartLine): AddResult {
  const quantity = clampQuantity(entry.quantity);
  if (quantity < 1) return { ok: true, lines: [...lines] };
  const note = entry.note?.trim().slice(0, DISH_NOTE_MAX) || null;
  const fresh: CartLine = { ...entry, quantity, note, modifier_ids: [...entry.modifier_ids] };
  const key = lineKey(fresh);
  const at = lines.findIndex((l) => lineKey(l) === key);
  if (at >= 0) {
    return { ok: true, lines: lines.map((l, i) => (i === at ? { ...l, quantity: clampQuantity(l.quantity + quantity) } : l)) };
  }
  if (lines.length >= MAX_ORDER_LINES) return { ok: false, reason: "full" };
  return { ok: true, lines: [...lines, fresh] };
}

/** Change a line's quantity; 0 or less removes it. */
export function setLineQuantity(lines: readonly CartLine[], key: string, quantity: number): CartLine[] {
  const q = clampQuantity(quantity);
  if (q < 1) return removeLine(lines, key);
  return lines.map((l) => (lineKey(l) === key ? { ...l, quantity: q } : l));
}

export function removeLine(lines: readonly CartLine[], key: string): CartLine[] {
  return lines.filter((l) => lineKey(l) !== key);
}

/** How many of each menu card the guest has picked (for the badge on the card). */
export function quantitiesByDish(lines: readonly CartLine[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const l of lines) map.set(l.dish_id, (map.get(l.dish_id) ?? 0) + l.quantity);
  return map;
}

/** Find a line's dish on today's menu and price it. Lines whose dish left the menu are dropped. */
export function resolveCart(lines: readonly CartLine[], index: MenuIndex, chargesGst: boolean): ResolvedCart {
  const resolved: ResolvedLine[] = [];
  let count = 0;
  let totalPaise = 0;
  let problems = 0;
  let anyGst = false;

  for (const line of lines) {
    const entry = index.products.get(line.product_id);
    if (!entry || entry.dish.id !== line.dish_id) continue;
    const { dish, size } = entry;
    const groups = groupsOfDish(dish, index);
    const check = validateSelection(groups, line.modifier_ids);
    const soldOut = size ? size.sold_out || dish.sold_out : dish.sold_out;
    const problem: LineProblem | null = soldOut ? "sold_out" : check.valid ? null : "changed";
    const known = new Map(groups.flatMap((g) => g.modifiers.map((m) => [m.id, m.name] as const)));
    const unitPricePaise = (size ? size.price_paise : dish.price_paise) + selectionPrice(groups, line.modifier_ids);
    const linePaise = unitPricePaise * line.quantity;
    const gst = addsGst(size ?? dish, chargesGst);

    resolved.push({
      key: lineKey(line),
      line,
      dish,
      size,
      label: size ? `${dish.name} (${size.label})` : dish.name,
      addOns: orderedSelection(groups, line.modifier_ids).map((id) => known.get(id) ?? ""),
      unitPricePaise,
      linePaise,
      addsGst: gst,
      problem,
    });
    if (problem) {
      problems += 1;
    } else {
      count += line.quantity;
      totalPaise += linePaise;
      anyGst ||= gst;
    }
  }
  return { lines: resolved, count, totalPaise, problems, addsGst: anyGst };
}

/** The order request's dishes: only lines that can be ordered. */
export function toOrderItems(cart: ResolvedCart): PlaceOrderItem[] {
  return cart.lines
    .filter((l) => l.problem === null)
    .map((l) => ({
      product_id: l.line.product_id,
      quantity: l.line.quantity,
      modifier_ids: l.line.modifier_ids,
      note: l.line.note,
    }));
}

// ── Saved on the phone ──────────────────────────────────────────────────────

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One cart per menu and table (or the web menu), so two tables on one phone never mix. */
export function cartStorageKey(slug: string, tableToken: string | null): string {
  return `sethly.cart.v1.${slug}.${tableToken ? tableToken.slice(0, 16) : "web"}`;
}

/** The guest's last order from this menu and table, for the "See your order" link. */
export function lastOrderStorageKey(slug: string, tableToken: string | null): string {
  return `sethly.order.v1.${slug}.${tableToken ? tableToken.slice(0, 16) : "web"}`;
}

/** Name and mobile number, so a regular does not type them every time. */
export const GUEST_STORAGE_KEY = "sethly.guest.v1";

export function serializeCart(lines: readonly CartLine[]): string {
  return JSON.stringify({ v: 1, lines });
}

function parseLine(value: unknown): CartLine | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.product_id !== "string" || !UUID.test(v.product_id)) return null;
  if (typeof v.dish_id !== "string" || !UUID.test(v.dish_id)) return null;
  if (typeof v.quantity !== "number" || !Number.isInteger(v.quantity) || v.quantity < 1 || v.quantity > MAX_DISH_QUANTITY) return null;
  const mods = Array.isArray(v.modifier_ids) ? v.modifier_ids : [];
  if (mods.length > MAX_ADD_ONS_PER_DISH || !mods.every((m) => typeof m === "string" && UUID.test(m))) return null;
  const note = typeof v.note === "string" && v.note.trim() ? v.note.trim().slice(0, DISH_NOTE_MAX) : null;
  return { product_id: v.product_id, dish_id: v.dish_id, quantity: v.quantity, modifier_ids: mods as string[], note };
}

/** The saved cart, or an empty one when it is missing or not what we wrote. */
export function parseStoredCart(raw: string | null | undefined): CartLine[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    const list = value && typeof value === "object" ? (value as { lines?: unknown }).lines : null;
    if (!Array.isArray(list)) return [];
    let lines: CartLine[] = [];
    for (const item of list) {
      const line = parseLine(item);
      if (!line) continue;
      const added = addLine(lines, line);
      if (added.ok) lines = added.lines;
    }
    return lines;
  } catch {
    return [];
  }
}

export interface StoredGuest {
  name: string;
  phone: string;
}

export function parseStoredGuest(raw: string | null | undefined): StoredGuest {
  const empty = { name: "", phone: "" };
  if (!raw) return empty;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    return {
      name: typeof v.name === "string" ? v.name.slice(0, 100) : "",
      phone: typeof v.phone === "string" ? v.phone.slice(0, 20) : "",
    };
  } catch {
    return empty;
  }
}

export interface StoredOrder {
  token: string;
  orderNo: number;
  /** Epoch ms. */
  at: number;
}

/** A remembered order is shown for this long after it was placed. */
export const LAST_ORDER_TTL_MS = 12 * 60 * 60 * 1000;

/** The remembered order; with `now`, only while it is fresh (see LAST_ORDER_TTL_MS). */
export function parseStoredOrder(raw: string | null | undefined, now?: number): StoredOrder | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    if (typeof v.token !== "string" || !/^[0-9a-f]{64}$/.test(v.token)) return null;
    if (typeof v.orderNo !== "number" || !Number.isInteger(v.orderNo) || v.orderNo < 1) return null;
    if (typeof v.at !== "number" || !Number.isFinite(v.at)) return null;
    if (now !== undefined && (now - v.at > LAST_ORDER_TTL_MS || v.at - now > 60_000)) return null;
    return { token: v.token, orderNo: v.orderNo, at: v.at };
  } catch {
    return null;
  }
}
