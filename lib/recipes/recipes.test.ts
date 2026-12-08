import { describe, expect, it } from "vitest";
import { foodCostPeriod, realDate } from "./period";
import { logWastageSchema, saveRecipeSchema } from "./schema";
import {
  defaultRecipeUnit,
  foodCostPercent,
  formatPercent,
  formatRecipeQty,
  isHighFoodCost,
  isRecipeQuantity,
  lineCost,
  netPricePaise,
  portionCost,
  recipeUnitsFor,
  toStockQuantity,
  unitFactor,
  unitShort,
} from "./units";
import { wastageReasonLabel, wastageStockQuantity, wastageValuePaise } from "./wastage";

const ID = "6f1d3c1e-8a2b-4c5d-9e0f-112233445566";
const ID2 = "7a1d3c1e-8a2b-4c5d-9e0f-112233445566";

describe("recipe units", () => {
  it("offers g / ml for kg / litre items and the item's own unit otherwise", () => {
    expect(recipeUnitsFor("KGS")).toEqual(["GMS", "KGS"]);
    expect(recipeUnitsFor("LTR")).toEqual(["MLT", "LTR"]);
    expect(recipeUnitsFor("PCS")).toEqual(["PCS"]);
    expect(defaultRecipeUnit("KGS")).toBe("GMS");
    expect(defaultRecipeUnit("MLT")).toBe("MLT");
  });

  it("converts like the database", () => {
    expect(unitFactor("GMS", "KGS")?.toString()).toBe("0.001");
    expect(unitFactor("MLT", "LTR")?.toString()).toBe("0.001");
    expect(unitFactor("KGS", "GMS")?.toString()).toBe("1000");
    expect(unitFactor("PCS", "PCS")?.toString()).toBe("1");
    expect(unitFactor("GMS", "LTR")).toBeNull();
    expect(toStockQuantity("18", "GMS", "KGS")?.toString()).toBe("0.018");
    expect(toStockQuantity("abc", "GMS", "KGS")).toBeNull();
  });

  it("accepts recipe quantities the database accepts", () => {
    expect(isRecipeQuantity("200")).toBe(true);
    expect(isRecipeQuantity("0.0005")).toBe(true);
    expect(isRecipeQuantity(" 1.5 ")).toBe(true);
    expect(isRecipeQuantity("100000")).toBe(true);
    for (const bad of ["0", "", "-1", "1.23456", "100001", "1e3", "abc"]) expect(isRecipeQuantity(bad), bad).toBe(false);
  });

  it("shows short unit names", () => {
    expect(unitShort("MLT")).toBe("ml");
    expect(unitShort("XYZ")).toBe("xyz");
    expect(formatRecipeQty("200.0000", "MLT")).toBe("200 ml");
    expect(formatRecipeQty("0.25", "LTR")).toBe("0.25 L");
  });
});

describe("portion cost", () => {
  it("adds converted quantities × purchase price (the cold coffee on the landing page)", () => {
    const cost = portionCost([
      { quantity: "200", unit_code: "MLT", stock_unit: "LTR", price_paise: 60_00 },
      { quantity: "18", unit_code: "GMS", stock_unit: "KGS", price_paise: 1000_00 },
      { quantity: "15", unit_code: "MLT", stock_unit: "LTR", price_paise: 200_00 },
      { quantity: "1", unit_code: "PCS", stock_unit: "PCS", price_paise: 3_00 },
    ]);
    expect(cost).toEqual({ paise: 3600, missing: false });
  });

  it("counts a line without a price as ₹0 and flags it", () => {
    expect(
      portionCost([
        { quantity: "100", unit_code: "MLT", stock_unit: "LTR", price_paise: 60_00 },
        { quantity: "5", unit_code: "GMS", stock_unit: "KGS", price_paise: null },
      ]),
    ).toEqual({ paise: 600, missing: true });
    expect(portionCost([{ quantity: "5", unit_code: "GMS", stock_unit: "KGS", price_paise: 0 }])).toEqual({ paise: 0, missing: true });
    expect(portionCost([])).toEqual({ paise: 0, missing: false });
  });

  it("rounds a fraction of a paisa half up", () => {
    // 7 g at ₹450/kg = 315 paise; 0.5 g at ₹450/kg = 22.5 paise → 23.
    expect(lineCost("7", "GMS", "KGS", 450_00)?.toString()).toBe("315");
    expect(portionCost([{ quantity: "0.5", unit_code: "GMS", stock_unit: "KGS", price_paise: 450_00 }]).paise).toBe(23);
    expect(lineCost("7", "GMS", "LTR", 450_00)).toBeNull();
  });
});

describe("food cost %", () => {
  it("compares the cost with the price before GST", () => {
    expect(netPricePaise(140_00, true, 5)).toBe(13333);
    expect(netPricePaise(140_00, false, 5)).toBe(140_00);
    expect(netPricePaise(140_00, true, 0)).toBe(140_00);
    expect(foodCostPercent(3600, 13333)).toBe(27);
    expect(foodCostPercent(3600, 0)).toBeNull();
  });

  it("flags dishes over 35 %", () => {
    expect(isHighFoodCost(35)).toBe(false);
    expect(isHighFoodCost(35.1)).toBe(true);
    expect(isHighFoodCost(null)).toBe(false);
    expect(formatPercent(27)).toBe("27%");
    expect(formatPercent(27.25)).toBe("27.3%");
    expect(formatPercent(null)).toBe("—");
  });
});

describe("wastage", () => {
  it("converts a typed quantity to the stock unit with at most 3 decimals", () => {
    expect(wastageStockQuantity("500", "MLT", "LTR")).toBe("0.5");
    expect(wastageStockQuantity("2", "LTR", "LTR")).toBe("2");
    expect(wastageStockQuantity("1.5", "GMS", "KGS")).toBe("0.002");
    expect(wastageStockQuantity("0.4", "GMS", "KGS")).toBeNull();
    expect(wastageStockQuantity("1", "GMS", "PCS")).toBeNull();
  });

  it("values wastage at the purchase price", () => {
    expect(wastageValuePaise("-0.5", 60_00)).toBe(3000);
    expect(wastageValuePaise(2, 3_00)).toBe(600);
    expect(wastageValuePaise(2, null)).toBeNull();
    expect(wastageReasonLabel("over-prepared")).toBe("Over-prepared");
    expect(wastageReasonLabel("damage")).toBe("damage");
  });
});

describe("schemas", () => {
  it("checks recipe lines and refuses the same ingredient twice", () => {
    const ok = saveRecipeSchema.safeParse({ product_id: ID, items: [{ ingredient_id: ID2, quantity: 200, unit_code: "mlt" }] });
    expect(ok.success && ok.data.items[0]).toEqual({ ingredient_id: ID2, quantity: "200", unit_code: "MLT" });
    expect(saveRecipeSchema.safeParse({ product_id: ID, items: [] }).success).toBe(true);
    const twice = saveRecipeSchema.safeParse({
      product_id: ID,
      items: [
        { ingredient_id: ID2, quantity: "1", unit_code: "PCS" },
        { ingredient_id: ID2, quantity: "2", unit_code: "PCS" },
      ],
    });
    expect(twice.success).toBe(false);
    expect(saveRecipeSchema.safeParse({ product_id: ID, items: [{ ingredient_id: ID2, quantity: "0", unit_code: "PCS" }] }).success).toBe(false);
  });

  it("needs a note for 'other' wastage", () => {
    const base = { outlet_id: ID, product_id: ID2, quantity: "1", unit_code: "LTR" };
    expect(logWastageSchema.safeParse({ ...base, reason: "spilled" }).success).toBe(true);
    expect(logWastageSchema.safeParse({ ...base, reason: "other", note: "  " }).success).toBe(false);
    expect(logWastageSchema.safeParse({ ...base, reason: "other", note: "Dropped" }).success).toBe(true);
    expect(logWastageSchema.safeParse({ ...base, reason: "stolen" }).success).toBe(false);
    expect(logWastageSchema.safeParse({ ...base, reason: "burnt", quantity: "0" }).success).toBe(false);
  });
});

describe("food cost period", () => {
  // 8 Dec 2026, 10:00 IST.
  const now = new Date("2026-12-08T04:30:00Z");

  it("accepts only real calendar dates", () => {
    expect(realDate("2026-02-28")).toBe("2026-02-28");
    expect(realDate("2024-02-29")).toBe("2024-02-29");
    expect(realDate("2026-02-30")).toBeUndefined();
    expect(realDate("2026-13-01")).toBeUndefined();
    expect(realDate("0000-01-01")).toBeUndefined();
    expect(realDate("2026-1-1")).toBeUndefined();
    expect(realDate("")).toBeUndefined();
    expect(realDate(undefined)).toBeUndefined();
  });

  it("uses today unless a known preset is asked for", () => {
    expect(foodCostPeriod("", {}, now)).toEqual({ preset: "today", from: "2026-12-08", to: "2026-12-08" });
    expect(foodCostPeriod("forever", {}, now)).toEqual({ preset: "today", from: "2026-12-08", to: "2026-12-08" });
    expect(foodCostPeriod("7d", {}, now)).toEqual({ preset: "7d", from: "2026-12-02", to: "2026-12-08" });
    expect(foodCostPeriod("yesterday", {}, now)).toEqual({ preset: "yesterday", from: "2026-12-07", to: "2026-12-07" });
  });

  it("never fails on bad custom dates and keeps within a year", () => {
    expect(foodCostPeriod("custom", { from: "2026-13-45", to: "2026-02-30" }, now)).toEqual({
      preset: "custom",
      from: "2026-12-08",
      to: "2026-12-08",
    });
    expect(foodCostPeriod("custom", { from: "2026-12-01", to: "2026-11-01" }, now)).toMatchObject({ from: "2026-11-01", to: "2026-12-01" });
    expect(foodCostPeriod("custom", { from: "2020-01-01", to: "2026-12-08" }, now)).toMatchObject({ from: "2025-12-07", to: "2026-12-08" });
  });
});
