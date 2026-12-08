import { describe, expect, it } from "vitest";
import { computeInvoice, diffTotals } from "@/lib/gst";
import { computeOrderBill, type BillItem, type OrderBill, type OrderBillOptions } from "@/lib/restaurant/bill";
import { saleInputSchema } from "@/lib/validation/sales";
import {
  buildOrderSaleInput,
  discountBlockMessage,
  discountWithinLimit,
  guestLabel,
  guestRecordName,
  isPlaceholderGuestName,
  orderNotes,
  settleErrorMessage,
  settleHintMessage,
  settleShareText,
  type OrderSaleArgs,
} from "./sale";
import { settleOrderBillSchema } from "./schema";

const P_LATTE = "a3b1f6f0-52f5-4c0b-9a50-7a6d0c1e0001";
const P_WRAP = "a3b1f6f0-52f5-4c0b-9a50-7a6d0c1e0002";
const OUTLET = "5d0c6a51-9a59-4c0e-8f65-0e9a4d1d2b22";
const CLIENT_UUID = "0b9f4c2e-6f1d-4a57-9d55-2f0d3c7a1e11";
const CUSTOMER = "7c1f0a6e-2b55-4f0e-8c51-1d2f3a4b5c6d";
const ORDER = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";

let seq = 0;
function item(over: Partial<BillItem> = {}): BillItem {
  seq += 1;
  return {
    id: `item-${seq}`,
    product_id: P_LATTE,
    name: "Latte",
    variant_label: "Large",
    unit_price_paise: 19000,
    price_includes_tax: true,
    gst_rate: 5,
    cess_rate: 0,
    hsn_code: "996331",
    unit_code: "PCS",
    quantity: 2,
    modifiers: [{ modifier_id: "m1", group_id: "g1", name: "Extra shot", price_paise: 4000 }],
    status: "sent",
    bill_no: 1,
    is_comp: false,
    ...over,
  };
}

const OPTS: OrderBillOptions = {
  chargeTax: true,
  roundOff: true,
  discount: { kind: "percent", percent: 10 },
  serviceChargePercent: 10,
};

function bill(): OrderBill {
  return computeOrderBill(
    [
      item(),
      item({ product_id: P_WRAP, name: "Paneer Wrap", variant_label: null, unit_price_paise: 21000, price_includes_tax: false, quantity: 1, modifiers: [] }),
      item({ name: "Brownie", variant_label: null, quantity: 1, modifiers: [], is_comp: true }),
    ],
    { ...OPTS, billNo: 1 },
  );
}

function args(over: Partial<OrderSaleArgs> = {}): OrderSaleArgs {
  const b = over.bill ?? bill();
  return {
    bill: b,
    clientUuid: CLIENT_UUID,
    outletId: OUTLET,
    guest: { customerId: CUSTOMER, name: " Asha ", phone: "98765 43210", email: " Asha@Example.com " },
    payments: [{ mode: "upi", amount_paise: b.totals.totalPaise, reference: " 4123 " }],
    notify: { email: true, whatsapp: true },
    whatsappOptIn: true,
    notes: "Order #12 · Table 4",
    ...over,
  };
}

describe("buildOrderSaleInput", () => {
  it("builds a payload the server accepts and recomputes to the paisa", () => {
    const input = buildOrderSaleInput(args());
    const data = saleInputSchema.parse(input);
    expect(data.bill_discount_paise).toBe(0);
    expect(data.supply_type).toBe("b2c");
    expect(data.lines).toHaveLength(bill().lines.length);

    const server = computeInvoice({
      lines: data.lines.map((l) => ({
        quantity: l.quantity,
        unitPricePaise: l.unit_price_paise,
        priceIncludesTax: l.price_includes_tax,
        discountPaise: l.discount_paise,
        gstRate: l.gst_rate,
        cessRate: l.cess_rate,
      })),
      billDiscountPaise: data.bill_discount_paise,
      chargeTax: true,
      isInterState: false,
      roundOff: true,
    });
    expect(diffTotals(server, data.totals)).toEqual([]);
    expect(data.payments.reduce((s, p) => s + p.amount_paise, 0)).toBe(server.totalPaise);
  });

  it("normalises the guest and keeps the receipt choices", () => {
    const data = saleInputSchema.parse(buildOrderSaleInput(args()));
    expect(data.customer_id).toBe(CUSTOMER);
    expect(data.customer).toMatchObject({ name: "Asha", phone: "+919876543210", email: "asha@example.com", state_code: null });
    expect(data.notify).toEqual({ email: true, whatsapp: true });
    expect(data.whatsapp_opt_in).toBe(true);
    expect(data.payments).toEqual([{ mode: "upi", amount_paise: bill().totals.totalPaise, reference: "4123" }]);
    expect(data.notes).toBe("Order #12 · Table 4");
  });

  it("sends WhatsApp only to a saved guest with a number, and email only with an address", () => {
    const walkIn = buildOrderSaleInput(args({ guest: { customerId: null, name: null, phone: "9876543210", email: null } }));
    expect(walkIn.notify).toEqual({ email: false, whatsapp: false });
    expect(walkIn.whatsapp_opt_in).toBe(false);
    const noPhone = buildOrderSaleInput(args({ guest: { customerId: CUSTOMER, name: "Asha", phone: null, email: null } }));
    expect(noPhone.notify?.whatsapp).toBe(false);
  });

  it("drops zero payments and allows a ₹0 bill with none", () => {
    const free = computeOrderBill([item({ is_comp: true, modifiers: [] })], { chargeTax: true, roundOff: true, billNo: 1 });
    expect(free.totals.totalPaise).toBe(0);
    const input = buildOrderSaleInput(args({ bill: free, payments: [{ mode: "cash", amount_paise: 0, reference: null }] }));
    expect(input.payments).toEqual([]);
    expect(saleInputSchema.safeParse(input).success).toBe(true);
  });
});

describe("discountWithinLimit", () => {
  const withTotals = (discountPaise: number, subtotalPaise: number) =>
    ({ totals: { ...bill().totals, discountPaise, subtotalPaise } }) as Pick<OrderBill, "totals">;

  it("checks the discount the way posting does: % of the bill before discount, against the settling role", () => {
    expect(discountWithinLimit(withTotals(0, 50000), 0)).toMatchObject({ ok: true });
    expect(discountWithinLimit(withTotals(5000, 50000), 10)).toMatchObject({ ok: true, givenPercent: 10 });
    // Rounded to 2 decimals first, like postInvoice: 10.002% counts as 10%.
    expect(discountWithinLimit(withTotals(5001, 50000), 10)).toMatchObject({ ok: true, givenPercent: 10 });
    expect(discountWithinLimit(withTotals(5100, 50000), 10)).toMatchObject({ ok: false, givenPercent: 10.2 });
    expect(discountWithinLimit(withTotals(100, 50000), 0).ok).toBe(false);
  });

  it("explains who can take the payment", () => {
    expect(discountBlockMessage(withTotals(0, 50000), 0)).toBeNull();
    expect(discountBlockMessage(withTotals(5000, 50000), 5)).toMatch(/10% discount, more than your limit of 5%/);
    expect(discountBlockMessage(withTotals(5000, 50000), 0)).toMatch(/your role cannot give discounts/);
  });

  it("matches the bill a manager discounted for a cashier", () => {
    // 10% off the food is under 10% of food + service charge, so a 10% limit is enough.
    expect(discountWithinLimit(bill(), 10).ok).toBe(true);
    expect(discountWithinLimit(bill(), 0).ok).toBe(false);
  });
});

describe("words on the bill", () => {
  it("notes the order and where it was served", () => {
    expect(orderNotes({ order_no: 12, order_type: "dine_in" }, "T4")).toBe("Order #12 · Table T4");
    expect(orderNotes({ order_no: 12, order_type: "dine_in" }, "Table 4")).toBe("Order #12 · Table 4");
    expect(orderNotes({ order_no: 7, order_type: "takeaway" }, null)).toBe("Order #7 · Takeaway");
    expect(orderNotes({ order_no: 3, order_type: "delivery" })).toBe("Order #3 · Delivery");
  });

  it("names a guest saved from a mobile number", () => {
    expect(guestRecordName("  Ravi  ", "9876543210")).toBe("Ravi");
    expect(guestRecordName(null, "+919876543210")).toBe("Guest …3210");
    expect(guestRecordName("", null)).toBe("Guest");
    expect(isPlaceholderGuestName("Guest …3210")).toBe(true);
    expect(isPlaceholderGuestName("Guest")).toBe(true);
    expect(isPlaceholderGuestName("Guesty")).toBe(false);
    expect(guestLabel({ name: "Guest …3210", phone: "+919876543210" })).toBe("98765 43210");
    expect(guestLabel({ name: "Ravi", phone: "+919876543210" })).toBe("Ravi");
  });

  it("turns posting failures into plain words", () => {
    expect(settleErrorMessage("totals_mismatch", "The bill total does not match")).toMatch(/Reload the bill/);
    // A GST change blocks every role (no override), so the advice is to put the rate back.
    expect(settleErrorMessage("totals_mismatch", 'The GST rate of "Latte" has changed. Refresh the catalog and try again.')).toBe(
      'The GST rate of "Latte" was changed in the menu after it was ordered. Set the old rate back in the menu to take this payment.',
    );
    expect(settleErrorMessage("totals_mismatch", "The GST rate has changed")).toMatch(/^The GST rate of a dish/);
    // A price change can be posted by someone allowed to change prices.
    expect(settleErrorMessage("price_override_denied", "x")).toMatch(/menu price changed.*Ask a manager/);
    expect(settleErrorMessage("discount_over_limit", "x", { limitPercent: 7.5 })).toMatch(/limit of 7\.5%/);
    expect(settleErrorMessage("discount_over_limit", "x", { limitPercent: 0 })).toMatch(/cannot give discounts/);
    expect(settleErrorMessage("server_error", "boom")).toMatch(/not be charged twice/);
    expect(settleErrorMessage("invalid", "Line 2: 7% is not a GST rate in use.")).toBe("Line 2: 7% is not a GST rate in use.");
    expect(settleHintMessage("order_pending")).toMatch(/Accept this order/);
    expect(settleHintMessage("unknown_hint")).toBeNull();
    expect(settleHintMessage(null)).toBeNull();
  });

  it("writes the WhatsApp message for a paid bill", () => {
    expect(settleShareText({ businessName: "Brew & Bun", invoiceNumber: "A/2627/00042", totalPaise: 41200, link: "https://x/i/t" })).toBe(
      "Thank you for visiting Brew & Bun.\nBill A/2627/00042: ₹412.00\nSee your bill: https://x/i/t",
    );
  });
});

describe("settleOrderBillSchema", () => {
  const base = {
    order_id: ORDER,
    bill_no: 1,
    expected_total_paise: 41200,
    payments: [{ mode: "cash", amount_paise: 41200 }],
  };

  it("accepts a plain cash payment with defaults", () => {
    const data = settleOrderBillSchema.parse(base);
    expect(data).toMatchObject({
      customer: { name: null, phone: null },
      email: null,
      notify: { whatsapp: false, email: false },
      whatsapp_opt_in: false,
      marketing_opt_in: false,
    });
    expect(data.payments[0].reference).toBeNull();
  });

  it("needs payments that add up to the bill", () => {
    const result = settleOrderBillSchema.safeParse({ ...base, payments: [{ mode: "cash", amount_paise: 40000 }] });
    expect(result.success).toBe(false);
  });

  it("allows a ₹0 bill with no payment", () => {
    expect(settleOrderBillSchema.safeParse({ ...base, expected_total_paise: 0, payments: [] }).success).toBe(true);
  });

  it("needs a mobile number for a tab and for WhatsApp, and an email to send one", () => {
    expect(settleOrderBillSchema.safeParse({ ...base, payments: [{ mode: "credit", amount_paise: 41200 }] }).success).toBe(false);
    expect(
      settleOrderBillSchema.safeParse({
        ...base,
        payments: [{ mode: "credit", amount_paise: 41200 }],
        customer: { name: "Mehta", phone: "98765 43210" },
      }).success,
    ).toBe(true);
    expect(settleOrderBillSchema.safeParse({ ...base, notify: { whatsapp: true } }).success).toBe(false);
    expect(settleOrderBillSchema.safeParse({ ...base, marketing_opt_in: true }).success).toBe(false);
    expect(settleOrderBillSchema.safeParse({ ...base, notify: { email: true } }).success).toBe(false);
    expect(settleOrderBillSchema.safeParse({ ...base, notify: { email: true }, email: "a@b.in" }).success).toBe(true);
  });

  it("rejects bank transfer, bad numbers and bill 21", () => {
    expect(settleOrderBillSchema.safeParse({ ...base, payments: [{ mode: "bank_transfer", amount_paise: 41200 }] }).success).toBe(false);
    expect(settleOrderBillSchema.safeParse({ ...base, customer: { phone: "12345" } }).success).toBe(false);
    expect(settleOrderBillSchema.safeParse({ ...base, bill_no: 21 }).success).toBe(false);
  });
});
