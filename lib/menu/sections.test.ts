import { describe, expect, it } from "vitest";
import { buildSections, categorySiblings, type MenuCategoryRow } from "./sections";

const categories: MenuCategoryRow[] = [
  { id: "food", name: "Food", parent_id: null, sort: 20 },
  { id: "drinks", name: "Drinks", parent_id: null, sort: 10 },
  { id: "hot", name: "Hot drinks", parent_id: "drinks", sort: 20 },
  { id: "cold", name: "Cold drinks", parent_id: "drinks", sort: 10 },
  { id: "shop", name: "Packed snacks", parent_id: null, sort: 5 },
  { id: "desserts", name: "Desserts", parent_id: null, sort: 30 },
];

const dish = (id: string, category_id: string | null) => ({ id, category_id });

describe("buildSections", () => {
  it("orders sections like the order screen and skips categories with no dishes", () => {
    const sections = buildSections(categories, [
      dish("latte", "hot"),
      dish("iced", "cold"),
      dish("burger", "food"),
      dish("water", null),
    ]);
    expect(sections.map((s) => [s.id, s.name, s.parent?.id ?? null, s.dishes.map((d) => d.id)])).toEqual([
      // Drinks has no dishes of its own, but its sub-categories do.
      ["drinks", "Drinks", null, []],
      ["cold", "Cold drinks", "drinks", ["iced"]],
      ["hot", "Hot drinks", "drinks", ["latte"]],
      ["food", "Food", null, ["burger"]],
      [null, "Other", null, ["water"]],
    ]);
  });

  it("calls the uncategorised section Menu when nothing has a category", () => {
    const sections = buildSections(categories, [dish("tea", null)]);
    expect(sections).toEqual([{ id: null, name: "Menu", parent: null, dishes: [{ id: "tea", category_id: null }] }]);
  });

  it("treats a dish in an unknown category as uncategorised", () => {
    const sections = buildSections(categories, [dish("x", "gone")]);
    expect(sections.map((s) => s.id)).toEqual([null]);
  });

  it("returns nothing for an empty menu", () => {
    expect(buildSections(categories, [])).toEqual([]);
  });
});

describe("categorySiblings", () => {
  const used = new Set(["hot", "cold", "food", "desserts"]);

  it("moves a top-level section among the top-level sections on the menu", () => {
    expect(categorySiblings(categories, used, "food").map((c) => c.id).sort()).toEqual(["desserts", "drinks", "food"]);
  });

  it("moves a sub-category among its own parent's sub-categories", () => {
    expect(categorySiblings(categories, used, "hot").map((c) => c.id).sort()).toEqual(["cold", "hot"]);
  });

  it("refuses a category that is not on the menu", () => {
    expect(categorySiblings(categories, used, "shop")).toEqual([]);
    expect(categorySiblings(categories, used, "missing")).toEqual([]);
  });
});
