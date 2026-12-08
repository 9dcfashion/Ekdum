import { Decimal } from "@/lib/money";
import { unitFactor } from "./units";

/** Why stock was thrown away. Stored as is in stock_movements.reason (see log_wastage). */
export const WASTAGE_REASONS = ["expired", "spilled", "burnt", "over-prepared", "other"] as const;
export type WastageReason = (typeof WASTAGE_REASONS)[number];

export const WASTAGE_REASON_LABELS: Record<WastageReason, string> = {
  expired: "Expired",
  spilled: "Spilled",
  burnt: "Burnt",
  "over-prepared": "Over-prepared",
  other: "Other",
};

export function wastageReasonLabel(reason: string | null | undefined): string {
  if (!reason) return "";
  return WASTAGE_REASON_LABELS[reason as WastageReason] ?? reason;
}

/**
 * A wasted quantity typed in `unit` (e.g. 500 ml of an item counted in litres),
 * in the item's stock unit with at most 3 decimals, as the stock ledger keeps it.
 * Null when the units do not convert or the result rounds to nothing.
 */
export function wastageStockQuantity(quantity: string, unit: string, stockUnit: string): string | null {
  const factor = unitFactor(unit, stockUnit);
  if (!factor) return null;
  let qty: Decimal;
  try {
    qty = new Decimal(quantity.trim()).times(factor).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
  } catch {
    return null;
  }
  if (!qty.isFinite() || qty.lte(0)) return null;
  return qty.toString();
}

/** Value of a wasted quantity (in stock units) at the item's purchase price, in whole paise. */
export function wastageValuePaise(quantity: string | number, pricePaise: number | null): number | null {
  if (pricePaise === null) return null;
  return new Decimal(String(quantity)).abs().times(pricePaise).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}
