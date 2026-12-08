import { describe, expect, it } from "vitest";
import { buildMenuSections, type MenuRows, type RawMenuProduct } from "./build";

const TODAY = "2026-12-08";
const YESTERDAY = "2026-12-07";

let seq = 0;
function product(over: Partial<RawMenuProduct> & { name: string }): RawMenuProduct {
  seq += 1;
  return {
    id: `p${seq}`,
    description: null,
    category_id: null,
    food_type: "veg",
    image_path: null,
    variant_of: null,
    variant_label: null,
    has_variants: false,
    menu_sort: 0,
    sold_out_on: null,
    sale_price_paise: 10000,
    price_includes_tax: true,
    gst_rate: 5,
    ...over,
  };
}

function rows(over: Partial<MenuRows>): MenuRows {
  return { dishes: [], sizes: [], categories: [], links: [], groups: [], modifiers: [], today: TODAY, ...over };
}

const image = (path: string | null) => (path ? `https://cdn.test/${path}` : null);

describe("buildMenuSections", () => {
  it("orders sections parent first, then children, then dishes without a category as Other", () => {
    const coffee = { id: "c-coffee", name: "Coffee", parent_id: null, sort_order: 1 };
    const cold = { id: "c-cold", name: "Cold coffee", parent_id: "c-coffee", sort_order: 0 };
    const wraps = { id: "c-wraps", name: "Wraps", parent_id: null, sort_order: 0 };
    const empty = { id: "c-empty", name: "Desserts", parent_id: null, sort_order: 2 };
    const result = buildMenuSections(
      rows({
        categories: [coffee, cold, wraps, empty],
        dishes: [
          product({ name: "Latte", category_id: "c-coffee" }),
          product({ name: "Frappe", category_id: "c-cold" }),
          product({ name: "Paneer wrap", category_id: "c-wraps" }),
          product({ name: "Water", category_id: null, food_type: null }),
          product({ name: "Lost", category_id: "c-deleted" }),
        ],
      }),
      image,
    );
    expect(result.categories.map((c) => [c.key, c.name, c.dishes.map((d) => d.name)])).toEqual([
      ["c-wraps", "Wraps", ["Paneer wrap"]],
      ["c-coffee", "Coffee", ["Latte"]],
      ["c-cold", "Cold coffee", ["Frappe"]],
      ["other", "Other", ["Lost", "Water"]],
    ]);
  });

  it("calls the only section 'Menu' when no dish has a category", () => {
    const result = buildMenuSections(rows({ dishes: [product({ name: "Tea" })] }), image);
    expect(result.categories).toEqual([expect.objectContaining({ id: null, key: "other", name: "Menu" })]);
  });

  it("sorts dishes by menu order, then name", () => {
    const result = buildMenuSections(
      rows({
        dishes: [
          product({ name: "b tea", menu_sort: 2 }),
          product({ name: "Coffee", menu_sort: 1 }),
          product({ name: "A tea", menu_sort: 2 }),
        ],
      }),
      image,
    );
    expect(result.categories[0]!.dishes.map((d) => d.name)).toEqual(["Coffee", "A tea", "b tea"]);
  });

  it("builds sizes, the from price and sold-out flags", () => {
    const dish = product({ name: "Cappuccino", has_variants: true, sale_price_paise: 0, image_path: "b/products/c.jpg" });
    const regular = product({ name: "Cappuccino (Regular)", variant_of: dish.id, variant_label: "Regular", sale_price_paise: 12000, menu_sort: 0 });
    const large = product({ name: "Cappuccino (Large)", variant_of: dish.id, variant_label: "Large", sale_price_paise: 16000, menu_sort: 1 });
    const stranger = product({ name: "Other size", variant_of: "not-on-menu", variant_label: "Big" });
    const result = buildMenuSections(rows({ dishes: [dish], sizes: [large, regular, stranger] }), image);
    const card = result.categories[0]!.dishes[0]!;
    expect(card.has_sizes).toBe(true);
    expect(card.image_url).toBe("https://cdn.test/b/products/c.jpg");
    expect(card.sizes.map((s) => [s.label, s.price_paise, s.sold_out])).toEqual([
      ["Regular", 12000, false],
      ["Large", 16000, false],
    ]);
    expect(card.from_price_paise).toBe(12000);
    expect(card.sold_out).toBe(false);

    // The cheaper size sold out: "from" moves to the cheapest size still available.
    const partly = buildMenuSections(rows({ dishes: [dish], sizes: [large, { ...regular, sold_out_on: TODAY }] }), image);
    const partlyCard = partly.categories[0]!.dishes[0]!;
    expect(partlyCard.from_price_paise).toBe(16000);
    expect(partlyCard.sold_out).toBe(false);

    // Every size sold out → the dish is sold out, and still shows its lowest price.
    const allGone = buildMenuSections(
      rows({ dishes: [dish], sizes: [{ ...large, sold_out_on: TODAY }, { ...regular, sold_out_on: TODAY }] }),
      image,
    );
    expect(allGone.categories[0]!.dishes[0]!).toMatchObject({ sold_out: true, from_price_paise: 12000 });

    // The main dish sold out → every size is too.
    const parentGone = buildMenuSections(rows({ dishes: [{ ...dish, sold_out_on: TODAY }], sizes: [large, regular] }), image);
    expect(parentGone.categories[0]!.dishes[0]!.sizes.every((s) => s.sold_out)).toBe(true);
  });

  it("treats yesterday's sold-out as available again", () => {
    const result = buildMenuSections(rows({ dishes: [product({ name: "Brownie", sold_out_on: YESTERDAY })] }), image);
    expect(result.categories[0]!.dishes[0]!.sold_out).toBe(false);
    const today = buildMenuSections(rows({ dishes: [product({ name: "Brownie", sold_out_on: TODAY })] }), image);
    expect(today.categories[0]!.dishes[0]!.sold_out).toBe(true);
  });

  it("leaves out a dish with sizes when none of its sizes is on", () => {
    const result = buildMenuSections(rows({ dishes: [product({ name: "Shake", has_variants: true }), product({ name: "Tea" })] }), image);
    expect(result.categories[0]!.dishes.map((d) => d.name)).toEqual(["Tea"]);
  });

  it("ignores size rows of a dish that has no sizes, and size rows passed as dishes", () => {
    const tea = product({ name: "Tea" });
    const stray = product({ name: "Tea (Big)", variant_of: tea.id, variant_label: "Big" });
    const result = buildMenuSections(rows({ dishes: [tea, stray], sizes: [stray] }), image);
    expect(result.categories[0]!.dishes).toHaveLength(1);
    expect(result.categories[0]!.dishes[0]!).toMatchObject({ name: "Tea", has_sizes: false, sizes: [], from_price_paise: 10000 });
  });

  it("attaches add-on groups in order, keeps only groups with add-ons, and lists only used groups", () => {
    const latte = product({ name: "Latte" });
    const tea = product({ name: "Tea" });
    const result = buildMenuSections(
      rows({
        dishes: [latte, tea],
        groups: [
          { id: "g-milk", name: "Milk", min_select: 1, max_select: 1, sort_order: 1 },
          { id: "g-extra", name: "Extras", min_select: 0, max_select: null, sort_order: 0 },
          { id: "g-empty", name: "Syrups", min_select: 0, max_select: 2, sort_order: 2 },
          { id: "g-unused", name: "Toppings", min_select: 0, max_select: null, sort_order: 3 },
        ],
        modifiers: [
          { id: "m-oat", group_id: "g-milk", name: "Oat milk", price_paise: 5000, sort_order: 1 },
          { id: "m-full", group_id: "g-milk", name: "Full cream", price_paise: 0, sort_order: 0 },
          { id: "m-shot", group_id: "g-extra", name: "Extra shot", price_paise: "4000", sort_order: 0 },
          { id: "m-sprinkles", group_id: "g-unused", name: "Sprinkles", price_paise: 1000, sort_order: 0 },
        ],
        links: [
          { product_id: latte.id, group_id: "g-milk", sort_order: 0 },
          { product_id: latte.id, group_id: "g-extra", sort_order: 1 },
          { product_id: latte.id, group_id: "g-empty", sort_order: 2 },
          { product_id: latte.id, group_id: "g-missing", sort_order: 3 },
        ],
      }),
      image,
    );
    const dishes = result.categories[0]!.dishes;
    expect(dishes.find((d) => d.name === "Latte")!.add_on_group_ids).toEqual(["g-milk", "g-extra"]);
    expect(dishes.find((d) => d.name === "Tea")!.add_on_group_ids).toEqual([]);
    expect(result.add_on_groups).toEqual([
      { id: "g-extra", name: "Extras", min_select: 0, max_select: null, add_ons: [{ id: "m-shot", name: "Extra shot", price_paise: 4000 }] },
      {
        id: "g-milk",
        name: "Milk",
        min_select: 1,
        max_select: 1,
        add_ons: [
          { id: "m-full", name: "Full cream", price_paise: 0 },
          { id: "m-oat", name: "Oat milk", price_paise: 5000 },
        ],
      },
    ]);
  });

  it("normalises numbers that come back as strings and trims text", () => {
    const result = buildMenuSections(
      rows({ dishes: [product({ name: "  Chai ", description: "  ", sale_price_paise: "2550", gst_rate: "5", menu_sort: "3" })] }),
      image,
    );
    expect(result.categories[0]!.dishes[0]!).toMatchObject({ name: "Chai", description: null, price_paise: 2550, gst_rate: 5 });
  });

  it("returns no sections for an empty menu", () => {
    expect(buildMenuSections(rows({}), image)).toEqual({ categories: [], add_on_groups: [] });
  });
});
