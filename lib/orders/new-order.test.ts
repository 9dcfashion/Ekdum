import { describe, expect, it } from "vitest";
import { openOrderSchema } from "@/lib/validation/restaurant";
import { buildOpenOrderInput, channelFor, newOrderFormSchema, parseOrderType } from "./new-order";

const OUTLET = "11111111-1111-4111-8111-111111111111";
const TABLE = "22222222-2222-4222-8222-222222222222";
const UUID = "33333333-3333-4333-8333-333333333333";

describe("new order form", () => {
  it("needs an address for delivery and a number for phone orders", () => {
    const result = newOrderFormSchema.safeParse({ order_type: "delivery", phone_order: true, customer_phone: "" });
    expect(result.success).toBe(false);
    const paths = result.error?.issues.map((i) => i.path.join("."));
    expect(paths).toEqual(expect.arrayContaining(["delivery_address", "customer_phone"]));
  });

  it("builds an open_order payload the server schema accepts", () => {
    const data = newOrderFormSchema.parse({
      order_type: "dine_in",
      table_id: TABLE,
      guests: "3",
      customer_name: " Meera ",
      customer_phone: "98765 43210",
      delivery_address: "ignored",
      note: "",
    });
    const input = buildOpenOrderInput(data, { outletId: OUTLET, clientUuid: UUID });
    expect(input).toMatchObject({
      order_type: "dine_in",
      channel: "captain",
      table_id: TABLE,
      guests: 3,
      customer_name: "Meera",
      customer_phone: "+919876543210",
      delivery_address: null,
      note: null,
    });
    expect(openOrderSchema.safeParse(input).success).toBe(true);
  });

  it("drops the table and guests unless dine-in", () => {
    const data = newOrderFormSchema.parse({ order_type: "takeaway", table_id: TABLE, guests: 2 });
    expect(buildOpenOrderInput(data, { outletId: OUTLET, clientUuid: UUID })).toMatchObject({ table_id: null, guests: null, channel: "counter" });
  });

  it("picks the channel the order came from", () => {
    expect(channelFor({ order_type: "delivery", table_id: null, phone_order: true })).toBe("phone");
    expect(channelFor({ order_type: "dine_in", table_id: TABLE, phone_order: false })).toBe("captain");
    expect(channelFor({ order_type: "dine_in", table_id: null, phone_order: false })).toBe("counter");
    expect(parseOrderType("delivery")).toBe("delivery");
    expect(parseOrderType("pizza")).toBeNull();
    expect(parseOrderType(undefined)).toBeNull();
  });
});
