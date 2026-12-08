import { chargesTax } from "@/lib/gst/document";
import { billNumbers, computeOrderBill, orderBillOptions, type BillItem, type OrderBill } from "@/lib/restaurant/bill";
import type { PublicOrderView } from "./types";

/**
 * The bill on the guest's order page, worked out with the same `computeOrderBill`
 * the check and the settle screen use, so the total the guest pays by UPI is the
 * total the cashier posts.
 */

export interface GuestBill {
  /** Dishes and priced add-ons at menu prices (free dishes count 0). */
  itemsPaise: number;
  discountPaise: number;
  serviceChargePercent: number;
  serviceChargePaise: number;
  /** GST added on top of prices shown before tax (and on the service charge). */
  taxAddedPaise: number;
  /** Some prices already include GST. */
  taxIncluded: boolean;
  roundOffPaise: number;
  totalPaise: number;
  /** Still to pay: the total less split bills already paid at the counter (0 once settled). */
  duePaise: number;
  compCount: number;
}

/** A QR order not yet accepted has 'pending' dishes, which no bill counts yet: the guest still sees their price. */
function billItems(order: Pick<PublicOrderView, "items" | "status">): BillItem[] {
  return order.items.map((i) => ({
    ...i,
    status: order.status === "pending" && i.status === "pending" ? "new" : i.status,
  }));
}

/** Null when the order has nothing to bill (or the numbers cannot be worked out). */
export function guestBill(
  order: Pick<PublicOrderView, "items" | "status" | "discount" | "service_charge_percent" | "paid_bill_nos" | "business">,
): GuestBill | null {
  if (order.status === "cancelled") return null;
  const items = billItems(order);
  const numbers = billNumbers(items);
  if (numbers.length === 0) return null;
  try {
    const opts = orderBillOptions(order, order.business);
    // The settle screen posts one invoice per split bill, each worked out (and rounded) on its own,
    // so with split bills the guest's total is the sum of those bills, not the whole order at once.
    // (One bill: exactly what the settle screen posts for bill 1.)
    const bills = numbers.map((n) => ({ no: n, bill: computeOrderBill(items, { ...opts, billNo: n }) }));
    const sum = (pick: (b: OrderBill) => number) => bills.reduce((s, b) => s + pick(b.bill), 0);
    const paid = new Set(order.paid_bill_nos);
    const totalPaise = sum((b) => b.totals.totalPaise);
    const roundOffPaise = sum((b) => b.totals.roundOffPaise);
    const itemsPaise = sum((b) => b.subtotalPaise);
    const discountPaise = sum((b) => b.discountPaise);
    const serviceChargePaise = sum((b) => b.serviceChargePaise);
    const due = order.status === "settled" ? 0 : bills.filter((b) => !paid.has(b.no)).reduce((s, b) => s + b.bill.totals.totalPaise, 0);
    const charges = chargesTax(order.business.gst_scheme);
    return {
      itemsPaise,
      discountPaise,
      serviceChargePercent: Number(order.service_charge_percent) || 0,
      serviceChargePaise,
      // GST added on top: what is left of the total once food, discount, service charge and round off are counted.
      taxAddedPaise: Math.max(totalPaise - roundOffPaise - (itemsPaise - discountPaise + serviceChargePaise), 0),
      taxIncluded: charges && items.some((i) => i.status !== "void" && !i.is_comp && i.price_includes_tax && Number(i.gst_rate) > 0),
      roundOffPaise,
      totalPaise,
      duePaise: Math.max(due, 0),
      compCount: sum((b) => b.compCount),
    };
  } catch {
    return null;
  }
}
