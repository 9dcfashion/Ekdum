/**
 * Friendly toasts for what the restaurant RPCs refuse. The actions in
 * lib/restaurant/actions.ts already turn hints into plain English; this adds
 * the next step for staff and says when the screen is out of date (another
 * device changed the order), so it can refresh itself.
 */

export interface FriendlyError {
  message: string;
  /** The order changed elsewhere: reload the screen so staff see the current state. */
  refresh: boolean;
}

interface Rule {
  test: RegExp;
  message?: string;
  refresh: boolean;
}

/** "Not allowed" (42501 from the database) or the permission check of runAction. */
const PERMISSION = /^not allowed$|you don't have permission/i;

const RULES: Rule[] = [
  // stale
  { test: /just changed|refresh and try again/i, message: "This order was just changed on another device. The screen is up to date now, please try again.", refresh: true },
  // table_busy / table_invalid
  { test: /table already has (a running|an open) order/i, message: "That table already has an order. Pick another table, or open its order from the board.", refresh: true },
  { test: /table is not available/i, message: "That table is not available any more. Pick another table.", refresh: true },
  // order_billed
  { test: /check (for this order )?(has been|is already) printed/i, message: "The check is printed. Reopen the order to change it.", refresh: true },
  // order_closed / order_part_paid / bill_paid
  { test: /has been paid\. cancel its bill/i, refresh: true },
  { test: /bill .*(has|have) (already )?been paid|on a bill that has been paid|part of one of these orders has been paid/i, refresh: true },
  { test: /this order is closed|already paid or cancelled/i, message: "This order is already paid or cancelled.", refresh: true },
  // order_pending / order_not_pending
  { test: /accept the order first/i, message: "Accept this order first.", refresh: true },
  { test: /already been accepted/i, message: "Someone has already accepted this order.", refresh: true },
  // sold_out / item_unavailable / choose_variant
  { test: /sold out today/i, refresh: true },
  { test: /no longer on the menu/i, message: "That dish is no longer on the menu.", refresh: true },
  { test: /choose a size/i, refresh: true },
  // modifiers_invalid
  { test: /add-on you picked is not available|add-on was chosen twice/i, message: "Some add-ons changed on the menu. Choose them again.", refresh: true },
  // item_sent / item_not_sent / item_void
  { test: /item has gone to the kitchen/i, message: "This item has already gone to the kitchen. Cancel it with a reason instead.", refresh: true },
  { test: /has not gone to the kitchen yet/i, message: "This item has not gone to the kitchen yet. Remove it instead.", refresh: true },
  { test: /item is (already )?cancelled/i, message: "This item is already cancelled.", refresh: true },
  // status_invalid (the kitchen moved the dish on meanwhile)
  { test: /cannot be marked .+ now/i, refresh: true },
  // nothing_to_send / order_empty / too_many_items
  { test: /nothing new to send|no new items to send/i, message: "Everything is already in the kitchen. Add dishes first.", refresh: true },
  { test: /add items before printing/i, message: "Add dishes before printing the check.", refresh: false },
  { test: /at most 250 items/i, message: "This order is full (250 items). Start a new order for the rest.", refresh: false },
  // merge_invalid
  { test: /only open orders can be merged/i, message: "Only running orders can be merged. Reopen a printed check first.", refresh: true },
  // outlet_inactive / not_restaurant
  { test: /outlet is not active/i, message: "This outlet is switched off. Ask the owner to turn it on.", refresh: false },
  { test: /does not take restaurant orders/i, message: "This outlet is not set up for restaurant orders. Turn on restaurant mode in its settings.", refresh: false },
  // a retried request whose first try already went through on another order or outlet
  { test: /^duplicate request id$/i, message: "This was already saved. The screen is up to date now.", refresh: true },
  // permissions
  { test: PERMISSION, message: "You don't have permission to do this. Ask the owner or a manager.", refresh: false },
];

/**
 * What the action was about. The database answers "Not allowed" both when the
 * user lacks the permission and when the dish is gone (another device removed
 * or moved it), so for a dish the screen refreshes and says both.
 */
export type ErrorContext = "order" | "item";

export const ITEM_GONE_MESSAGE =
  "This dish was just changed on another device, or you are not allowed to change it. The screen is up to date now.";

/** Turn an action error into the toast staff see. Unknown messages pass through unchanged. */
export function friendlyOrderError(error: string | null | undefined, context: ErrorContext = "order"): FriendlyError {
  const text = (error ?? "").trim();
  if (!text) return { message: "Something went wrong. Please try again.", refresh: false };
  if (context === "item" && PERMISSION.test(text)) return { message: ITEM_GONE_MESSAGE, refresh: true };
  for (const rule of RULES) {
    if (rule.test.test(text)) return { message: rule.message ?? text, refresh: rule.refresh };
  }
  return { message: text, refresh: false };
}

/** Shown instead of calling the server while the device is offline. */
export const OFFLINE_MESSAGE = "You are offline. Orders need the internet. Try again when you are connected.";
