import type { ItemStatus, OrderChannel, OrderStatus, OrderType } from "@/lib/restaurant/types";
import { guestFirstName } from "./tickets";

/**
 * Pure rules for the pickup screen (/app/pickup): which token numbers show as
 * "Preparing" and which as "Ready — please collect". Unit tested in pickup.test.ts.
 */

/** An order without a table, as the pickup loader reads it. */
export interface PickupOrder {
  id: string;
  order_no: number;
  order_date: string;
  order_type: OrderType;
  channel: OrderChannel;
  status: OrderStatus;
  customer_name: string | null;
  created_at: string;
  ready_at: string | null;
  handed_over_at: string | null;
  /** Items sent to the kitchen and not ready yet (sent / preparing). */
  cooking: number;
  /** Items ready at the pass. */
  ready: number;
  /** Items already served or handed over (0 when the loader reads only kitchen items). */
  served: number;
}

/** One token on the screen. */
export interface PickupToken {
  order_id: string;
  order_no: number;
  /** The guest's first name, when the order has one. */
  name: string | null;
  /** When the order came in (preparing) or became ready (ready). */
  since: string;
}

export interface PickupBoard {
  preparing: PickupToken[];
  ready: PickupToken[];
}

/** How long after midnight a token from the evening before stays on the screen. */
export const LATE_NIGHT_WINDOW_MS = 6 * 60 * 60 * 1000;

const IST_OFFSET = "+05:30";

/**
 * The earliest `created_at` the pickup screen can show (see `isTodaysPickup`):
 * IST midnight today, or `LATE_NIGHT_WINDOW_MS` ago when that is earlier.
 */
export function pickupWindowStart(today: string, nowMs: number): string {
  const midnight = Date.parse(`${today}T00:00:00${IST_OFFSET}`);
  const start = Number.isFinite(midnight) ? Math.min(midnight, nowMs - LATE_NIGHT_WINDOW_MS) : nowMs - LATE_NIGHT_WINDOW_MS;
  return new Date(start).toISOString();
}

/** Item counts for one order (void items are ignored). */
export function countPickupItems(statuses: readonly ItemStatus[]): Pick<PickupOrder, "cooking" | "ready" | "served"> {
  let cooking = 0;
  let ready = 0;
  let served = 0;
  for (const status of statuses) {
    if (status === "sent" || status === "preparing") cooking += 1;
    else if (status === "ready") ready += 1;
    else if (status === "served") served += 1;
  }
  return { cooking, ready, served };
}

/**
 * Today's orders, plus last night's for a few hours after midnight (a café open
 * past 12 keeps its late tokens on screen).
 */
export function isTodaysPickup(order: Pick<PickupOrder, "order_date" | "created_at">, today: string, nowMs: number): boolean {
  if (order.order_date === today) return true;
  const created = Date.parse(order.created_at);
  return Number.isFinite(created) && nowMs - created <= LATE_NIGHT_WINDOW_MS;
}

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Ready to collect: the kitchen finished (`ready_at` set), food is waiting at
 * the pass, and nobody handed it over since it became ready. A hand-over made
 * while a second KOT was still cooking is older than `ready_at`, so the rest of
 * the order still shows when it is ready (instead of never showing at all).
 */
export function isReadyToCollect(order: Pick<PickupOrder, "ready_at" | "handed_over_at" | "ready">): boolean {
  if (!order.ready_at || order.ready <= 0) return false;
  if (!order.handed_over_at) return true;
  const handed = Date.parse(order.handed_over_at);
  const ready = Date.parse(order.ready_at);
  return Number.isFinite(handed) && Number.isFinite(ready) && handed < ready;
}

/**
 * - **Preparing**: something of the order is in the kitchen (sent or cooking), oldest first.
 * - **Ready**: see `isReadyToCollect`; the newest first, so a token that just turned ready is on top.
 *
 * Orders waiting to be accepted, cancelled ones, and orders whose food was all
 * served (handed over by hand) are not shown.
 */
export function partitionPickup(orders: readonly PickupOrder[]): PickupBoard {
  const preparing: PickupToken[] = [];
  const ready: PickupToken[] = [];
  for (const order of orders) {
    if (order.status === "pending" || order.status === "cancelled") continue;
    const token = { order_id: order.id, order_no: order.order_no, name: guestFirstName(order.customer_name) };
    if (order.cooking > 0) {
      preparing.push({ ...token, since: order.created_at });
    } else if (order.ready_at && isReadyToCollect(order)) {
      ready.push({ ...token, since: order.ready_at });
    }
  }
  preparing.sort((a, b) => compareText(a.since, b.since) || a.order_no - b.order_no);
  ready.sort((a, b) => compareText(b.since, a.since) || b.order_no - a.order_no);
  return { preparing, ready };
}

/** Tokens that turned ready since the last look (for the "ready" chime). */
export function newlyReady(previous: ReadonlySet<string>, ready: readonly PickupToken[]): PickupToken[] {
  return ready.filter((t) => !previous.has(t.order_id));
}
