import { describe, expect, it } from "vitest";
import type { MenuCategory, MenuDish, MenuVariant, OrderItemRow } from "@/lib/restaurant/types";
import {
  ALL_CATEGORIES,
  categoryChips,
  dishIndex,
  dishMatches,
  dishPriceLabel,
  dishQuantities,
  filterMenu,
  foodTypeIndex,
  formatPrice,
  menuDishCount,
  needsChoice,
  normalizeSearch,
} from "./picker";

function variant(id: string, label: string, price: number): MenuVariant {
  return { id, variant_label: label, name: `x ${label}`, sale_price_paise: price, price_includes_tax: true, gst_rate: 5, sold_out: false, stock: null };
}

function dish(id: string, name: string, over: Partial<MenuDish> = {}): MenuDish {
  return {
    id,
    name,
    description: null,
    category_id: null,
    food_type: "veg",
    image_path: null,
    station_id: null,
    sale_price_paise: 12000,
    from_price_paise: 12000,
    price_includes_tax: true,
    gst_rate: 5,
    unit_code: "NOS",
    has_variants: false,
    variants: [],
    modifier_group_ids: [],
    sold_out: false,
    stock: null,
    menu_sort: 0,
    ...over,
  };
}

const coffee = dish("d-cap", "Cappuccino", {
  category_id: "c-bev",
  has_variants: true,
  variants: [variant("v-reg", "Regular", 14000), variant("v-lg", "Large", 18000)],
  from_price_paise: 14000,
  modifier_group_ids: ["g-milk"],
});
const tikka = dish("d-tikka", "Paneer Tikka", { category_id: "c-food", description: "Smoky cottage cheese" });
const omelette = dish("d-om", "Masala Omelette", { category_id: "c-food", food_type: "egg" });
const chicken = dish("d-ck", "Chicken Wrap", { category_id: "c-food", food_type: "non_veg" });
const water = dish("d-water", "Mineral Water", { food_type: null, sale_price_paise: 2050 });

const MENU: MenuCategory[] = [
  { id: "c-bev", name: "Coffee", dishes: [coffee] },
  { id: "c-food", name: "Food", dishes: [tikka, omelette, chicken] },
  { id: null, name: "Other", dishes: [water] },
];

describe("search", () => {
  it("normalises case, accents and punctuation", () => {
    expect(normalizeSearch("  Café-Latté!! ")).toBe("cafe latte");
    expect(normalizeSearch(null)).toBe("");
  });

  it("matches the start of words in names, sizes and descriptions", () => {
    expect(dishMatches(tikka, "pan")).toBe(true);
    expect(dishMatches(tikka, "tikka paneer")).toBe(true);
    expect(dishMatches(tikka, "smoky")).toBe(true);
    expect(dishMatches(tikka, "neer")).toBe(false);
    expect(dishMatches(coffee, "large")).toBe(true);
    expect(dishMatches(coffee, "")).toBe(true);
  });
});

describe("filterMenu", () => {
  it("shows one category, or all of them", () => {
    expect(filterMenu(MENU, { category: "c-food", query: "", vegOnly: false }).map((c) => c.name)).toEqual(["Food"]);
    expect(filterMenu(MENU, { category: "other", query: "", vegOnly: false })[0].dishes).toEqual([water]);
    expect(filterMenu(MENU, { category: ALL_CATEGORIES, query: "", vegOnly: false })).toHaveLength(3);
  });

  it("searches every category, whatever chip is chosen", () => {
    const found = filterMenu(MENU, { category: "c-bev", query: "wrap", vegOnly: false });
    expect(found.map((c) => c.dishes.map((d) => d.id))).toEqual([["d-ck"]]);
  });

  it("keeps only veg dishes with the veg filter (egg and unmarked ones go)", () => {
    const veg = filterMenu(MENU, { category: ALL_CATEGORIES, query: "", vegOnly: true });
    expect(veg.flatMap((c) => c.dishes.map((d) => d.id))).toEqual(["d-cap", "d-tikka"]);
    expect(categoryChips(MENU, true)).toEqual([
      { key: "c-bev", name: "Coffee", count: 1 },
      { key: "c-food", name: "Food", count: 1 },
    ]);
    expect(categoryChips(MENU, false).map((c) => c.count)).toEqual([1, 3, 1]);
  });
});

describe("dish cards", () => {
  it("opens the choice dialog only for sizes or add-ons", () => {
    expect(needsChoice(coffee)).toBe(true);
    expect(needsChoice(tikka)).toBe(false);
    expect(needsChoice({ has_variants: false, modifier_group_ids: ["g"] })).toBe(true);
  });

  it("labels prices", () => {
    expect(formatPrice(12000)).toBe("₹120");
    expect(formatPrice(2050)).toBe("₹20.50");
    expect(dishPriceLabel(coffee)).toBe("from ₹140");
    expect(dishPriceLabel({ ...coffee, variants: [variant("a", "Half", 9000), variant("b", "Full", 9000)] })).toBe("₹90");
    expect(dishPriceLabel(tikka)).toBe("₹120");
    expect(menuDishCount(MENU)).toBe(5);
  });

  it("counts what the order holds per dish, sizes under their dish, plus taps on the way", () => {
    const index = dishIndex(MENU);
    expect(index.get("v-lg")?.id).toBe("d-cap");
    expect(foodTypeIndex(MENU).get("v-reg")).toBe("veg");
    const items = [
      { product_id: "v-reg", quantity: 2, status: "sent" },
      { product_id: "v-lg", quantity: 1, status: "new" },
      { product_id: "d-tikka", quantity: 1, status: "void" },
      { product_id: null, quantity: 1, status: "new" },
    ] as Pick<OrderItemRow, "product_id" | "quantity" | "status">[];
    const counts = dishQuantities(items, index, { "d-tikka": 2 });
    expect(counts.get("d-cap")).toBe(3);
    expect(counts.get("d-tikka")).toBe(2);
    expect(counts.size).toBe(2);
  });
});
