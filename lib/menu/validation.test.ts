import { describe, expect, it } from "vitest";
import { dishSchema, modifierGroupSchema, stationSchema, type DishFormInput, type ModifierGroupInput } from "@/lib/validation/menu";

const GROUP = "00000000-0000-4000-8000-000000000001";
const SIZE = "00000000-0000-4000-8000-000000000002";

const dish = (over: Partial<DishFormInput> = {}): DishFormInput => ({
  id: null,
  name: "  Cold   coffee ",
  category_id: "",
  description: "",
  food_type: "veg",
  image_path: "",
  has_sizes: false,
  price: "120",
  sizes: [],
  gst_rate: "5",
  price_includes_tax: true,
  hsn_code: "996331",
  station_id: "",
  modifier_group_ids: [],
  is_active: true,
  track_inventory: false,
  ...over,
});

function issues(result: { success: boolean; error?: { issues: Array<{ path: PropertyKey[]; message: string }> } }) {
  return Object.fromEntries((result.error?.issues ?? []).map((i) => [i.path.join("."), i.message]));
}

describe("dishSchema", () => {
  it("parses a simple dish into paise, with no sizes", () => {
    const out = dishSchema.parse(dish({ modifier_group_ids: [GROUP, GROUP] }));
    expect(out).toMatchObject({
      name: "Cold coffee",
      category_id: null,
      description: null,
      price_paise: 12000,
      sizes: [],
      gst_rate: 5,
      hsn_code: "996331",
      station_id: null,
      modifier_group_ids: [GROUP],
    });
  });

  it("needs a price when the dish has no sizes", () => {
    expect(issues(dishSchema.safeParse(dish({ price: "" })))).toEqual({ price: "Enter the price" });
  });

  it("needs veg, non-veg or egg", () => {
    expect(issues(dishSchema.safeParse(dish({ food_type: null })))).toEqual({ food_type: "Pick veg, non-veg or egg" });
  });

  it("takes sizes instead of a price, cleaning their names", () => {
    const out = dishSchema.parse(
      dish({
        has_sizes: true,
        price: "999",
        sizes: [
          { id: SIZE, label: " Regular ", price: "120" },
          { id: "", label: "Large", price: "150.50" },
        ],
      }),
    );
    expect(out.price_paise).toBeNull();
    expect(out.sizes).toEqual([
      { id: SIZE, label: "Regular", price_paise: 12000 },
      { id: null, label: "Large", price_paise: 15050 },
    ]);
  });

  it("ignores half-typed sizes when the dish has a single price", () => {
    const out = dishSchema.parse(dish({ sizes: [{ id: null, label: "", price: "" }] }));
    expect(out.sizes).toEqual([]);
    expect(out.price_paise).toBe(12000);
  });

  it("needs at least two sizes, each named once and priced", () => {
    expect(issues(dishSchema.safeParse(dish({ has_sizes: true, sizes: [{ id: null, label: "Regular", price: "100" }] })))).toEqual({
      sizes: 'Add at least 2 sizes, or switch off "Comes in sizes"',
    });
    expect(
      issues(
        dishSchema.safeParse(
          dish({
            has_sizes: true,
            sizes: [
              { id: null, label: "Large", price: "100" },
              { id: null, label: " large ", price: "" },
              { id: null, label: "", price: "50" },
            ],
          }),
        ),
      ),
    ).toEqual({
      "sizes.1.label": "This size is already listed",
      "sizes.1.price": "Enter the price",
      "sizes.2.label": "Name the size",
    });
  });

  it("checks the HSN / SAC and description length", () => {
    expect(issues(dishSchema.safeParse(dish({ hsn_code: "123", description: "x".repeat(301) })))).toEqual({
      hsn_code: "HSN must be 4, 6 or 8 digits",
      description: "Keep the description under 300 characters",
    });
  });
});

const group = (over: Partial<ModifierGroupInput> = {}): ModifierGroupInput => ({
  id: null,
  name: "Milk",
  min_select: "0",
  max_select: "",
  is_active: true,
  modifiers: [
    { id: null, name: "Oat milk", price: "40", is_active: true },
    { id: null, name: "Regular milk", price: "", is_active: true },
  ],
  ...over,
});

describe("modifierGroupSchema", () => {
  it("parses limits and prices (blank price = free, blank most = no limit)", () => {
    const out = modifierGroupSchema.parse(group({ min_select: "1", max_select: "1" }));
    expect(out).toMatchObject({ min_select: 1, max_select: 1 });
    expect(out.modifiers.map((m) => m.price)).toEqual([4000, 0]);
    expect(modifierGroupSchema.parse(group()).max_select).toBeNull();
  });

  it("keeps the most at least the fewest", () => {
    expect(issues(modifierGroupSchema.safeParse(group({ min_select: "2", max_select: "1" })))).toEqual({
      max_select: "The most must be at least the fewest guests must pick",
    });
  });

  it("refuses repeated add-on names and a rule guests cannot meet", () => {
    const result = modifierGroupSchema.safeParse(
      group({
        min_select: "2",
        modifiers: [
          { id: null, name: "Oat milk", price: "40", is_active: true },
          { id: null, name: "oat milk", price: "40", is_active: false },
        ],
      }),
    );
    expect(issues(result)).toEqual({
      "modifiers.1.name": "This add-on is already in the group",
      min_select: "Guests must pick 2, but only 1 add-on is switched on",
    });
  });

  it("needs at least one add-on", () => {
    expect(issues(modifierGroupSchema.safeParse(group({ modifiers: [] })))).toEqual({ modifiers: "Add at least one add-on" });
  });
});

describe("stationSchema", () => {
  it("cleans the name", () => {
    expect(stationSchema.parse({ name: "  Coffee   bar ", is_active: true })).toEqual({ id: null, name: "Coffee bar", is_active: true });
    expect(stationSchema.safeParse({ name: " ", is_active: true }).success).toBe(false);
  });
});
