import { describe, expect, it } from "vitest";
import {
  addOnHint,
  addOnPrice,
  chargesGst,
  dishAddOnGroups,
  dishAddsGst,
  dishCount,
  dishPriceLabel,
  formatPercent,
  fullAddress,
  gstNote,
  initials,
  menuPrice,
  orderableSizes,
  outletSubtitle,
  readableTextOn,
  selectionRule,
  serviceChargeNote,
  tableLabel,
  telHref,
} from "./format";
import type { PublicAddOnGroup, PublicDish, PublicDishSize, PublicMenuCategory } from "./types";

function size(label: string, price: number, over: Partial<PublicDishSize> = {}): PublicDishSize {
  return { id: `s-${label}`, label, price_paise: price, price_includes_tax: true, gst_rate: 5, sold_out: false, ...over };
}

function dish(over: Partial<PublicDish> = {}): PublicDish {
  return {
    id: "d1",
    name: "Cold coffee",
    description: null,
    food_type: "veg",
    image_url: null,
    price_paise: 14000,
    from_price_paise: 14000,
    price_includes_tax: true,
    gst_rate: 5,
    has_sizes: false,
    sizes: [],
    add_on_group_ids: [],
    sold_out: false,
    ...over,
  };
}

const section = (dishes: PublicDish[]): PublicMenuCategory => ({ id: "c", key: "c", name: "Coffee", dishes });

describe("prices", () => {
  it("reads like a menu card", () => {
    expect(menuPrice(14000)).toBe("₹140");
    expect(menuPrice(14050)).toBe("₹140.50");
    expect(menuPrice(12345600)).toBe("₹1,23,456");
    expect(menuPrice(0)).toBe("₹0");
    expect(menuPrice(12345650)).toBe("₹1,23,456.50");
    expect(menuPrice(5)).toBe("₹0.05");
    expect(menuPrice(1999)).toBe("₹19.99");
  });

  it("prices add-ons", () => {
    expect(addOnPrice(4000)).toBe("+₹40");
    expect(addOnPrice(0)).toBe("Free");
  });

  it("shows one price, or 'from' when sizes differ", () => {
    expect(dishPriceLabel(dish())).toBe("₹140");
    const sized = dish({ has_sizes: true, sizes: [size("Regular", 9000), size("Large", 15000)] });
    expect(dishPriceLabel(sized)).toBe("from ₹90");
    expect(dishPriceLabel(dish({ has_sizes: true, sizes: [size("Half", 9000), size("Full", 9000)] }))).toBe("₹90");
  });

  it("prices sizes still available; all sizes when every one is sold out", () => {
    const partly = dish({ has_sizes: true, sizes: [size("Regular", 9000, { sold_out: true }), size("Large", 15000)] });
    expect(orderableSizes(partly).map((s) => s.label)).toEqual(["Large"]);
    expect(dishPriceLabel(partly)).toBe("₹150");
    const gone = dish({ has_sizes: true, sizes: [size("Regular", 9000, { sold_out: true }), size("Large", 15000, { sold_out: true })] });
    expect(orderableSizes(gone)).toHaveLength(2);
    expect(dishPriceLabel(gone)).toBe("from ₹90");
  });
});

describe("GST", () => {
  it("only regular GST sellers charge GST", () => {
    expect(chargesGst("regular")).toBe(true);
    expect(chargesGst("composition")).toBe(false);
    expect(chargesGst("unregistered")).toBe(false);
  });

  it("marks + GST only for prices before tax with a rate above zero", () => {
    expect(dishAddsGst(dish({ price_includes_tax: false }), true)).toBe(true);
    expect(dishAddsGst(dish({ price_includes_tax: false }), false)).toBe(false);
    expect(dishAddsGst(dish({ price_includes_tax: false, gst_rate: 0 }), true)).toBe(false);
    expect(dishAddsGst(dish({ price_includes_tax: true }), true)).toBe(false);
    const sized = dish({ has_sizes: true, price_includes_tax: true, sizes: [size("Regular", 9000), size("Large", 15000, { price_includes_tax: false })] });
    expect(dishAddsGst(sized, true)).toBe(true);
  });

  it("writes the footer line for the whole menu", () => {
    const incl = dish();
    const excl = dish({ id: "d2", price_includes_tax: false });
    expect(gstNote([], "regular")).toBeNull();
    expect(gstNote([section([incl])], "regular")).toBe("All prices include GST.");
    expect(gstNote([section([excl])], "regular")).toBe("Prices do not include GST. GST is added to the bill.");
    expect(gstNote([section([incl, excl])], "regular")).toBe("Prices include GST, except those marked + GST.");
    expect(gstNote([section([excl])], "composition")).toBe("Prices shown are final. No GST is added to the bill.");
  });
});

describe("service charge", () => {
  it("says it is optional, and nothing when there is none", () => {
    expect(serviceChargeNote(0)).toBeNull();
    expect(serviceChargeNote(5)).toBe("Dine-in bills may include a 5% service charge. It is optional: ask us to remove it.");
    expect(formatPercent(7.5)).toBe("7.5%");
    expect(formatPercent(10.0)).toBe("10%");
  });
});

describe("tables and outlets", () => {
  it("calls out a table", () => {
    expect(tableLabel("7")).toBe("Table 7");
    expect(tableLabel("T4")).toBe("Table T4");
    expect(tableLabel("Table 4")).toBe("Table 4");
    expect(tableLabel(" table 9 ")).toBe("table 9");
    expect(tableLabel("Tablet corner")).toBe("Table Tablet corner");
  });

  it("describes the outlet without generic names or repeats", () => {
    expect(outletSubtitle({ name: "Main Cafe", address_line2: "Fatehpura", city: "Udaipur" }, "Brew & Bun")).toBe("Fatehpura, Udaipur");
    expect(outletSubtitle({ name: "Andheri", address_line2: "Lokhandwala", city: "Mumbai" }, "Brew & Bun")).toBe(
      "Andheri · Lokhandwala, Mumbai",
    );
    expect(outletSubtitle({ name: "Udaipur", address_line2: null, city: "udaipur" }, "Brew & Bun")).toBe("udaipur");
    expect(outletSubtitle({ name: "Brew & Bun", address_line2: null, city: null }, "Brew & Bun")).toBeNull();
    expect(outletSubtitle({ name: "Outlet 1", address_line2: " ", city: "Pune" }, "Chai Point")).toBe("Pune");
    const long = "Opposite the old clock tower, next to State Bank";
    expect(outletSubtitle({ name: "Main Shop", address_line2: long, city: "Jaipur" }, "X")).toBe("Jaipur");
  });

  it("writes the full address", () => {
    expect(fullAddress({ address_line1: "12 Lake Road", address_line2: "Fatehpura", city: "Udaipur", pincode: "313001" })).toBe(
      "12 Lake Road, Fatehpura, Udaipur 313001",
    );
    expect(fullAddress({ address_line1: null, address_line2: null, city: "Udaipur", pincode: null })).toBe("Udaipur");
    expect(fullAddress({ address_line1: null, address_line2: null, city: null, pincode: null })).toBeNull();
  });

  it("makes a dialable link", () => {
    expect(telHref("+91 98290 12345")).toBe("tel:+919829012345");
    expect(telHref("0294-241 1234")).toBe("tel:02942411234");
    expect(telHref("call us")).toBeNull();
    expect(telHref(null)).toBeNull();
  });

  it("makes initials for the logo stand-in", () => {
    expect(initials("Brew & Bun")).toBe("BB");
    expect(initials("chai")).toBe("C");
    expect(initials("  ")).toBe("?");
  });
});

describe("add-ons and counts", () => {
  const milk: PublicAddOnGroup = { id: "g1", name: "Milk", min_select: 1, max_select: 1, add_ons: [] };
  const extras: PublicAddOnGroup = { id: "g2", name: "Extras", min_select: 0, max_select: null, add_ons: [] };
  const syrups: PublicAddOnGroup = { id: "g3", name: "Syrups", min_select: 0, max_select: 2, add_ons: [] };
  const toppings: PublicAddOnGroup = { id: "g4", name: "Toppings", min_select: 0, max_select: null, add_ons: [] };

  it("finds a dish's groups in its order", () => {
    const byId = new Map([milk, extras, syrups].map((g) => [g.id, g]));
    expect(dishAddOnGroups(dish({ add_on_group_ids: ["g3", "gone", "g1"] }), byId).map((g) => g.name)).toEqual(["Syrups", "Milk"]);
  });

  it("hints at the add-ons", () => {
    expect(addOnHint([])).toBeNull();
    expect(addOnHint([milk])).toBe("Milk");
    expect(addOnHint([milk, extras])).toBe("Milk and Extras");
    expect(addOnHint([milk, extras, syrups, toppings])).toBe("Milk, Extras and 2 more");
  });

  it("explains how many to pick", () => {
    expect(selectionRule(0, null)).toBe("Optional");
    expect(selectionRule(0, 2)).toBe("Optional, up to 2");
    expect(selectionRule(1, 1)).toBe("Pick 1");
    expect(selectionRule(1, null)).toBe("Pick at least 1");
    expect(selectionRule(1, 3)).toBe("Pick 1 to 3");
  });

  it("counts dishes", () => {
    expect(dishCount(1)).toBe("1 dish");
    expect(dishCount(12)).toBe("12 dishes");
  });
});

describe("brand colour", () => {
  it("picks readable text on the brand colour", () => {
    expect(readableTextOn("#191D3D")).toBe("#ffffff");
    expect(readableTextOn("#f9900f")).toBe("#191d3d");
    expect(readableTextOn("#FFFFFF")).toBe("#191d3d");
    expect(readableTextOn("#0e9488")).toBe("#ffffff");
    expect(readableTextOn("teal")).toBe("#ffffff");
  });
});
