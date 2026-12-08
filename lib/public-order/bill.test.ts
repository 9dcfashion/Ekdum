import { describe, expect, it } from "vitest";
import { computeOrderBill, orderBillOptions } from "@/lib/restaurant/bill";
import { guestBill } from "./bill";
import type { PublicOrderItem, PublicOrderView } from "./types";
import { parsePublicOrder } from "./view";

const TOKEN = "c".repeat(64);

function item(over: Partial<PublicOrderItem> & Pick<PublicOrderItem, "id" | "name">): PublicOrderItem {
  return {
    product_id: "00000000-0000-4000-8000-000000000001",
    variant_label: null,
    food_type: "veg",
    quantity: 1,
    modifiers: [],
    status: "sent",
    unit_price_paise: 100_00,
    price_includes_tax: true,
    gst_rate: 5,
    cess_rate: 0,
    hsn_code: "996331",
    unit_code: "NOS",
    is_comp: false,
    bill_no: 1,
    ...over,
  };
}

function view(over: Partial<PublicOrderView> = {}): PublicOrderView {
  return {
    token: TOKEN,
    order_no: 41,
    order_date: "2026-12-08",
    status: "open",
    order_type: "dine_in",
    channel: "qr",
    table_name: "T4",
    table_token: null,
    created_at: "2026-12-08T07:00:00Z",
    ready_at: null,
    handed_over_at: null,
    billed_at: null,
    settled_at: null,
    payment_claimed_at: null,
    cancelled_at: null,
    discount: null,
    service_charge_percent: 0,
    paid_bill_nos: [],
    items: [],
    business: { name: "Brew & Bun", brand_color: "#191D3D", logo_url: null, upi_id: "brewbun@ybl", gst_scheme: "regular", round_off_enabled: true },
    outlet: { name: "Main", phone: null, slug: "brew-and-bun", online_ordering: true },
    ...over,
  };
}

describe("the guest's bill", () => {
  it("matches what the settle screen posts, add-ons and service charge included", () => {
    const items = [
      item({ id: "a", name: "Latte", quantity: 2, unit_price_paise: 120_00, modifiers: [{ modifier_id: "m", group_id: "g", name: "Oat milk", price_paise: 30_00 }] }),
      item({ id: "b", name: "Veg Sandwich", unit_price_paise: 120_00, price_includes_tax: false }),
      item({ id: "c", name: "Cookie", is_comp: true, unit_price_paise: 50_00 }),
      item({ id: "d", name: "Cancelled tea", status: "void" }),
    ];
    const order = view({ items, service_charge_percent: 5, discount: { kind: "percent", percent: 10 } });
    const bill = guestBill(order)!;
    const reference = computeOrderBill(items, orderBillOptions(order, order.business));
    expect(bill.totalPaise).toBe(reference.totals.totalPaise);
    expect(bill.duePaise).toBe(bill.totalPaise);
    expect(bill).toMatchObject({
      itemsPaise: 2 * 150_00 + 120_00,
      discountPaise: reference.discountPaise,
      serviceChargePercent: 5,
      serviceChargePaise: reference.serviceChargePaise,
      compCount: 1,
      taxIncluded: true,
    });
    expect(bill.taxAddedPaise).toBeGreaterThan(0);
    // Every part adds up to the total.
    expect(bill.itemsPaise - bill.discountPaise + bill.serviceChargePaise + bill.taxAddedPaise + bill.roundOffPaise).toBe(bill.totalPaise);
  });

  it("shows the price of dishes still waiting for the staff", () => {
    const bill = guestBill(view({ status: "pending", items: [item({ id: "a", name: "Chai", status: "pending", unit_price_paise: 40_00, quantity: 2 })] }))!;
    expect(bill).toMatchObject({ itemsPaise: 80_00, totalPaise: 80_00, taxAddedPaise: 0, duePaise: 80_00 });
  });

  it("leaves out split bills already paid, and owes nothing once settled", () => {
    const items = [item({ id: "a", name: "Chai", unit_price_paise: 40_00 }), item({ id: "b", name: "Dosa", unit_price_paise: 90_00, bill_no: 2 })];
    expect(guestBill(view({ items, paid_bill_nos: [1] }))).toMatchObject({ totalPaise: 130_00, duePaise: 90_00 });
    expect(guestBill(view({ items, status: "settled", paid_bill_nos: [1, 2] }))).toMatchObject({ totalPaise: 130_00, duePaise: 0 });
  });

  it("with split bills, totals what the settle screen posts bill by bill (each rounded on its own)", () => {
    // Each bill ends in 50 paise, so rounding the whole order once would differ from rounding each bill.
    const items = [
      item({ id: "a", name: "Chai", unit_price_paise: 40_50 }),
      item({ id: "b", name: "Dosa", unit_price_paise: 90_50, bill_no: 2 }),
      item({ id: "c", name: "Sandwich", unit_price_paise: 120_00, price_includes_tax: false, bill_no: 2 }),
    ];
    const order = view({ items, service_charge_percent: 5, discount: { kind: "amount", paise: 25_00 } });
    const opts = orderBillOptions(order, order.business);
    const perBill = [1, 2].map((n) => computeOrderBill(items, { ...opts, billNo: n }));
    const bill = guestBill(order)!;
    expect(bill.totalPaise).toBe(perBill[0]!.totals.totalPaise + perBill[1]!.totals.totalPaise);
    expect(bill.roundOffPaise).toBe(perBill[0]!.totals.roundOffPaise + perBill[1]!.totals.roundOffPaise);
    expect(bill.duePaise).toBe(bill.totalPaise);
    expect(bill.itemsPaise - bill.discountPaise + bill.serviceChargePaise + bill.taxAddedPaise + bill.roundOffPaise).toBe(bill.totalPaise);
    // Bill 1 paid at the counter: bill 2 is what is left, to the paisa.
    expect(guestBill({ ...order, paid_bill_nos: [1] })!.duePaise).toBe(perBill[1]!.totals.totalPaise);
  });

  it("adds no GST for a seller that does not charge it", () => {
    const bill = guestBill(view({ business: { ...view().business, gst_scheme: "unregistered" }, items: [item({ id: "a", name: "Sandwich", price_includes_tax: false })] }))!;
    expect(bill).toMatchObject({ totalPaise: 100_00, taxAddedPaise: 0, taxIncluded: false });
  });

  it("has nothing to show for an empty or cancelled order", () => {
    expect(guestBill(view())).toBeNull();
    expect(guestBill(view({ items: [item({ id: "a", name: "Tea", status: "void" })] }))).toBeNull();
    expect(guestBill(view({ status: "cancelled", items: [item({ id: "a", name: "Tea" })] }))).toBeNull();
  });
});

describe("reading the order from the database", () => {
  const raw = {
    order_no: 41,
    order_date: "2026-12-08",
    status: "open",
    order_type: "takeaway",
    channel: "online",
    table_name: null,
    table_token: "not-a-token",
    created_at: "2026-12-08T07:00:00+00:00",
    ready_at: null,
    payment_claimed_at: "2026-12-08T07:30:00+00:00",
    discount: { kind: "amount", paise: 1000 },
    service_charge_percent: "5.00",
    paid_bill_nos: [2],
    items: [
      { id: "i1", product_id: "p1", name: "Latte", variant_label: "Large", food_type: "veg", quantity: "2.000", modifiers: [{ name: "Oat milk", price_paise: 3000 }], status: "sent", unit_price_paise: 15000, price_includes_tax: true, gst_rate: "5.00", cess_rate: "0.00", hsn_code: "996331", unit_code: "NOS", is_comp: false, bill_no: 1 },
      { id: "i2", name: "Broken", status: "cooking" },
    ],
    business: { name: " Brew & Bun ", brand_color: "red", logo_path: null, upi_id: "not a upi", gst_scheme: "composition", round_off_enabled: false },
    outlet: { name: "Main", phone: " 98765 43210 ", slug: "brew-and-bun", online_ordering: "yes" },
  };

  it("keeps what is sound and makes the rest safe", () => {
    const order = parsePublicOrder(TOKEN, raw)!;
    expect(order).toMatchObject({
      token: TOKEN,
      order_no: 41,
      status: "open",
      order_type: "takeaway",
      table_token: null,
      payment_claimed_at: "2026-12-08T07:30:00+00:00",
      discount: { kind: "amount", paise: 1000 },
      service_charge_percent: 5,
      paid_bill_nos: [2],
      business: { name: "Brew & Bun", brand_color: "#191D3D", upi_id: null, gst_scheme: "composition", round_off_enabled: false },
      // Only a real true switches ordering on.
      outlet: { name: "Main", phone: "98765 43210", slug: "brew-and-bun", online_ordering: false },
    });
    expect(order.items).toHaveLength(1);
    expect(order.items[0]).toMatchObject({ quantity: 2, gst_rate: 5, modifiers: [{ name: "Oat milk", price_paise: 3000, modifier_id: "", group_id: "" }] });
  });

  it("is no order without a number or status", () => {
    expect(parsePublicOrder(TOKEN, null)).toBeNull();
    expect(parsePublicOrder(TOKEN, { ...raw, status: "weird" })).toBeNull();
    expect(parsePublicOrder(TOKEN, { ...raw, order_no: 0 })).toBeNull();
  });
});
