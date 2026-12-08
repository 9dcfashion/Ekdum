import { describe, expect, it } from "vitest";
import type { FoodType } from "@/lib/restaurant/types";
import { buildKotView, kotHeading, type KotInput } from "./kot";

const base: KotInput = {
  order: {
    order_no: 12,
    order_type: "dine_in",
    guests: 4,
    note: "  Birthday table  ",
    customer_name: null,
    customer_phone: null,
    delivery_address: null,
  },
  tableName: "T4",
  kot: { kot_no: 41, created_at: "2026-12-08T15:01:00.000Z" },
  items: [
    {
      id: "i2",
      name: "Cappuccino",
      variant_label: "Large",
      quantity: 2,
      modifiers: [{ modifier_id: "m", group_id: "g", name: "Oat milk", price_paise: 4000 }],
      note: "extra hot",
      status: "sent",
      station_id: "s-bar",
      product_id: "p-cap-lg",
      created_at: "2026-12-08T15:00:30.000Z",
    },
    {
      id: "i1",
      name: "Chicken Tikka",
      variant_label: null,
      quantity: 1,
      modifiers: [],
      note: null,
      status: "sent",
      station_id: "s-grill",
      product_id: "p-tikka",
      created_at: "2026-12-08T15:00:10.000Z",
    },
    {
      id: "i3",
      name: "Water",
      variant_label: null,
      quantity: 0.5,
      modifiers: [],
      note: "  ",
      status: "sent",
      station_id: null,
      product_id: null,
      created_at: "2026-12-08T15:00:40.000Z",
    },
    {
      id: "i4",
      name: "Fries",
      variant_label: null,
      quantity: 1,
      modifiers: [],
      note: null,
      status: "void",
      station_id: "s-grill",
      product_id: "p-fries",
      created_at: "2026-12-08T15:00:50.000Z",
    },
  ],
  stations: new Map([
    ["s-bar", "Coffee bar"],
    ["s-grill", "Grill"],
  ]),
  foodTypes: new Map<string, FoodType | null>([
    ["p-cap-lg", "veg"],
    ["p-tikka", "non_veg"],
  ]),
  staffName: " Ravi ",
};

describe("buildKotView", () => {
  it("prints the table, order, KOT number, IST time and staff", () => {
    const view = buildKotView(base);
    expect(view).toMatchObject({
      heading: "TABLE T4",
      orderLine: "Order #12 · Dine-in · 4 guests",
      kotNo: 41,
      time: "8:31 pm",
      date: "08/12/2026",
      staff: "Ravi",
      orderNote: "Birthday table",
      guest: null,
      address: null,
      itemTotal: "3.5",
    });
  });

  it("groups by station when the KOT spans several, dishes without a station last", () => {
    const view = buildKotView(base);
    expect(view.groups.map((g) => [g.station, g.lines.map((l) => l.id)])).toEqual([
      ["Coffee bar", ["i2"]],
      ["Grill", ["i1"]],
      ["Other", ["i3"]],
    ]);
    expect(view.groups[0].lines[0]).toEqual({ id: "i2", quantity: "2", name: "Cappuccino (Large)", food: "VEG", addons: ["Oat milk"], note: "extra hot" });
    expect(view.groups[1].lines[0].food).toBe("NON-VEG");
    expect(view.groups[2].lines[0]).toMatchObject({ quantity: "0.5", food: null, note: null });
    expect(view.cancelled.map((l) => l.name)).toEqual(["Fries"]);
  });

  it("keeps one group when every dish goes to the same station", () => {
    const view = buildKotView({ ...base, items: base.items.filter((i) => i.station_id === "s-grill") });
    expect(view.groups).toEqual([{ station: "Grill", lines: [expect.objectContaining({ id: "i1" })] }]);
  });

  it("shows the guest for pickup and the address for delivery", () => {
    const delivery = buildKotView({
      ...base,
      tableName: null,
      order: { ...base.order, order_type: "delivery", customer_name: "Asha", customer_phone: "+919876543210", delivery_address: "12 Lake Rd" },
      formatPhone: (p) => p.slice(3),
    });
    expect(delivery.heading).toBe("DELIVERY #12");
    expect(delivery.orderLine).toBe("Order #12 · Delivery");
    expect(delivery.guest).toBe("Asha · 9876543210");
    expect(delivery.address).toBe("12 Lake Rd");
    expect(kotHeading({ order_type: "takeaway", order_no: 5 }, null)).toBe("TOKEN 5");
    expect(kotHeading({ order_type: "dine_in", order_no: 5 }, "Table 9")).toBe("TABLE 9");
  });
});
