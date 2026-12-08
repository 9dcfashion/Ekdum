import type { Tone } from "@/components/shared/status-badge";
import type { FoodType, ItemStatus, OrderChannel, OrderStatus, OrderType } from "./types";

/**
 * Plain-English labels and badge tones for restaurant states. Use with
 * `<StatusBadge label={ORDER_STATUS[s].label} tone={ORDER_STATUS[s].tone} />`.
 */

export interface LabelTone {
  label: string;
  tone: Tone;
}

export const ORDER_STATUS: Record<OrderStatus, LabelTone> = {
  pending: { label: "Waiting to accept", tone: "amber" },
  open: { label: "Open", tone: "blue" },
  billed: { label: "Check printed", tone: "indigo" },
  settled: { label: "Paid", tone: "green" },
  cancelled: { label: "Cancelled", tone: "red" },
};

export const ITEM_STATUS: Record<ItemStatus, LabelTone> = {
  pending: { label: "Waiting to accept", tone: "amber" },
  new: { label: "Not sent", tone: "gray" },
  sent: { label: "Sent", tone: "blue" },
  preparing: { label: "Preparing", tone: "amber" },
  ready: { label: "Ready", tone: "green" },
  served: { label: "Served", tone: "gray" },
  void: { label: "Cancelled", tone: "red" },
};

export const ORDER_TYPE: Record<OrderType, LabelTone> = {
  dine_in: { label: "Dine-in", tone: "blue" },
  takeaway: { label: "Takeaway", tone: "amber" },
  delivery: { label: "Delivery", tone: "indigo" },
};

export const CHANNEL: Record<OrderChannel, LabelTone> = {
  counter: { label: "Counter", tone: "gray" },
  captain: { label: "Captain", tone: "blue" },
  qr: { label: "Table QR", tone: "indigo" },
  online: { label: "Online", tone: "indigo" },
  phone: { label: "Phone", tone: "gray" },
};

export const FOOD_TYPE: Record<FoodType, LabelTone> = {
  veg: { label: "Veg", tone: "green" },
  non_veg: { label: "Non-veg", tone: "red" },
  egg: { label: "Egg", tone: "amber" },
};

/** Options for a <NativeSelect> or a segmented control. */
export const ORDER_TYPE_OPTIONS = (Object.keys(ORDER_TYPE) as OrderType[]).map((value) => ({ value, label: ORDER_TYPE[value].label }));

/**
 * The dish name as printed: "Cappuccino (Large)". Leaves the name alone when the
 * size is already part of it, so it works whichever way the name was snapshotted.
 */
export function itemDisplayName(item: { name: string; variant_label?: string | null }): string {
  const name = item.name.trim();
  const label = item.variant_label?.trim();
  if (!label || name.toLowerCase().includes(label.toLowerCase())) return name;
  return `${name} (${label})`;
}

/** How staff call an order out: "Table T4", "Token 12", "Delivery #7" (a table named "Table 4" stays "Table 4"). */
export function orderTitle(order: { order_type: OrderType; order_no: number; table_name?: string | null }): string {
  const table = order.table_name?.trim();
  if (table) return /^table\b/i.test(table) ? table : `Table ${table}`;
  if (order.order_type === "delivery") return `Delivery #${order.order_no}`;
  return `Token ${order.order_no}`;
}
