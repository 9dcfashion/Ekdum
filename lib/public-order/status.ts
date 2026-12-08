import type { ItemStatus } from "@/lib/restaurant/types";
import type { PublicOrderView } from "./types";

/**
 * What the guest's order page says: one headline and the steps
 * Placed → Confirmed → Preparing → Ready → Paid, worked out from the order and
 * the kitchen status of its dishes. Pure, so it is unit tested.
 */

export type GuestStage = "waiting" | "confirmed" | "preparing" | "ready" | "served" | "paid" | "cancelled";
export type StepKey = "placed" | "confirmed" | "preparing" | "ready" | "paid";
export type StepState = "done" | "current" | "todo";

export interface GuestStep {
  key: StepKey;
  label: string;
  state: StepState;
}

export interface GuestStatus {
  stage: GuestStage;
  title: string;
  detail: string;
  steps: GuestStep[];
  /** The order is still running: keep the page fresh. */
  live: boolean;
}

export type StatusInput = Pick<PublicOrderView, "status" | "order_type" | "order_no" | "handed_over_at"> & {
  items: readonly { status: ItemStatus }[];
};

/** How often the order page refreshes itself while the order is running. */
export const STATUS_REFRESH_MS = 8_000;

const IN_KITCHEN: readonly ItemStatus[] = ["sent", "preparing", "ready", "served"];
const COOKING: readonly ItemStatus[] = ["sent", "preparing"];

/** Index of the current step per stage (Placed is 0). */
const CURRENT_STEP: Record<GuestStage, number> = {
  waiting: 1,
  confirmed: 2,
  preparing: 2,
  ready: 3,
  served: 4,
  paid: 5,
  cancelled: -1,
};

function steps(stage: GuestStage, pickup: boolean): GuestStep[] {
  const labels: [StepKey, string][] = [
    ["placed", "Order placed"],
    ["confirmed", "Confirmed"],
    ["preparing", "Preparing"],
    ["ready", pickup ? "Ready to collect" : "Ready"],
    ["paid", "Paid"],
  ];
  const current = CURRENT_STEP[stage];
  return labels.map(([key, label], i) => ({
    key,
    label,
    state: stage === "cancelled" ? (i === 0 ? "done" : "todo") : i < current ? "done" : i === current ? "current" : "todo",
  }));
}

export function guestStatus(order: StatusInput): GuestStatus {
  const pickup = order.order_type !== "dine_in";
  const make = (stage: GuestStage, title: string, detail: string, live = true): GuestStatus => ({
    stage,
    title,
    detail,
    steps: steps(stage, pickup),
    live,
  });

  if (order.status === "cancelled") {
    return make("cancelled", "This order was cancelled", "Please ask the staff if you have any questions.", false);
  }
  if (order.status === "settled") {
    return make("paid", "Paid. Thank you!", "Enjoy your meal, and see you again soon.", false);
  }
  if (order.status === "pending") {
    return make("waiting", "Waiting for the staff to confirm", "Your order has reached the staff. This page updates by itself.");
  }

  const live = order.items.filter((i) => i.status !== "void");
  const kitchen = live.filter((i) => IN_KITCHEN.includes(i.status));
  const unsent = live.filter((i) => i.status === "new" || i.status === "pending");
  const cooking = kitchen.some((i) => COOKING.includes(i.status));
  const allDone = kitchen.length > 0 && unsent.length === 0 && !cooking;
  const served = allDone && kitchen.every((i) => i.status === "served");

  if (cooking) {
    return make("preparing", "Preparing your order", "The kitchen is making your food.");
  }
  if (unsent.length > 0 || kitchen.length === 0) {
    return make(
      "confirmed",
      "Order confirmed",
      kitchen.length > 0 ? "The staff will send your new dishes to the kitchen shortly." : "The staff will send it to the kitchen shortly.",
    );
  }
  if (!served && !(pickup && order.handed_over_at)) {
    return pickup
      ? make("ready", `Token ${order.order_no} — please collect`, "Your order is ready at the counter.")
      : make("ready", "Coming to your table", "Your food is ready and on its way.");
  }
  return make(
    "served",
    pickup ? "Collected. Enjoy your meal!" : "Served. Enjoy your meal!",
    order.status === "billed" ? "Your bill is ready." : "Pay whenever you are ready.",
  );
}

/** Dish states as a guest reads them (the staff screens say "Not sent", "Sent"…). */
export const GUEST_ITEM_STATUS: Record<ItemStatus, { label: string; tone: "amber" | "blue" | "green" | "gray" | "red" }> = {
  pending: { label: "Waiting", tone: "amber" },
  new: { label: "Confirmed", tone: "blue" },
  sent: { label: "In the kitchen", tone: "blue" },
  preparing: { label: "Preparing", tone: "amber" },
  ready: { label: "Ready", tone: "green" },
  served: { label: "Served", tone: "gray" },
  void: { label: "Cancelled", tone: "red" },
};
