/**
 * Split bills of one order: which bills exist, which are paid, what each one
 * comes to, and which items a "move to bill n" really changes. Pure functions
 * on top of lib/restaurant/bill.ts (the only place that prices a bill), unit tested.
 */
import { GstEngineError } from "@/lib/gst";
import {
  billNumbers,
  computeOrderBill,
  isBillableItem,
  type BillItem,
  type OrderBill,
  type OrderBillOptions,
} from "@/lib/restaurant/bill";
import { MAX_BILL_NO } from "@/lib/restaurant/types";

/** The settlement link of one split bill (an `order_bills` row). */
export interface BillLink {
  bill_no: number;
  invoice_id: string | null;
}

export interface SplitBill {
  billNo: number;
  bill: OrderBill;
  /** An invoice is linked: the bill can no longer change. */
  paid: boolean;
  invoiceId: string | null;
  /** Order items on this bill, in order. */
  itemIds: string[];
}

export type SplitResult = { ok: true; bills: SplitBill[] } | { ok: false; error: string };

/** Bill numbers that have an invoice linked. */
export function paidBillNos(links: readonly BillLink[]): Set<number> {
  return new Set(links.filter((l) => !!l.invoice_id).map((l) => l.bill_no));
}

/** True once any bill of the order has been paid (discount and service charge are then fixed). */
export function anyBillPaid(links: readonly BillLink[]): boolean {
  return paidBillNos(links).size > 0;
}

/** More than one bill has items. */
export function isSplitOrder(items: readonly Pick<BillItem, "status" | "bill_no">[]): boolean {
  return billNumbers(items).length > 1;
}

/**
 * Every bill of the order with its own lines and totals, lowest number first.
 * Each bill is priced exactly as the settle action will post it.
 */
export function splitBills(items: readonly BillItem[], links: readonly BillLink[], opts: OrderBillOptions): SplitResult {
  const paid = paidBillNos(links);
  try {
    const bills = billNumbers(items).map((billNo) => {
      const invoiceId = links.find((l) => l.bill_no === billNo && l.invoice_id)?.invoice_id ?? null;
      return {
        billNo,
        bill: computeOrderBill(items, { ...opts, billNo }),
        paid: paid.has(billNo),
        invoiceId,
        itemIds: items.filter((i) => isBillableItem(i) && i.bill_no === billNo).map((i) => i.id),
      };
    });
    return { ok: true, bills };
  } catch (error) {
    // Rows the database accepted always price; anything else must not crash the screen.
    if (error instanceof GstEngineError) {
      const where = error.lineIndex !== undefined ? `Line ${error.lineIndex + 1}: ` : "";
      return { ok: false, error: `This bill could not be worked out. ${where}${error.message}` };
    }
    return { ok: false, error: "This bill could not be worked out. Reload the page and try again." };
  }
}

/** Bills still to be paid, lowest number first. */
export function unpaidBills(bills: readonly SplitBill[]): SplitBill[] {
  return bills.filter((b) => !b.paid);
}

/** The bill to show first: the lowest unpaid one (or the first when all are paid). */
export function defaultBillNo(bills: readonly SplitBill[]): number | null {
  return (unpaidBills(bills)[0] ?? bills[0])?.billNo ?? null;
}

/** The number a new bill gets (one more than the highest in use), or null at the limit. */
export function nextBillNo(items: readonly Pick<BillItem, "status" | "bill_no">[], links: readonly BillLink[] = []): number | null {
  const used = [...billNumbers(items), ...links.map((l) => l.bill_no)];
  const next = (used.length > 0 ? Math.max(...used) : 0) + 1;
  return next <= MAX_BILL_NO ? next : null;
}

/** Bills an item can be moved to: every unpaid bill in use, plus a new one when there is room. */
export function billTargets(items: readonly Pick<BillItem, "status" | "bill_no">[], links: readonly BillLink[]): number[] {
  const paid = paidBillNos(links);
  const targets = billNumbers(items).filter((n) => !paid.has(n));
  const next = nextBillNo(items, links);
  if (next !== null) targets.push(next);
  return targets;
}

/**
 * The items a "move to bill `target`" actually changes: billable items not
 * already on that bill and not on a paid bill. Moving onto a paid bill changes nothing.
 */
export function itemIdsToMove(
  items: readonly Pick<BillItem, "id" | "status" | "bill_no">[],
  itemIds: readonly string[],
  target: number,
  links: readonly BillLink[],
): string[] {
  const paid = paidBillNos(links);
  if (!Number.isInteger(target) || target < 1 || target > MAX_BILL_NO || paid.has(target)) return [];
  const wanted = new Set(itemIds);
  return items.filter((i) => wanted.has(i.id) && isBillableItem(i) && i.bill_no !== target && !paid.has(i.bill_no)).map((i) => i.id);
}

/**
 * Put every unpaid item back on one bill (undo a split): the lowest unpaid bill.
 * Returns the target and the items to move, or null when nothing would change.
 */
export function mergeBackPlan(
  items: readonly Pick<BillItem, "id" | "status" | "bill_no">[],
  links: readonly BillLink[],
): { target: number; itemIds: string[] } | null {
  const paid = paidBillNos(links);
  const unpaid = billNumbers(items).filter((n) => !paid.has(n));
  if (unpaid.length < 2) return null;
  const target = unpaid[0];
  const itemIds = itemIdsToMove(items, items.map((i) => i.id), target, links);
  return itemIds.length > 0 ? { target, itemIds } : null;
}
