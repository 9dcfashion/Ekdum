import { describe, expect, it } from "vitest";
import { cleanLabel, fromPrice, planSizeSync, sizeKey, sizeProductName } from "./sizes";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";

describe("size names", () => {
  it("names a size row after its dish so bills and reports read well", () => {
    expect(sizeProductName("Cold coffee", "Large")).toBe("Cold coffee (Large)");
    expect(sizeProductName("  Masala   chai ", " Cutting ")).toBe("Masala chai (Cutting)");
  });

  it("matches size names regardless of case and spacing", () => {
    expect(sizeKey("  Extra  LARGE ")).toBe("extra large");
    expect(cleanLabel("  Extra  large ")).toBe("Extra large");
  });

  it("uses the cheapest size as the dish price", () => {
    expect(fromPrice([{ price_paise: 15000 }, { price_paise: 9000 }, { price_paise: 12000 }])).toBe(9000);
    expect(fromPrice([])).toBe(0);
  });
});

describe("planSizeSync", () => {
  it("inserts every size of a new dish, numbered in the order given", () => {
    const plan = planSizeSync([], [
      { label: "Regular", price_paise: 12000 },
      { label: " Large ", price_paise: 15000 },
    ]);
    expect(plan).toEqual({
      update: [],
      insert: [
        { label: "Regular", price_paise: 12000, sort: 10 },
        { label: "Large", price_paise: 15000, sort: 20 },
      ],
      remove: [],
    });
  });

  it("updates sizes by id, adds new ones and removes the ones left out", () => {
    const plan = planSizeSync(
      [
        { id: A, label: "Small", on_menu: true },
        { id: B, label: "Large", on_menu: true },
      ],
      [
        { id: B, label: "Large", price_paise: 16000 },
        { id: null, label: "Medium", price_paise: 14000 },
      ],
    );
    expect(plan.update).toEqual([{ id: B, label: "Large", price_paise: 16000, sort: 10, restore: false }]);
    expect(plan.insert).toEqual([{ label: "Medium", price_paise: 14000, sort: 20 }]);
    expect(plan.remove).toEqual([A]);
  });

  it("keeps a renamed size on its own row even when another row had that name", () => {
    // Small → Large and Large → Small swap names; each row keeps its id.
    const plan = planSizeSync(
      [
        { id: A, label: "Small", on_menu: true },
        { id: B, label: "Large", on_menu: true },
      ],
      [
        { id: A, label: "Large", price_paise: 15000 },
        { id: B, label: "Small", price_paise: 9000 },
      ],
    );
    expect(plan.update.map((u) => [u.id, u.label])).toEqual([
      [A, "Large"],
      [B, "Small"],
    ]);
    expect(plan.insert).toEqual([]);
    expect(plan.remove).toEqual([]);
  });

  it("brings back a size that was taken off the menu when its name is typed again", () => {
    const plan = planSizeSync(
      [
        { id: A, label: "Regular", on_menu: true },
        { id: C, label: "large", on_menu: false },
      ],
      [
        { id: A, label: "Regular", price_paise: 12000 },
        { label: "Large", price_paise: 15000 },
      ],
    );
    expect(plan.update).toEqual([
      { id: A, label: "Regular", price_paise: 12000, sort: 10, restore: false },
      { id: C, label: "Large", price_paise: 15000, sort: 20, restore: true },
    ]);
    expect(plan.insert).toEqual([]);
    expect(plan.remove).toEqual([]);
  });

  it("prefers a size still on the menu over an old one with the same name", () => {
    const plan = planSizeSync(
      [
        { id: C, label: "Large", on_menu: false },
        { id: B, label: "Large", on_menu: true },
      ],
      [{ label: "Large", price_paise: 15000 }],
    );
    expect(plan.update.map((u) => u.id)).toEqual([B]);
    expect(plan.remove).toEqual([]);
  });

  it("removes every size when the dish stops coming in sizes, leaving old ones alone", () => {
    const plan = planSizeSync(
      [
        { id: A, label: "Half", on_menu: true },
        { id: B, label: "Full", on_menu: true },
        { id: C, label: "Quarter", on_menu: false },
      ],
      [],
    );
    expect(plan).toEqual({ update: [], insert: [], remove: [A, B] });
  });

  it("ignores an unknown or repeated id and treats the size as new", () => {
    const plan = planSizeSync(
      [{ id: A, label: "Regular", on_menu: true }],
      [
        { id: A, label: "Regular", price_paise: 10000 },
        { id: A, label: "Jumbo", price_paise: 20000 },
        { id: C, label: "Kids", price_paise: 6000 },
      ],
    );
    expect(plan.update.map((u) => u.id)).toEqual([A]);
    expect(plan.insert.map((i) => i.label)).toEqual(["Jumbo", "Kids"]);
    expect(plan.remove).toEqual([]);
  });
});
