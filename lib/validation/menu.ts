import { z } from "zod";
import { MAX_SIZES, MIN_SIZES, cleanLabel, sizeKey } from "@/lib/menu/sizes";
import { rupeesToPaise } from "@/lib/money";
import { FOOD_TYPES, type FoodType } from "@/lib/restaurant/types";
import { hsnOptional, percentRequired, requiredText, uuid, uuidOptional } from "./common";

/**
 * Menu manager inputs (docs/RESTAURANTS.md §4, /app/menu). Shared by the forms
 * (as resolvers, with `raw: true`) and the Server Actions in lib/menu/actions.ts,
 * which parse the same rupee strings again.
 */

/** SAC for restaurant service (docs/RESTAURANTS.md §1.10). The owner confirms it with their CA. */
export const RESTAURANT_SAC = "996331";
/** GST on restaurant service outside hotels with high room tariffs. */
export const DEFAULT_DISH_GST = 5;
/** Add-on groups one dish may carry. */
export const MAX_GROUPS_PER_DISH = 20;
/** Add-ons in one group. */
export const MAX_MODIFIERS_PER_GROUP = 50;
/** The most add-ons a group may require or allow. */
export const MAX_SELECT_LIMIT = 20;

const money = z.union([z.string(), z.number()]);

/** Storage path of a photo the browser already uploaded; blank = no photo. */
const imagePath = z
  .string()
  .trim()
  .max(300, "Photo path is too long")
  .nullish()
  .transform((v) => (v ? v : null));

const description = z
  .string()
  .trim()
  .max(300, "Keep the description under 300 characters")
  .nullish()
  .transform((v) => (v ? v.replace(/\s+/g, " ") : null));

// ── Dishes ───────────────────────────────────────────────────────────────────

/** One size row as typed ("Large", "150"). */
const dishSizeInput = z.object({
  /** Set for sizes loaded into the form. */
  id: uuidOptional,
  label: z.string().max(200),
  price: money,
});

export interface DishSize {
  id: string | null;
  label: string;
  price_paise: number;
}

/**
 * A dish: the main products row, plus a size row per size when it "comes in
 * sizes" (then it has no price of its own and is never sold directly).
 */
export const dishSchema = z
  .object({
    /** Present when editing. */
    id: uuidOptional,
    name: requiredText("Dish name", 120).transform((v) => v.replace(/\s+/g, " ")),
    category_id: uuidOptional,
    description,
    /** Required; nullish only so a product joining the menu can start without one. */
    food_type: z.enum(FOOD_TYPES, { message: "Pick veg, non-veg or egg" }).nullish(),
    image_path: imagePath,
    has_sizes: z.boolean(),
    /** Rupees; used when the dish has no sizes. */
    price: money.nullish(),
    sizes: z.array(dishSizeInput).max(MAX_SIZES, `A dish can have at most ${MAX_SIZES} sizes`),
    gst_rate: percentRequired,
    price_includes_tax: z.boolean(),
    hsn_code: hsnOptional,
    station_id: uuidOptional,
    modifier_group_ids: z
      .array(uuid)
      .max(MAX_GROUPS_PER_DISH, `A dish can have at most ${MAX_GROUPS_PER_DISH} add-on groups`),
    is_active: z.boolean(),
    track_inventory: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (!v.food_type) ctx.addIssue({ code: "custom", path: ["food_type"], message: "Pick veg, non-veg or egg" });
    if (!v.has_sizes) {
      const paise = rupeesToPaise(v.price ?? "");
      if (paise === null || paise < 0) ctx.addIssue({ code: "custom", path: ["price"], message: "Enter the price" });
      return;
    }
    if (v.sizes.length < MIN_SIZES) {
      ctx.addIssue({ code: "custom", path: ["sizes"], message: `Add at least ${MIN_SIZES} sizes, or switch off "Comes in sizes"` });
    }
    const seen = new Map<string, number>();
    v.sizes.forEach((s, i) => {
      const label = cleanLabel(s.label);
      if (!label) ctx.addIssue({ code: "custom", path: ["sizes", i, "label"], message: "Name the size" });
      else if (label.length > 40) ctx.addIssue({ code: "custom", path: ["sizes", i, "label"], message: "Keep the size name under 40 characters" });
      else if (seen.has(sizeKey(label))) ctx.addIssue({ code: "custom", path: ["sizes", i, "label"], message: "This size is already listed" });
      else seen.set(sizeKey(label), i);
      const paise = rupeesToPaise(s.price);
      if (paise === null || paise < 0) ctx.addIssue({ code: "custom", path: ["sizes", i, "price"], message: "Enter the price" });
    });
  })
  .transform((v) => {
    const sizes: DishSize[] = v.has_sizes
      ? v.sizes.map((s) => ({ id: s.id, label: cleanLabel(s.label), price_paise: rupeesToPaise(s.price) ?? 0 }))
      : [];
    return {
      ...v,
      food_type: v.food_type as FoodType,
      price_paise: v.has_sizes ? null : (rupeesToPaise(v.price ?? "") ?? 0),
      sizes,
      modifier_group_ids: [...new Set(v.modifier_group_ids)],
    };
  });

export type DishFormInput = z.input<typeof dishSchema>;
export type DishData = z.output<typeof dishSchema>;

/** A category made from the dish editor ("Hot drinks"). */
export const menuCategorySchema = z.object({
  name: requiredText("Category name", 100).transform((v) => v.replace(/\s+/g, " ")),
  parent_id: uuidOptional,
});

export type MenuCategoryInput = z.input<typeof menuCategorySchema>;

// ── Shared ───────────────────────────────────────────────────────────────────

export const menuIdSchema = z.object({ id: uuid });

/** Move a category, dish, add-on group or station one place up or down. */
export const menuMoveSchema = z.object({
  id: uuid,
  direction: z.enum(["up", "down"]),
});

// ── Kitchen stations ─────────────────────────────────────────────────────────

export const stationSchema = z.object({
  id: uuidOptional,
  name: requiredText("Station name", 40).transform((v) => v.replace(/\s+/g, " ")),
  is_active: z.boolean(),
});

export type StationInput = z.input<typeof stationSchema>;

// ── Add-on groups ────────────────────────────────────────────────────────────

/** A whole number from a form select or input, within bounds. */
const count = (message: string, min: number, max: number) =>
  z.union([z.string(), z.number()]).transform((v, ctx) => {
    const n = Number(v);
    if (String(v).trim() === "" || !Number.isInteger(n) || n < min || n > max) {
      ctx.addIssue({ code: "custom", message });
      return z.NEVER;
    }
    return n;
  });

/** Blank or "none" = no upper limit. */
const maxSelect = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((v, ctx) => {
    if (v === null || v === undefined || String(v).trim() === "" || v === "none") return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > MAX_SELECT_LIMIT) {
      ctx.addIssue({ code: "custom", message: `Pick a number from 1 to ${MAX_SELECT_LIMIT}, or no limit` });
      return z.NEVER;
    }
    return n;
  });

/** An add-on price in rupees; blank = free. */
const addOnPrice = money.nullish().transform((v, ctx) => {
  if (v === null || v === undefined || String(v).trim() === "") return 0;
  const paise = rupeesToPaise(v);
  if (paise === null || paise < 0) {
    ctx.addIssue({ code: "custom", message: "Enter a valid price, or leave it blank for free" });
    return z.NEVER;
  }
  return paise;
});

export const modifierSchema = z.object({
  id: uuidOptional,
  name: requiredText("Add-on name", 60).transform((v) => v.replace(/\s+/g, " ")),
  price: addOnPrice,
  is_active: z.boolean(),
});

export const modifierGroupSchema = z
  .object({
    id: uuidOptional,
    name: requiredText("Group name", 60).transform((v) => v.replace(/\s+/g, " ")),
    min_select: count(`Pick a number from 0 to ${MAX_SELECT_LIMIT}`, 0, MAX_SELECT_LIMIT),
    max_select: maxSelect,
    is_active: z.boolean(),
    modifiers: z
      .array(modifierSchema)
      .min(1, "Add at least one add-on")
      .max(MAX_MODIFIERS_PER_GROUP, `A group can have at most ${MAX_MODIFIERS_PER_GROUP} add-ons`),
  })
  .superRefine((v, ctx) => {
    if (v.max_select !== null && v.max_select < Math.max(v.min_select, 1)) {
      ctx.addIssue({ code: "custom", path: ["max_select"], message: "The most must be at least the fewest guests must pick" });
    }
    const seen = new Set<string>();
    v.modifiers.forEach((m, i) => {
      const key = m.name.toLowerCase();
      if (seen.has(key)) ctx.addIssue({ code: "custom", path: ["modifiers", i, "name"], message: "This add-on is already in the group" });
      seen.add(key);
    });
    const available = v.modifiers.filter((m) => m.is_active).length;
    if (v.is_active && v.min_select > available) {
      ctx.addIssue({
        code: "custom",
        path: ["min_select"],
        message: `Guests must pick ${v.min_select}, but only ${available} add-on${available === 1 ? " is" : "s are"} switched on`,
      });
    }
  });

export type ModifierGroupInput = z.input<typeof modifierGroupSchema>;
export type ModifierGroupData = z.output<typeof modifierGroupSchema>;
