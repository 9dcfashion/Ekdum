import { describe, expect, it } from "vitest";
import { countDishes, dishMatches, filterMenu, hasVegDishes, isFiltering, normalizeSearch, passesVeg } from "./filter";
import type { PublicDish, PublicMenuCategory } from "./types";

function dish(name: string, over: Partial<PublicDish> = {}): PublicDish {
  return {
    id: name,
    name,
    description: null,
    food_type: "veg",
    image_url: null,
    price_paise: 10000,
    from_price_paise: 10000,
    price_includes_tax: true,
    gst_rate: 5,
    has_sizes: false,
    sizes: [],
    add_on_group_ids: [],
    sold_out: false,
    ...over,
  };
}

const menu: PublicMenuCategory[] = [
  {
    id: "c1",
    key: "c1",
    name: "Coffee",
    dishes: [
      dish("Cold coffee", { description: "Less sugar on request" }),
      dish("Cappuccino", {
        has_sizes: true,
        sizes: [{ id: "s1", label: "Large", price_paise: 16000, price_includes_tax: true, gst_rate: 5, sold_out: false }],
      }),
    ],
  },
  {
    id: "c2",
    key: "c2",
    name: "Wraps",
    dishes: [dish("Paneer wrap"), dish("Chicken wrap", { food_type: "non_veg" }), dish("Egg roll", { food_type: "egg" })],
  },
  { id: null, key: "other", name: "Other", dishes: [dish("Mineral water", { food_type: null })] },
];

describe("search", () => {
  it("normalises text", () => {
    expect(normalizeSearch("  Café-Latté!! ")).toBe("cafe latte");
    expect(normalizeSearch("पनीर  टिक्का")).toBe("पनीर टिक्का");
    expect(normalizeSearch(null)).toBe("");
  });

  it("matches words at the start of words in the name, description or sizes", () => {
    const wrap = dish("Paneer wrap", { description: "Grilled, with mint chutney" });
    expect(dishMatches(wrap, "pan")).toBe(true);
    expect(dishMatches(wrap, "WRAP pan")).toBe(true);
    expect(dishMatches(wrap, "mint")).toBe(true);
    expect(dishMatches(wrap, "aneer")).toBe(false);
    expect(dishMatches(wrap, "pan pizza")).toBe(false);
    expect(dishMatches(wrap, "   ")).toBe(true);
    expect(dishMatches(menu[0]!.dishes[1]!, "large")).toBe(true);
  });
});

describe("veg only", () => {
  it("keeps only dishes marked veg", () => {
    expect(passesVeg(dish("a"), true)).toBe(true);
    expect(passesVeg(dish("b", { food_type: "egg" }), true)).toBe(false);
    expect(passesVeg(dish("c", { food_type: null }), true)).toBe(false);
    expect(passesVeg(dish("d", { food_type: "non_veg" }), false)).toBe(true);
  });

  it("knows when the menu has veg dishes", () => {
    expect(hasVegDishes(menu)).toBe(true);
    expect(hasVegDishes([{ id: null, key: "other", name: "Menu", dishes: [dish("Kebab", { food_type: "non_veg" })] }])).toBe(false);
  });
});

describe("filterMenu", () => {
  it("returns the menu as it is when nothing is filtered", () => {
    expect(isFiltering({ query: " ", vegOnly: false })).toBe(false);
    expect(filterMenu(menu, { query: "", vegOnly: false })).toEqual(menu);
  });

  it("drops sections that end up empty", () => {
    const veg = filterMenu(menu, { query: "", vegOnly: true });
    expect(veg.map((c) => [c.key, c.dishes.map((d) => d.name)])).toEqual([
      ["c1", ["Cold coffee", "Cappuccino"]],
      ["c2", ["Paneer wrap"]],
    ]);
    const wraps = filterMenu(menu, { query: "wrap", vegOnly: false });
    expect(wraps.map((c) => c.key)).toEqual(["c2"]);
    expect(countDishes(wraps)).toBe(2);
    expect(filterMenu(menu, { query: "wrap", vegOnly: true }).flatMap((c) => c.dishes.map((d) => d.name))).toEqual(["Paneer wrap"]);
    expect(filterMenu(menu, { query: "pizza", vegOnly: false })).toEqual([]);
  });

  it("counts dishes", () => {
    expect(countDishes(menu)).toBe(6);
    expect(countDishes([])).toBe(0);
  });
});
