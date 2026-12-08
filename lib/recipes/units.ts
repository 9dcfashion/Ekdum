import { Decimal } from "@/lib/money";

/**
 * Pure helpers for recipes and food cost. They mirror the database
 * (`recipe_unit_factor`, `food_cost_report` in 20261208000900_recipes.sql), so
 * the recipe screen shows the same cost the report will.
 *
 * A recipe line is written in the ingredient's own stock unit, or in grams /
 * millilitres for an item counted in kg / litres. Purchase prices are per stock
 * unit (₹ per kg, ₹ per litre, ₹ per piece).
 */

/** Units offered when a new ingredient is created from the recipe screen. */
export const INGREDIENT_UNITS = ["KGS", "GMS", "LTR", "MLT", "PCS"] as const;
export type IngredientUnit = (typeof INGREDIENT_UNITS)[number];

export const INGREDIENT_UNIT_LABELS: Record<IngredientUnit, string> = {
  KGS: "Kilograms (kg)",
  GMS: "Grams (g)",
  LTR: "Litres (L)",
  MLT: "Millilitres (ml)",
  PCS: "Pieces (pcs)",
};

const UNIT_SHORT: Record<string, string> = {
  KGS: "kg",
  GMS: "g",
  LTR: "L",
  MLT: "ml",
  PCS: "pcs",
  NOS: "nos",
  PAC: "packs",
  BTL: "bottles",
  BOX: "boxes",
  DOZ: "dozen",
};

/** "kg", "ml", "pcs" … for a unit code; unknown codes are shown in lower case. */
export function unitShort(code: string | null | undefined): string {
  if (!code) return "";
  return UNIT_SHORT[code] ?? code.toLowerCase();
}

/** Units a recipe may use for an ingredient counted in `stockUnit`, the handier one first. */
export function recipeUnitsFor(stockUnit: string): string[] {
  if (stockUnit === "KGS") return ["GMS", "KGS"];
  if (stockUnit === "LTR") return ["MLT", "LTR"];
  return [stockUnit];
}

/** The unit a new recipe line starts with: grams for kg items, ml for litre items. */
export function defaultRecipeUnit(stockUnit: string): string {
  return recipeUnitsFor(stockUnit)[0];
}

/** How many stock units one recipe unit is (GMS → KGS = 0.001). Null when they do not convert. */
export function unitFactor(recipeUnit: string, stockUnit: string): Decimal | null {
  if (recipeUnit === stockUnit) return new Decimal(1);
  if ((recipeUnit === "GMS" && stockUnit === "KGS") || (recipeUnit === "MLT" && stockUnit === "LTR")) return new Decimal("0.001");
  if ((recipeUnit === "KGS" && stockUnit === "GMS") || (recipeUnit === "LTR" && stockUnit === "MLT")) return new Decimal(1000);
  return null;
}

const RECIPE_QTY = /^\d{1,6}(\.\d{1,4})?$/;

/** A recipe quantity the database accepts: more than 0, at most 100000, up to 4 decimals. */
export function isRecipeQuantity(value: string): boolean {
  const s = value.trim();
  if (!RECIPE_QTY.test(s)) return false;
  const n = Number(s);
  return n > 0 && n <= 100000;
}

/** The quantity in the ingredient's stock unit, or null when it cannot be converted. */
export function toStockQuantity(quantity: string, unit: string, stockUnit: string): Decimal | null {
  const factor = unitFactor(unit, stockUnit);
  if (!factor) return null;
  try {
    return new Decimal(quantity.trim()).times(factor);
  } catch {
    return null;
  }
}

/** Cost of one recipe line in paise (unrounded), or null when the price or unit is unknown. */
export function lineCost(quantity: string, unit: string, stockUnit: string, pricePaise: number | null): Decimal | null {
  if (pricePaise === null || !isRecipeQuantity(quantity)) return null;
  const qty = toStockQuantity(quantity, unit, stockUnit);
  return qty ? qty.times(pricePaise) : null;
}

export interface CostLine {
  quantity: string;
  unit_code: string;
  stock_unit: string;
  /** Purchase price per stock unit; null when none is known. */
  price_paise: number | null;
}

/**
 * Cost of one portion in paise. Lines without a purchase price (or with a ₹0
 * one) count as ₹0 and set `missing`, like the food cost report.
 */
export function portionCost(lines: readonly CostLine[]): { paise: number; missing: boolean } {
  let total = new Decimal(0);
  let missing = false;
  for (const l of lines) {
    const cost = lineCost(l.quantity, l.unit_code, l.stock_unit, l.price_paise);
    if (cost === null || !l.price_paise) missing = true;
    if (cost) total = total.plus(cost);
  }
  return { paise: total.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber(), missing };
}

/** Selling price before GST (what the food cost report calls sales). */
export function netPricePaise(pricePaise: number, includesTax: boolean, gstRate: number): number {
  if (!includesTax || !gstRate) return pricePaise;
  return new Decimal(pricePaise).times(100).dividedBy(new Decimal(100).plus(gstRate)).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

/** Food cost as a % of the price before GST, 1 decimal. Null when there is no price. */
export function foodCostPercent(costPaise: number, netPaise: number): number | null {
  if (!(netPaise > 0)) return null;
  return new Decimal(costPaise).times(100).dividedBy(netPaise).toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toNumber();
}

/** Above this, a dish is shown in red: most cafés aim for 25–35 %. */
export const HIGH_FOOD_COST_PERCENT = 35;

export function isHighFoodCost(percent: number | null | undefined): boolean {
  return percent !== null && percent !== undefined && percent > HIGH_FOOD_COST_PERCENT;
}

/** "32.5%" (or "—" when unknown). */
export function formatPercent(percent: number | null | undefined): string {
  if (percent === null || percent === undefined || !Number.isFinite(percent)) return "—";
  return `${new Decimal(percent).toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toString()}%`;
}

/** "200 ml", "1.5 kg", "2 pcs". */
export function formatRecipeQty(quantity: string | number, unit: string): string {
  let text: string;
  try {
    text = new Decimal(String(quantity)).toString();
  } catch {
    text = String(quantity);
  }
  return `${text} ${unitShort(unit)}`.trim();
}
