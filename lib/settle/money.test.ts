import { describe, expect, it } from "vitest";
import {
  GST_SCHEMES,
  TOTAL_MISMATCH_TOLERANCE_PAISE,
  chargesTax,
  computeInvoice,
  diffTotals,
  discountPercent,
  type GstScheme,
} from "@/lib/gst";
import { billNumbers, computeOrderBill, orderBillOptions, type BillItem } from "@/lib/restaurant/bill";
import type { ItemModifier, OrderDiscount } from "@/lib/restaurant/types";
import { saleInputSchema, type SaleData } from "@/lib/validation/sales";
import { billBreakdown } from "./breakdown";
import { buildOrderSaleInput, discountWithinLimit } from "./sale";
import { settleOrderBillSchema } from "./schema";
import { splitBills } from "./split";

/**
 * The settled invoice must be exactly what `postInvoice` recomputes (tolerance
 * 0), for every mix a café meets: tax-inclusive and tax-exclusive prices,
 * priced and free add-ons, free dishes, amount and % discounts, the optional
 * service charge, split bills, half portions, every GST scheme, with and
 * without round off. A seeded generator walks a few hundred such orders.
 */

const OUTLET = "5d0c6a51-9a59-4c0e-8f65-0e9a4d1d2b22";
const CLIENT_UUID = "0b9f4c2e-6f1d-4a57-9d55-2f0d3c7a1e11";
const ORDER = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const PRODUCTS = [
  "a3b1f6f0-52f5-4c0b-9a50-7a6d0c1e0001",
  "a3b1f6f0-52f5-4c0b-9a50-7a6d0c1e0002",
  "a3b1f6f0-52f5-4c0b-9a50-7a6d0c1e0003",
  "a3b1f6f0-52f5-4c0b-9a50-7a6d0c1e0004",
];

/** Small deterministic PRNG (mulberry32) so a failure always reproduces. */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(next() * list.length)];
  return { next, pick };
}

const PRICES = [4000, 9900, 12000, 14950, 19000, 21000, 24999, 35000, 1, 99];
const QUANTITIES = [1, 1, 1, 2, 3, "0.5", "1.5", 4] as const;
const RATES = [0, 5, 5, 5, 12, 18, 28];
const ADDONS: ItemModifier[][] = [
  [],
  [],
  [{ modifier_id: "m1", group_id: "g1", name: "Extra shot", price_paise: 4000 }],
  [{ modifier_id: "m2", group_id: "g1", name: "Less sugar", price_paise: 0 }],
  [
    { modifier_id: "m3", group_id: "g2", name: "Cheese", price_paise: 2500 },
    { modifier_id: "m4", group_id: "g2", name: "Jalapeño", price_paise: 1999 },
  ],
];
const DISCOUNTS: Array<OrderDiscount | null> = [
  null,
  null,
  { kind: "percent", percent: 10 },
  { kind: "percent", percent: 12.5 },
  { kind: "percent", percent: 100 },
  { kind: "amount", paise: 5000 },
  { kind: "amount", paise: 333 },
  { kind: "amount", paise: 10_000_000 },
];
const SERVICE = [0, 0, 5, 7.5, 10];

function randomOrder(seed: number) {
  const r = rng(seed);
  const count = 1 + Math.floor(r.next() * 6);
  const bills = 1 + Math.floor(r.next() * 3);
  const items: BillItem[] = Array.from({ length: count }, (_, i) => {
    const open = r.next() < 0.1;
    return {
      id: `item-${seed}-${i}`,
      product_id: open ? null : r.pick(PRODUCTS),
      name: open ? "Chef's special" : r.pick(["Latte", "Masala Dosa", "Paneer Wrap", "Brownie"]),
      variant_label: r.next() < 0.3 ? "Large" : null,
      unit_price_paise: r.pick(PRICES),
      price_includes_tax: r.next() < 0.7,
      gst_rate: r.pick(RATES),
      cess_rate: r.next() < 0.05 ? 12 : 0,
      hsn_code: r.next() < 0.5 ? "996331" : null,
      unit_code: r.pick(["PCS", "NOS", "PLT"]),
      quantity: r.pick(QUANTITIES),
      modifiers: r.pick(ADDONS),
      status: r.pick(["new", "sent", "preparing", "ready", "served", "served", "void"] as const),
      bill_no: 1 + Math.floor(r.next() * bills),
      is_comp: r.next() < 0.15,
    };
  });
  return {
    items,
    order: { discount: r.pick(DISCOUNTS), service_charge_percent: r.pick(SERVICE) },
    business: { gst_scheme: r.pick(GST_SCHEMES) as GstScheme, round_off_enabled: r.next() < 0.7 },
  };
}

/** What postInvoice does with the parsed sale: recompute with the shared engine, intra-state. */
function serverRecompute(data: SaleData, scheme: GstScheme, roundOff: boolean) {
  return computeInvoice({
    lines: data.lines.map((l) => ({
      quantity: l.quantity,
      unitPricePaise: l.unit_price_paise,
      priceIncludesTax: l.price_includes_tax,
      discountPaise: l.discount_paise,
      gstRate: l.gst_rate,
      cessRate: l.cess_rate,
    })),
    billDiscountPaise: data.bill_discount_paise,
    chargeTax: chargesTax(scheme),
    isInterState: false,
    roundOff,
  });
}

describe("settled bills post exactly what postInvoice recomputes", () => {
  const SEEDS = Array.from({ length: 400 }, (_, i) => i + 1);

  it.each(SEEDS)("order #%i", (seed) => {
    const { items, order, business } = randomOrder(seed);
    const options = orderBillOptions(order, business);
    const numbers = billNumbers(items);
    let discountSum = 0;

    for (const billNo of numbers) {
      const bill = computeOrderBill(items, { ...options, billNo });
      const payments = bill.totals.totalPaise > 0 ? [{ mode: "cash" as const, amount_paise: bill.totals.totalPaise, reference: null }] : [];
      const parsed = saleInputSchema.safeParse(
        buildOrderSaleInput({
          bill,
          clientUuid: CLIENT_UUID,
          outletId: OUTLET,
          guest: { customerId: null, name: null, phone: null, email: null },
          payments,
          notify: { email: false, whatsapp: false },
          whatsappOptIn: false,
          notes: "Order #1 · Table T1",
        }),
      );
      expect(parsed.success, parsed.success ? "" : JSON.stringify(parsed.error.issues)).toBe(true);
      if (!parsed.success) return;
      const data = parsed.data;

      // 1. Totals: tolerance 0.
      const server = serverRecompute(data, business.gst_scheme, business.round_off_enabled);
      expect(TOTAL_MISMATCH_TOLERANCE_PAISE).toBe(0);
      expect(diffTotals(server, data.totals, TOTAL_MISMATCH_TOLERANCE_PAISE)).toEqual([]);

      // 2. post_sales_invoice step 6: the lines add up to the invoice totals.
      const sum = (pick: (l: (typeof server.lines)[number]) => number) => server.lines.reduce((s, l) => s + pick(l), 0);
      expect(sum((l) => l.taxablePaise)).toBe(server.taxablePaise);
      expect(sum((l) => l.cgstPaise)).toBe(server.cgstPaise);
      expect(sum((l) => l.sgstPaise)).toBe(server.sgstPaise);
      expect(sum((l) => l.discountPaise)).toBe(server.discountPaise);

      // 3. Payments add up to the total, and the settle schema accepts the same.
      expect(data.payments.reduce((s, p) => s + p.amount_paise, 0)).toBe(server.totalPaise);
      expect(
        settleOrderBillSchema.safeParse({ order_id: ORDER, bill_no: billNo, expected_total_paise: server.totalPaise, payments }).success,
      ).toBe(true);

      // 4. The screen's discount-limit check gives the server's answer.
      const given = discountPercent(server.discountPaise, server.subtotalPaise);
      for (const limit of [0, 5, 10, 12.5, 100]) {
        expect(discountWithinLimit(bill, limit).ok).toBe(server.discountPaise <= 0 || given <= limit);
      }

      // 5. The bill as shown adds up row by row to the posted total.
      const b = billBreakdown(bill);
      expect(b.itemsPaise - b.discountPaise + b.serviceChargePaise + b.taxAddedPaise + b.roundOffPaise).toBe(server.totalPaise);

      // 6. The service charge is the only addition beyond the dishes, and dine-in style (exclusive, SAC 996331).
      const sc = data.lines.filter((l) => l.description.startsWith("Service charge"));
      expect(sc.length).toBe(bill.serviceChargePaise > 0 ? 1 : 0);
      for (const l of sc) {
        expect(l.hsn_code).toBe("996331");
        expect(l.discount_paise).toBe(0);
        if (chargesTax(business.gst_scheme)) expect(l.price_includes_tax).toBe(false);
      }

      discountSum += bill.discountPaise;
    }

    // 7. A fixed discount is shared between split bills without a paisa lost or gained.
    if (order.discount?.kind === "amount" && numbers.length > 0) {
      const whole = computeOrderBill(items, options);
      expect(discountSum).toBe(Math.min(order.discount.paise, whole.subtotalPaise));
    }

    // 8. The split view prices every bill the same way.
    const split = splitBills(items, [], options);
    expect(split.ok).toBe(true);
    if (split.ok) {
      for (const s of split.bills) {
        expect(s.bill.totals).toEqual(computeOrderBill(items, { ...options, billNo: s.billNo }).totals);
      }
    }
  });

  it("keeps the total when the guest asks to remove the service charge (dine-in only adds it)", () => {
    const { items, business } = randomOrder(7);
    const withSc = computeOrderBill(items, orderBillOptions({ discount: null, service_charge_percent: 10 }, business));
    const without = computeOrderBill(items, orderBillOptions({ discount: null, service_charge_percent: 0 }, business));
    expect(without.serviceChargePaise).toBe(0);
    expect(without.lines.some((l) => l.description.startsWith("Service charge"))).toBe(false);
    if (withSc.subtotalPaise >= 10000) expect(withSc.serviceChargePaise).toBeGreaterThan(0);
  });
});
