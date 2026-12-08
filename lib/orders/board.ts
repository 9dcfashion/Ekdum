import type { Tone } from "@/components/shared/status-badge";
import type { ActiveOrder, FloorPlan, FloorTable, ServiceMode } from "@/lib/restaurant/types";

/**
 * Pure helpers for the orders board (/app/orders): which section each order
 * sits in, what the kitchen is doing with it, and the floor plan by area.
 */

export interface BoardSections {
  /** QR / online orders waiting for staff to accept them (oldest first). */
  waiting: ActiveOrder[];
  /** Orders without a table: counter, takeaway, delivery and paid tokens still to hand over. */
  tokens: ActiveOrder[];
  /** Orders sitting at a table (shown on the tables grid). */
  seated: ActiveOrder[];
}

const byAge = (a: ActiveOrder, b: ActiveOrder) =>
  a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.order_no - b.order_no;

/** Split the board's orders into its sections. Cancelled orders never show. */
export function splitBoard(orders: readonly ActiveOrder[]): BoardSections {
  const sections: BoardSections = { waiting: [], tokens: [], seated: [] };
  for (const order of [...orders].sort(byAge)) {
    if (order.status === "cancelled") continue;
    if (order.status === "pending") sections.waiting.push(order);
    else if (order.table_id) sections.seated.push(order);
    else sections.tokens.push(order);
  }
  return sections;
}

export type KitchenStateKey = "empty" | "waiting" | "not_sent" | "preparing" | "ready" | "served";

export interface KitchenState {
  key: KitchenStateKey;
  label: string;
  tone: Tone;
  /** Items added but not sent to the kitchen yet. */
  unsent: number;
}

type KitchenInput = Pick<ActiveOrder, "status" | "status_counts" | "ready_at" | "handed_over_at" | "item_count">;

/**
 * Where the food of an order is, for the token cards:
 * nothing yet → not sent → preparing → READY → served / handed over.
 * `orders.ready_at` (set by the database when every sent item is ready or served) decides "ready".
 */
export function kitchenState(order: KitchenInput): KitchenState {
  const c = order.status_counts ?? {};
  const unsent = c.new ?? 0;
  const inKitchen = (c.sent ?? 0) + (c.preparing ?? 0);
  const ready = c.ready ?? 0;
  const served = c.served ?? 0;

  if (order.status === "pending") return { key: "waiting", label: "Waiting to accept", tone: "amber", unsent };
  if (order.item_count === 0) return { key: "empty", label: "No items yet", tone: "gray", unsent };
  if (inKitchen > 0) return { key: "preparing", label: "Preparing", tone: "amber", unsent };
  if (ready > 0 && (order.ready_at || unsent === 0)) return { key: "ready", label: "Ready", tone: "green", unsent };
  if (served > 0 && unsent === 0) {
    return { key: "served", label: order.handed_over_at ? "Handed over" : "Served", tone: "gray", unsent };
  }
  if (unsent > 0) return { key: "not_sent", label: "Not sent to kitchen", tone: "red", unsent };
  return { key: "served", label: "Served", tone: "gray", unsent };
}

/**
 * Food is ready and waiting to be collected. Handing over marks the ready items
 * served, so a part handed over earlier does not count (and a dish that turns
 * ready later can be handed over too).
 */
export function canHandOver(order: KitchenInput): boolean {
  if (order.status === "pending" || order.status === "cancelled") return false;
  return (order.status_counts?.ready ?? 0) > 0;
}

/** Pay is offered while the order is unpaid and has something to bill. */
export function canPay(order: Pick<ActiveOrder, "status" | "item_count">): boolean {
  return (order.status === "open" || order.status === "billed") && order.item_count > 0;
}

export interface AreaGroup {
  /** Null for tables without a (known, active) area. */
  id: string | null;
  name: string;
  tables: FloorTable[];
}

/**
 * Tables by area in floor order. Tables whose area is unknown or switched off
 * go in a last group ("Other tables", or "Tables" when there are no areas at all).
 */
export function groupTablesByArea(plan: FloorPlan): AreaGroup[] {
  const groups: AreaGroup[] = plan.areas.map((a) => ({ id: a.id, name: a.name, tables: [] }));
  const byId = new Map(groups.map((g) => [g.id, g]));
  const loose: FloorTable[] = [];
  for (const table of plan.tables) {
    const group = table.area_id ? byId.get(table.area_id) : undefined;
    if (group) group.tables.push(table);
    else loose.push(table);
  }
  const result = groups.filter((g) => g.tables.length > 0);
  if (loose.length > 0) result.push({ id: null, name: result.length > 0 ? "Other tables" : "Tables", tables: loose });
  return result;
}

/**
 * What the board shows for tables: a counter-only outlet without tables hides
 * the section; an outlet that serves tables but has none set up gets a prompt.
 */
export function tablesSection(serviceMode: ServiceMode, tableCount: number): "hidden" | "setup" | "show" {
  if (tableCount > 0) return "show";
  return serviceMode === "counter" ? "hidden" : "setup";
}

export type TableStateKey = "free" | "waiting" | "open" | "ready" | "billed" | "claimed";

/** The look of a table tile. */
export function tableState(table: Pick<FloorTable, "order">): TableStateKey {
  const order = table.order;
  if (!order) return "free";
  if (order.status === "pending") return "waiting";
  if (order.payment_claimed_at) return "claimed";
  if (order.status === "billed") return "billed";
  if (order.ready_at) return "ready";
  return "open";
}

/** "3 of 12 busy". */
export function busyCount(tables: readonly Pick<FloorTable, "order">[]): { busy: number; total: number } {
  return { busy: tables.filter((t) => t.order !== null).length, total: tables.length };
}
