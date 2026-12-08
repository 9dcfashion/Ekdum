import type { GstScheme } from "@/lib/gst/config";
import type { PublicAddOnGroup, PublicDish, PublicDishSize, PublicMenuCategory, PublicMenuOutlet } from "./types";

/**
 * Plain-English labels for the public menu. Pure, shared by the server page and the
 * client components (and unit tested in format.test.ts).
 */

// Plain Intl (no decimal.js) keeps the guest's page light; prices are whole paise, so
// dividing by 100 for display is exact to the paisa.
const wholeRupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const withPaise = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Menu prices read like a menu card: "₹120", and "₹120.50" only when there are paise. */
export function menuPrice(paise: number): string {
  const whole = Math.round(paise);
  return whole % 100 === 0 ? wholeRupees.format(whole / 100) : withPaise.format(whole / 100);
}

/** An add-on's price as guests see it: "+₹40", or "Free". */
export function addOnPrice(paise: number): string {
  return paise > 0 ? `+${menuPrice(paise)}` : "Free";
}

/** Sizes a guest can order now; every size when all of them are sold out (so a price still shows). */
export function orderableSizes(dish: Pick<PublicDish, "sizes">): PublicDishSize[] {
  const available = dish.sizes.filter((s) => !s.sold_out);
  return available.length > 0 ? available : dish.sizes;
}

/** "₹120" for one price; "from ₹90" when the sizes cost different amounts. */
export function dishPriceLabel(dish: Pick<PublicDish, "has_sizes" | "sizes" | "price_paise">): string {
  if (dish.has_sizes && dish.sizes.length > 0) {
    const prices = orderableSizes(dish).map((s) => s.price_paise);
    const low = Math.min(...prices);
    return new Set(prices).size > 1 ? `from ${menuPrice(low)}` : menuPrice(low);
  }
  return menuPrice(dish.price_paise);
}

/** Composition and unregistered sellers charge no GST at all, so their prices are final. */
export function chargesGst(scheme: GstScheme): boolean {
  return scheme === "regular";
}

/** GST is added on top of this price at billing. */
export function addsGst(item: Pick<PublicDishSize, "price_includes_tax" | "gst_rate">, charges: boolean): boolean {
  return charges && !item.price_includes_tax && item.gst_rate > 0;
}

/** Whether the dish's price (or any of its sizes' prices) gets GST added: show "+ GST" next to it. */
export function dishAddsGst(dish: Pick<PublicDish, "has_sizes" | "sizes" | "price_includes_tax" | "gst_rate">, charges: boolean): boolean {
  if (dish.has_sizes && dish.sizes.length > 0) return dish.sizes.some((s) => addsGst(s, charges));
  return addsGst(dish, charges);
}

/** The GST line in the footer, or null for an empty menu. */
export function gstNote(categories: readonly PublicMenuCategory[], scheme: GstScheme): string | null {
  const dishes = categories.flatMap((c) => c.dishes);
  if (dishes.length === 0) return null;
  const charges = chargesGst(scheme);
  if (!charges) return "Prices shown are final. No GST is added to the bill.";
  const adding = dishes.filter((d) => dishAddsGst(d, charges)).length;
  if (adding === 0) return "All prices include GST.";
  if (adding === dishes.length) return "Prices do not include GST. GST is added to the bill.";
  return "Prices include GST, except those marked + GST.";
}

/** "5%", "7.5%". */
export function formatPercent(value: number): string {
  return `${Number(value.toFixed(2))}%`;
}

/** Service charge must be optional for the guest (CCPA 2022 guidelines), so the menu says so. */
export function serviceChargeNote(percent: number): string | null {
  if (!(percent > 0)) return null;
  return `Dine-in bills may include a ${formatPercent(percent)} service charge. It is optional: ask us to remove it.`;
}

/** How a table is called out: "Table 7", "Table T4"; a table already named "Table 4" stays "Table 4". */
export function tableLabel(name: string): string {
  const table = name.trim();
  return /^table\b/i.test(table) ? table : `Table ${table}`;
}

/** Outlet names that tell a guest nothing ("Main Shop", "Outlet 1"). */
const GENERIC_OUTLET_NAME = /^(main|head|first|our|the)?\s*(shop|store|outlet|branch|office|caf[eé]|restaurant|kitchen|counter)\s*(1|one)?$/i;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The line under the restaurant's name: which outlet and where. "Andheri · Lokhandwala, Mumbai",
 * "Fatehpura, Udaipur". Generic outlet names and repeats are left out. Null when there is nothing to say.
 */
export function outletSubtitle(
  outlet: Pick<PublicMenuOutlet, "name" | "address_line2" | "city">,
  businessName: string,
): string | null {
  const area = outlet.address_line2?.trim() || null;
  const city = outlet.city?.trim() || null;
  const place = [area && area.length <= 40 ? area : null, city]
    .filter((p): p is string => !!p)
    .filter((p, i, all) => all.findIndex((q) => same(q, p)) === i);
  const name = outlet.name.trim();
  const showName =
    name !== "" && !GENERIC_OUTLET_NAME.test(name) && !same(name, businessName) && !place.some((p) => same(p, name));
  const placeText = place.join(", ");
  const parts = [showName ? name : null, placeText || null].filter((p): p is string => !!p);
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** "12 Lake Road, Fatehpura, Udaipur 313001", or null when the outlet has no address. */
export function fullAddress(outlet: Pick<PublicMenuOutlet, "address_line1" | "address_line2" | "city" | "pincode">): string | null {
  const cityLine = [outlet.city?.trim(), outlet.pincode?.trim()].filter(Boolean).join(" ");
  const parts = [outlet.address_line1?.trim(), outlet.address_line2?.trim(), cityLine].filter((p): p is string => !!p);
  return parts.length > 0 ? parts.join(", ") : null;
}

/** "tel:+919876543210" from a phone number written any way, or null when it has no digits. */
export function telHref(phone: string | null | undefined): string | null {
  const cleaned = (phone ?? "").replace(/[^\d+]/g, "");
  return /\d{6,}/.test(cleaned) ? `tel:${cleaned}` : null;
}

/** "BB" for "Brew & Bun": the logo stand-in when there is no logo. */
export function initials(name: string): string {
  const words = name
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 2);
  return words.map((w) => w[0]!.toUpperCase()).join("") || "?";
}

/** "1 dish", "12 dishes". */
export function dishCount(n: number): string {
  return `${n} ${n === 1 ? "dish" : "dishes"}`;
}

/** The add-on groups of a dish, in its order, skipping ids the menu does not have. */
export function dishAddOnGroups(
  dish: Pick<PublicDish, "add_on_group_ids">,
  groups: ReadonlyMap<string, PublicAddOnGroup>,
): PublicAddOnGroup[] {
  return dish.add_on_group_ids.map((id) => groups.get(id)).filter((g): g is PublicAddOnGroup => !!g);
}

/** "Milk", "Milk and Extras", "Milk, Extras and 2 more": the short add-on hint on a dish card. */
export function addOnHint(groups: readonly Pick<PublicAddOnGroup, "name">[]): string | null {
  const names = groups.map((g) => g.name.trim()).filter(Boolean);
  if (names.length === 0) return null;
  if (names.length === 1) return names[0]!;
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

/**
 * How many add-ons of a group a guest picks, in plain words.
 *   0 / no limit → "Optional"        0 / 2 → "Optional, up to 2"
 *   1 / 1 → "Pick 1"                 1 / no limit → "Pick at least 1"      1 / 3 → "Pick 1 to 3"
 */
export function selectionRule(min: number, max: number | null): string {
  if (min <= 0) return max === null ? "Optional" : `Optional, up to ${max}`;
  if (max === null) return `Pick at least ${min}`;
  if (max === min) return `Pick ${min}`;
  return `Pick ${min} to ${max}`;
}

/**
 * Text colour that stays readable on the business's brand colour: white on dark colours,
 * navy on light ones (YIQ brightness). Anything that is not a #rrggbb colour gets white.
 */
export function readableTextOn(hex: string): "#ffffff" | "#191d3d" {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!match) return "#ffffff";
  const [r, g, b] = match.slice(1).map((h) => parseInt(h, 16)) as [number, number, number];
  return (r * 299 + g * 587 + b * 114) / 1000 >= 150 ? "#191d3d" : "#ffffff";
}
