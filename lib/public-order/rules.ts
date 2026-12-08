import type { PublicMenuOutlet, PublicTable } from "@/lib/public-menu/types";
import type { TableTokenParam } from "@/lib/public-menu/validate";
import type { OrderingMode, PublicOrderView } from "./types";

/**
 * Small rules shared by the menu page, the order page and the server actions.
 */

/**
 * Whether the menu takes orders, and how. A table QR orders when table ordering is on and
 * the token is a table of this outlet; the plain menu orders when online ordering is on.
 * A table link that did not match anything stays view-only (the guest is asked to tell the staff).
 */
export function orderingMode(
  outlet: Pick<PublicMenuOutlet, "qr_ordering" | "online_ordering">,
  tableParam: TableTokenParam,
  table: PublicTable | null,
): OrderingMode {
  if (tableParam.kind === "token") {
    return table && outlet.qr_ordering !== "off" ? { kind: "table", tableToken: tableParam.token, tableName: table.name } : { kind: "off" };
  }
  if (tableParam.kind === "invalid") return { kind: "off" };
  return outlet.online_ordering ? { kind: "online" } : { kind: "off" };
}

export interface OrderMoreLink {
  href: string;
  label: "Order more" | "See the menu";
}

/**
 * The menu link under the guest's order.
 *  - At a table: "Order more" back to the table's menu once the staff accepted the order (the
 *    database hands out the table's token only then). While it waits, no link: the table takes no
 *    more dishes yet, and the plain menu could start a takeaway order by mistake.
 *  - Takeaway: "Order more" while the web menu takes orders and this order is still running.
 *  - Otherwise "See the menu", while the menu is live.
 */
export function orderMoreLink(
  order: Pick<PublicOrderView, "status" | "order_type" | "table_token"> & { outlet: Pick<PublicOrderView["outlet"], "slug" | "online_ordering"> },
): OrderMoreLink | null {
  const slug = order.outlet.slug;
  if (!slug) return null;
  const menu = `/m/${slug}`;
  if (order.order_type === "dine_in") {
    if (order.status === "open" && order.table_token) return { href: `${menu}?t=${order.table_token}`, label: "Order more" };
    if (order.status === "pending") return null;
    return { href: menu, label: "See the menu" };
  }
  const running = order.status === "pending" || order.status === "open";
  return { href: menu, label: running && order.outlet.online_ordering ? "Order more" : "See the menu" };
}

/** Friendly words for the hints the ordering functions raise. Null: use the database's own message. */
const HINT_MESSAGES: Record<string, string | null> = {
  invalid: "Something in your order is not right. Please refresh the menu and try again.",
  menu_unavailable: "This menu is not taking orders right now. Please ask the staff.",
  ordering_off: null,
  table_invalid: "This table's QR code is not in use. Please ask the staff.",
  table_busy: "Your table's order cannot take more dishes right now. Please ask the staff.",
  cart_empty: "Add at least one dish to your order.",
  too_many_items: null,
  name_required: "Please enter your name.",
  phone_required: "Please enter your mobile number, so we can reach you about your order.",
  phone_invalid: "Enter a valid 10-digit mobile number.",
  // These name the dish, so the database's message is the useful one.
  item_unavailable: null,
  choose_variant: null,
  sold_out: null,
  modifiers_invalid: null,
  not_found: "This order is not available.",
  not_accepted: "Please wait for the staff to confirm your order before you pay.",
  order_settled: "This order is already paid. Thank you!",
  order_closed: "This order was cancelled. Please ask the staff.",
  upi_off: "This restaurant does not take UPI here. Please pay at the counter.",
};

const FALLBACK = "Could not place your order. Please try again, or ask the staff.";

/**
 * The message to show for a failed ordering call. Known hints get plain words (or the
 * database's own message, which names the dish); anything else gets a general message,
 * so no internal error text reaches a guest.
 */
export function publicOrderError(error: { hint?: string | null; message?: string | null } | null, fallback = FALLBACK): string {
  const hint = error?.hint ?? "";
  // Own keys only: a hint such as "constructor" must not reach Object.prototype.
  if (!Object.prototype.hasOwnProperty.call(HINT_MESSAGES, hint)) return fallback;
  return HINT_MESSAGES[hint] ?? (error?.message?.trim() || fallback);
}

/**
 * Hints that mean the menu on the guest's screen is out of date (a dish sold out or left the
 * menu, add-ons changed): the page reloads the menu so the cart marks the line to fix.
 */
export const STALE_MENU_HINTS: ReadonlySet<string> = new Set(["item_unavailable", "choose_variant", "sold_out", "modifiers_invalid"]);

/** Whether a failed order (its `fieldErrors.hint`) means the menu on screen is out of date. */
export function isStaleMenuError(fieldErrors: Record<string, string[] | undefined> | undefined): boolean {
  const hint = fieldErrors?.hint?.[0];
  return !!hint && STALE_MENU_HINTS.has(hint);
}
