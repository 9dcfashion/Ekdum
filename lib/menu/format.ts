import { formatINR, paiseToRupees } from "@/lib/money";

/** Plain-English labels for the menu screens. Pure, shared by server and client. */

const wholeRupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

/** Menu prices read like a menu card: "₹120", and "₹120.50" only when there are paise. */
export function menuPrice(paise: number): string {
  if (Number.isInteger(paise) && paise % 100 === 0) return wholeRupees.format(paise / 100);
  return formatINR(paise);
}

/** A price for a form input: "120" for whole rupees, "120.50" otherwise. */
export function rupeesInput(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return "";
  return paise % 100 === 0 ? String(paise / 100) : paiseToRupees(paise);
}

/** "₹120" for one price; "₹90 – ₹150" across sizes (lowest to highest); "₹90" when every size costs the same. */
export function priceRange(prices: readonly number[]): string {
  if (prices.length === 0) return "";
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  return low === high ? menuPrice(low) : `${menuPrice(low)} – ${menuPrice(high)}`;
}

/** An add-on's price as guests see it: "+₹40", or "Free". */
export function addOnPrice(paise: number): string {
  return paise > 0 ? `+${menuPrice(paise)}` : "Free";
}

/**
 * The choice rule of an add-on group in plain words.
 *   0 / no limit → "Optional · any number"   0 / 2 → "Optional · up to 2"
 *   1 / 1 → "Required · pick 1"               1 / no limit → "Pick at least 1"
 *   1 / 3 → "Pick 1 to 3"
 */
export function selectionRule(min: number, max: number | null): string {
  if (min <= 0) return max === null ? "Optional · any number" : `Optional · up to ${max}`;
  if (max === null) return `Pick at least ${min}`;
  if (max === min) return `Required · pick ${min}`;
  return `Pick ${min} to ${max}`;
}

/** "3 dishes", "1 dish", "No dishes". */
export function dishCount(n: number): string {
  if (n === 0) return "No dishes";
  return `${n} ${n === 1 ? "dish" : "dishes"}`;
}

/** "Cappuccino, Latte and 3 more" for a short "used by" line. */
export function nameList(names: readonly string[], show = 3): string {
  if (names.length === 0) return "";
  if (names.length <= show) {
    return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  }
  return `${names.slice(0, show).join(", ")} and ${names.length - show} more`;
}
