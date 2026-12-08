import { describe, expect, it } from "vitest";
import {
  addOrderItemsSchema,
  compOrderItemSchema,
  linkOrderBillSchema,
  mergeOrdersSchema,
  moveOrderSchema,
  openOrderSchema,
  orderDiscountSchema,
  orderItemInputSchema,
  setItemBillSchema,
  setItemStatusSchema,
  setSoldOutSchema,
  updateOrderItemSchema,
  updateOrderSchema,
  voidOrderItemSchema,
} from "./restaurant";

const A = "0b9f4c2e-6f1d-4a57-9d55-2f0d3c7a1e11";
const B = "5d0c6a51-9a59-4c0e-8f65-0e9a4d1d2b22";
const C = "a3b1f6f0-52f5-4c0b-9a50-7a6d0c1e0001";

const messages = (result: { success: boolean; error?: { issues: Array<{ message: string; path: PropertyKey[] }> } }) =>
  result.success ? [] : (result.error?.issues ?? []).map((i) => `${i.path.join(".")}: ${i.message}`);

describe("openOrderSchema", () => {
  it("normalises blanks, phone and guests", () => {
    const data = openOrderSchema.parse({
      client_uuid: A,
      outlet_id: B,
      order_type: "dine_in",
      table_id: C,
      guests: "4",
      customer_name: "  Riya ",
      customer_phone: "98765 43210",
      delivery_address: "",
      note: "",
    });
    expect(data).toEqual({
      client_uuid: A,
      outlet_id: B,
      order_type: "dine_in",
      channel: "counter",
      table_id: C,
      guests: 4,
      customer_id: null,
      customer_name: "Riya",
      customer_phone: "+919876543210",
      delivery_address: null,
      note: null,
    });
  });

  it("refuses public channels, bad guests and bad phones", () => {
    const base = { client_uuid: A, outlet_id: B, order_type: "takeaway" };
    expect(openOrderSchema.safeParse({ ...base, channel: "qr" }).success).toBe(false);
    expect(openOrderSchema.safeParse({ ...base, guests: 0 }).success).toBe(false);
    expect(openOrderSchema.safeParse({ ...base, guests: "2.5" }).success).toBe(false);
    expect(openOrderSchema.safeParse({ ...base, customer_phone: "12345" }).success).toBe(false);
    expect(openOrderSchema.safeParse({ ...base, order_type: "drive_through" }).success).toBe(false);
  });
});

describe("add_order_items", () => {
  it("never sends a price for a menu item and dedupes add-ons", () => {
    const item = orderItemInputSchema.parse({
      product_id: C,
      quantity: 2,
      modifier_ids: [A, A, B],
      name: "Cheap latte",
      unit_price_paise: 100,
      gst_rate: 0,
    });
    expect(item).toEqual({
      product_id: C,
      quantity: "2",
      modifier_ids: [A, B],
      note: null,
      bill_no: null,
      client_uuid: null,
      name: null,
      unit_price_paise: null,
      gst_rate: null,
      price_includes_tax: true,
    });
  });

  it("needs a name, a price and a GST rate for an open item, and no add-ons", () => {
    expect(messages(orderItemInputSchema.safeParse({ quantity: 1, modifier_ids: [A] }))).toEqual([
      "name: Enter the item name",
      "unit_price_paise: Enter a price more than zero",
      "gst_rate: Select the GST rate",
      "modifier_ids: Add-ons can only go on menu items",
    ]);
    const open = orderItemInputSchema.parse({ quantity: "1.5", name: " Cake cutting ", unit_price_paise: 5000, gst_rate: "18", bill_no: "2", price_includes_tax: false });
    expect(open).toMatchObject({ product_id: null, quantity: "1.5", name: "Cake cutting", unit_price_paise: 5000, gst_rate: 18, bill_no: 2, price_includes_tax: false });
    expect(orderItemInputSchema.parse({ quantity: 1, name: "Water", unit_price_paise: 2000, gst_rate: 0 }).gst_rate).toBe(0);
  });

  it("does not turn a blank GST rate into 0%", () => {
    expect(messages(orderItemInputSchema.safeParse({ quantity: 1, name: "Cake", unit_price_paise: 5000, gst_rate: "" }))).toEqual([
      "gst_rate: Select the GST rate",
    ]);
    expect(orderItemInputSchema.safeParse({ quantity: 1, name: "Cake", unit_price_paise: 5000, gst_rate: "abc" }).success).toBe(false);
    expect(orderItemInputSchema.safeParse({ quantity: 1, name: "Cake", unit_price_paise: 5000, gst_rate: 120 }).success).toBe(false);
  });

  it("keeps quantities as decimal strings with at most 3 places", () => {
    expect(orderItemInputSchema.safeParse({ product_id: C, quantity: "0.125" }).success).toBe(true);
    expect(orderItemInputSchema.safeParse({ product_id: C, quantity: "0.1255" }).success).toBe(false);
    expect(orderItemInputSchema.safeParse({ product_id: C, quantity: 0 }).success).toBe(false);
    expect(orderItemInputSchema.safeParse({ product_id: C, quantity: 10000 }).success).toBe(false);
    expect(orderItemInputSchema.safeParse({ product_id: C, quantity: 9999 }).success).toBe(true);
    expect(orderItemInputSchema.safeParse({ product_id: C, quantity: 1, bill_no: 21 }).success).toBe(false);
  });

  it("takes 1..100 items per call", () => {
    expect(addOrderItemsSchema.safeParse({ order_id: A, items: [] }).success).toBe(false);
    const many = Array.from({ length: 101 }, () => ({ product_id: C, quantity: 1 }));
    expect(addOrderItemsSchema.safeParse({ order_id: A, items: many }).success).toBe(false);
    expect(addOrderItemsSchema.safeParse({ order_id: A, items: many.slice(1) }).success).toBe(true);
  });
});

describe("item changes", () => {
  it("validates quantity and note on update", () => {
    expect(updateOrderItemSchema.parse({ item_id: A, quantity: 3, note: "" })).toEqual({ item_id: A, quantity: "3", note: null });
    expect(updateOrderItemSchema.parse({ item_id: A, note: "No onion" })).toEqual({ item_id: A, quantity: null, note: "No onion" });
    expect(updateOrderItemSchema.safeParse({ item_id: A, quantity: 1, note: "x".repeat(201) }).success).toBe(false);
  });

  it("asks for a reason of 3..200 characters to cancel an item", () => {
    expect(voidOrderItemSchema.safeParse({ item_id: A, reason: " no " }).success).toBe(false);
    expect(voidOrderItemSchema.safeParse({ item_id: A, reason: "x".repeat(201) }).success).toBe(false);
    expect(voidOrderItemSchema.parse({ item_id: A, reason: "  Guest changed mind " }).reason).toBe("Guest changed mind");
  });

  it("asks for a reason only when giving a dish free", () => {
    expect(compOrderItemSchema.safeParse({ item_id: A, comp: true }).success).toBe(false);
    expect(compOrderItemSchema.parse({ item_id: A, comp: true, reason: "Birthday" })).toEqual({ item_id: A, comp: true, reason: "Birthday" });
    expect(compOrderItemSchema.parse({ item_id: A, comp: false, reason: "whatever" })).toEqual({ item_id: A, comp: false, reason: null });
  });

  it("bumps items to preparing, ready or served only", () => {
    expect(setItemStatusSchema.parse({ item_ids: [A, A], status: "ready" })).toEqual({ item_ids: [A], status: "ready" });
    expect(setItemStatusSchema.safeParse({ item_ids: [A], status: "void" }).success).toBe(false);
    expect(setItemStatusSchema.safeParse({ item_ids: [], status: "ready" }).success).toBe(false);
  });

  it("splits onto bills 1..20", () => {
    expect(setItemBillSchema.parse({ item_ids: [A], bill_no: "3" }).bill_no).toBe(3);
    expect(setItemBillSchema.safeParse({ item_ids: [A], bill_no: 0 }).success).toBe(false);
    expect(linkOrderBillSchema.safeParse({ order_id: A, bill_no: 1, invoice_id: B }).success).toBe(true);
  });
});

describe("order changes", () => {
  it("moves to a table or to no table", () => {
    expect(moveOrderSchema.parse({ order_id: A, table_id: "" })).toEqual({ order_id: A, table_id: null });
    expect(moveOrderSchema.parse({ order_id: A, table_id: B })).toEqual({ order_id: A, table_id: B });
  });

  it("merges two different orders", () => {
    expect(mergeOrdersSchema.safeParse({ from_order_id: A, into_order_id: A }).success).toBe(false);
    expect(mergeOrdersSchema.safeParse({ from_order_id: A, into_order_id: B }).success).toBe(true);
  });

  it("sends only the fields given to update_order, and an explicit null clears one", () => {
    // toStrictEqual: an absent field must not come back as a key holding undefined
    // (updateOrderAction checks `"discount" in patch` for the discount permission).
    expect(updateOrderSchema.parse({ order_id: A, guests: "3" })).toStrictEqual({ order_id: A, guests: 3 });
    expect(updateOrderSchema.parse({ order_id: A, customer_id: null, customer_name: "", discount: null })).toStrictEqual({
      order_id: A,
      customer_id: null,
      customer_name: null,
      discount: null,
    });
    expect(updateOrderSchema.parse({ order_id: A, discount: { kind: "percent", percent: "12.345" }, service_charge_percent: 0 })).toStrictEqual({
      order_id: A,
      discount: { kind: "percent", percent: 12.35 },
      service_charge_percent: 0,
    });
    expect(updateOrderSchema.safeParse({ order_id: A }).success).toBe(false);
    expect(updateOrderSchema.safeParse({ order_id: A, service_charge_percent: 25 }).success).toBe(false);
  });

  it("accepts an amount or a percentage discount", () => {
    expect(orderDiscountSchema.parse({ kind: "amount", paise: 5000 })).toEqual({ kind: "amount", paise: 5000 });
    expect(orderDiscountSchema.safeParse({ kind: "amount", paise: 10.5 }).success).toBe(false);
    expect(orderDiscountSchema.safeParse({ kind: "percent", percent: 101 }).success).toBe(false);
    expect(orderDiscountSchema.safeParse({ kind: "flat", paise: 1 }).success).toBe(false);
  });
});

describe("setSoldOutSchema", () => {
  it("takes at least one dish", () => {
    expect(setSoldOutSchema.safeParse({ product_ids: [], sold_out: true }).success).toBe(false);
    expect(setSoldOutSchema.parse({ product_ids: [C, C], sold_out: false })).toEqual({ product_ids: [C], sold_out: false });
  });
});
