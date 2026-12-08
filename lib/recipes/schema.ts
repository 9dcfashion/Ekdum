import { z } from "zod";
import { optionalText, quantityRequired, requiredText, rupeesOptional, uuid } from "@/lib/validation/common";
import { INGREDIENT_UNITS, isRecipeQuantity } from "./units";
import { WASTAGE_REASONS } from "./wastage";

/**
 * Zod schemas for recipes and wastage, shared by the forms and the Server
 * Actions. The database functions (save_recipe, log_wastage) check all of this
 * again.
 */

/** The database refuses longer recipes. */
export const RECIPE_MAX_LINES = 50;

const unitCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "Pick a unit");

export const recipeLineSchema = z.object({
  ingredient_id: uuid,
  quantity: z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .refine(isRecipeQuantity, "Enter a quantity greater than zero (up to 4 decimals)"),
  unit_code: unitCode,
});

export const saveRecipeSchema = z
  .object({
    product_id: uuid,
    items: z.array(recipeLineSchema).max(RECIPE_MAX_LINES, `A recipe can have at most ${RECIPE_MAX_LINES} ingredients`),
  })
  .superRefine((v, ctx) => {
    const seen = new Set<string>();
    v.items.forEach((item, i) => {
      if (seen.has(item.ingredient_id)) {
        ctx.addIssue({ code: "custom", path: ["items", i, "ingredient_id"], message: "This ingredient is already in the recipe" });
      }
      seen.add(item.ingredient_id);
    });
  });

export type SaveRecipeInput = z.input<typeof saveRecipeSchema>;

export const createIngredientSchema = z.object({
  name: requiredText("Name", 120),
  unit_code: z.enum(INGREDIENT_UNITS, "Pick a unit"),
  /** Per kg / litre / piece. Saved only for people who may see cost prices. */
  purchase_price: rupeesOptional("Purchase price"),
});

export type CreateIngredientInput = z.input<typeof createIngredientSchema>;

export const logWastageSchema = z
  .object({
    outlet_id: z.uuid("Choose an outlet"),
    product_id: z.uuid("Choose an item"),
    quantity: quantityRequired,
    /** The unit the quantity was typed in (g for an item counted in kg is fine). */
    unit_code: unitCode,
    reason: z.enum(WASTAGE_REASONS, "Pick a reason"),
    note: optionalText(200),
  })
  .superRefine((v, ctx) => {
    if (v.reason === "other" && !v.note) {
      ctx.addIssue({ code: "custom", path: ["note"], message: "Add a note saying what happened" });
    }
  });

export type LogWastageInput = z.input<typeof logWastageSchema>;
