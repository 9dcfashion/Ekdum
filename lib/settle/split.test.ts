import { describe, expect, it } from "vitest";
import { computeOrderBill, type BillItem, type OrderBillOptions } from "@/lib/restaurant/bill";
import {
  anyBillPaid,
  billTargets,
  defaultBillNo,
  isSplitOrder,
  itemIdsToMove,
  mergeBackPlan,
  nextBillNo,
  paidBillNos,
  splitBills,
  unpaidBills,
  type BillLink,
} from "./split";

const P_COFFEE = "a3b1f6f0-52f5-4c0b-9a50-7a6d0c1e0001";
const P_SANDWICH = "a3b1f6f0-52f5-4c0b-9a50-7a6d0c1e0002";
const OPTS: OrderBillOptions = { chargeTax: true, roundOff: true };

let seq = 0;
function item(over: Partial<BillItem> = {}): BillItem {
  seq += 1;
  return {
    id: `item-${seq}`,
    product_id: P_COFFEE,
    name: "Cold Coffee",
    variant_label: null,
    unit_price_paise: 14000,
    price_includes_tax: true,
    gst_rate: 5,
    cess_rate: 0,
    hsn_code: "996331",
    unit_code: "PCS",
    quantity: 1,
    modifiers: [],
    status: "sent",
    bill_no: 1,
    is_comp: false,
    ...over,
  };
}

describe("splitBills", () => {
  it("prices each bill on its own and marks the paid ones", () => {
    const coffee = item();
    const sandwich = item({ product_id: P_SANDWICH, name: "Club Sandwich", unit_price_paise: 22000, bill_no: 2 });
    const juice = item({ name: "Juice", unit_price_paise: 9000, bill_no: 2 });
    const voided = item({ status: "void", bill_no: 3 });
    const items = [coffee, sandwich, juice, voided];
    const links: BillLink[] = [{ bill_no: 1, invoice_id: "inv-1" }];

    const result = splitBills(items, links, OPTS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.bills.map((b) => b.billNo)).toEqual([1, 2]); // the void-only bill is gone
    expect(result.bills[0]).toMatchObject({ paid: true, invoiceId: "inv-1", itemIds: [coffee.id] });
    expect(result.bills[1]).toMatchObject({ paid: false, invoiceId: null, itemIds: [sandwich.id, juice.id] });
    expect(result.bills[1].bill.totals).toEqual(computeOrderBill(items, { ...OPTS, billNo: 2 }).totals);
    expect(result.bills[0].bill.totals.totalPaise + result.bills[1].bill.totals.totalPaise).toBe(45000);

    expect(unpaidBills(result.bills).map((b) => b.billNo)).toEqual([2]);
    expect(defaultBillNo(result.bills)).toBe(2);
  });

  it("shares a fixed discount between bills in proportion to their food", () => {
    const items = [item({ unit_price_paise: 30000 }), item({ unit_price_paise: 10000, bill_no: 2 })];
    const result = splitBills(items, [], { ...OPTS, discount: { kind: "amount", paise: 4000 } });
    if (!result.ok) throw new Error(result.error);
    expect(result.bills.map((b) => b.bill.discountPaise)).toEqual([3000, 1000]);
  });

  it("reports data the GST engine refuses instead of throwing", () => {
    const badQuantity = splitBills([item({ quantity: "abc" })], [], OPTS);
    expect(badQuantity.ok).toBe(false);
    if (!badQuantity.ok) expect(badQuantity.error).toMatch(/could not be worked out/);
    const badRate = splitBills([item({ gst_rate: 140 })], [], OPTS);
    expect(badRate.ok).toBe(false);
  });

  it("shows the first bill when every bill is paid, and nothing for an empty order", () => {
    const result = splitBills([item()], [{ bill_no: 1, invoice_id: "inv-1" }], OPTS);
    if (!result.ok) throw new Error(result.error);
    expect(defaultBillNo(result.bills)).toBe(1);
    expect(defaultBillNo([])).toBeNull();
  });
});

describe("split helpers", () => {
  it("knows paid bills and whether the order is split", () => {
    const links: BillLink[] = [
      { bill_no: 1, invoice_id: null },
      { bill_no: 2, invoice_id: "inv-2" },
    ];
    expect([...paidBillNos(links)]).toEqual([2]);
    expect(anyBillPaid(links)).toBe(true);
    expect(anyBillPaid([{ bill_no: 1, invoice_id: null }])).toBe(false);
    expect(isSplitOrder([item(), item({ status: "void", bill_no: 2 })])).toBe(false);
    expect(isSplitOrder([item(), item({ bill_no: 2 })])).toBe(true);
  });

  it("numbers a new bill after the highest in use, up to 20", () => {
    expect(nextBillNo([item(), item({ bill_no: 3 })])).toBe(4);
    expect(nextBillNo([item()], [{ bill_no: 5, invoice_id: null }])).toBe(6);
    expect(nextBillNo([item({ bill_no: 20 })])).toBeNull();
    expect(nextBillNo([])).toBe(1);
  });

  it("offers unpaid bills and a new one as targets", () => {
    const items = [item(), item({ bill_no: 2 }), item({ bill_no: 3 })];
    expect(billTargets(items, [{ bill_no: 2, invoice_id: "inv" }])).toEqual([1, 3, 4]);
  });

  it("moves only items that really change bill", () => {
    const a = item();
    const b = item({ bill_no: 2 });
    const c = item({ bill_no: 3 });
    const gone = item({ status: "void" });
    const items = [a, b, c, gone];
    const links: BillLink[] = [{ bill_no: 3, invoice_id: "inv-3" }];
    const all = items.map((i) => i.id);

    expect(itemIdsToMove(items, all, 2, links)).toEqual([a.id]); // b is there already, c is paid, gone is void
    expect(itemIdsToMove(items, all, 3, links)).toEqual([]); // a paid bill takes nothing
    expect(itemIdsToMove(items, all, 21, links)).toEqual([]);
    expect(itemIdsToMove(items, [b.id], 1, links)).toEqual([b.id]);
  });

  it("puts every unpaid item back on the lowest unpaid bill", () => {
    const a = item({ bill_no: 2 });
    const b = item({ bill_no: 3 });
    const paid = item({ bill_no: 1 });
    const links: BillLink[] = [{ bill_no: 1, invoice_id: "inv-1" }];
    expect(mergeBackPlan([paid, a, b], links)).toEqual({ target: 2, itemIds: [b.id] });
    expect(mergeBackPlan([paid, a], links)).toBeNull();
  });
});
