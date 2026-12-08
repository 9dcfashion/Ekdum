import type { FoodType } from "@/lib/restaurant/types";

/**
 * Shapes returned by the `menu_insights` RPC
 * (supabase/migrations/20261208001000_menu_insights.sql).
 * Money is integer paise; quantities and per-day figures are plain numbers.
 * Every cost and margin is null when the caller lacks products.view_cost.
 */

/** Where the menu puts a dish, against the menu's averages. */
export type InsightClass = "star" | "profitable_slow" | "popular_low_profit" | "neither" | "unknown";

/** recipe: from a recipe (its own or the main dish's); purchase: bought in; mixed: sizes differ. */
export type InsightCostSource = "recipe" | "purchase" | "mixed" | null;

export interface InsightSize {
  product_id: string;
  label: string;
  quantity: number;
  sales_paise: number;
  avg_price_paise: number;
  cost_per_portion_paise: number | null;
  margin_percent: number | null;
}

export interface InsightDish {
  /** The main dish (sizes are grouped under it). */
  product_id: string;
  name: string;
  food_type: FoodType | null;
  quantity: number;
  /** Portions sold per day of the period. */
  per_day: number;
  /** Before GST, after discounts. */
  sales_paise: number;
  avg_price_paise: number;
  cost_per_portion_paise: number | null;
  cost_source: InsightCostSource;
  /** (average price − cost per portion) ÷ average price, one decimal. */
  margin_percent: number | null;
  /** Some sizes have a cost and some do not: the margin covers the costed ones. */
  partly_costed: boolean;
  /** The recipe uses items with no purchase price (counted as ₹0). */
  missing_prices: boolean;
  /** The dish (or one of its sizes) has a recipe, priced or not. */
  has_recipe: boolean;
  /** Sells at least as many a day as the average dish. */
  popular: boolean;
  /** Margin at least the average margin; null when the margin is unknown. */
  high_margin: boolean | null;
  class: InsightClass;
  sizes: InsightSize[];
}

export interface InsightTotals {
  dishes: number;
  quantity: number;
  per_day: number;
  sales_paise: number;
  costed_sales_paise: number | null;
  cost_paise: number | null;
  margin_percent: number | null;
  dishes_with_cost: number;
  dishes_without_cost: number;
  dishes_missing_prices: number;
}

export interface InsightAverages {
  /** Average portions per day of the dishes sold. */
  per_day: number | null;
  /** Average margin of the dishes with a known margin. */
  margin_percent: number | null;
}

export type InsightGroupCounts = Record<InsightClass, number>;

export interface MenuInsightsReport {
  from: string;
  to: string;
  outlet_id: string | null;
  /** Days the outlets were selling in the period (from their first bill, up to today). */
  days: number;
  can_view_cost: boolean;
  dishes: InsightDish[];
  totals: InsightTotals;
  averages: InsightAverages;
  groups: InsightGroupCounts;
}
