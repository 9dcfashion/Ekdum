import { z } from "zod";
import { MENU_SLUG_PATTERN, TABLE_TOKEN_PATTERN } from "@/lib/public-menu/validate";
import { mobileOptional, optionalText, requiredText, uuid } from "@/lib/validation/common";

/**
 * Strict input checks for the public ordering actions, shared by the browser and
 * the server. The database checks everything again (prices are never taken from here).
 */

/** Dishes (cart lines) in one order request; the database allows the same. */
export const MAX_ORDER_LINES = 30;
/** Of one dish in one line. */
export const MAX_DISH_QUANTITY = 99;
export const MAX_ADD_ONS_PER_DISH = 20;
export const DISH_NOTE_MAX = 200;
export const ORDER_NOTE_MAX = 300;
export const GUEST_NAME_MAX = 100;

/** `orders.public_token`: 64 hex characters (`public.random_token()`). */
export const ORDER_TOKEN_PATTERN = /^[0-9a-f]{64}$/;

export function isOrderToken(value: unknown): value is string {
  return typeof value === "string" && ORDER_TOKEN_PATTERN.test(value);
}

const placeItemSchema = z.object({
  product_id: uuid,
  quantity: z
    .number("Choose how many")
    .int("Choose a whole number")
    .min(1, "Choose at least 1")
    .max(MAX_DISH_QUANTITY, `You can order up to ${MAX_DISH_QUANTITY} of a dish`),
  modifier_ids: z.array(uuid).max(MAX_ADD_ONS_PER_DISH, "Too many add-ons").default([]),
  note: optionalText(DISH_NOTE_MAX),
});

export const placeOrderSchema = z
  .object({
    client_uuid: uuid,
    slug: z.string().regex(MENU_SLUG_PATTERN, "This menu is not available"),
    table_token: z
      .string()
      .regex(TABLE_TOKEN_PATTERN, "This table's QR code is not in use. Please ask the staff.")
      .nullish()
      .transform((v) => v ?? null),
    items: z
      .array(placeItemSchema)
      .min(1, "Add at least one dish")
      .max(MAX_ORDER_LINES, `You can order up to ${MAX_ORDER_LINES} dishes at a time`),
    guest: z.object({
      name: requiredText("Your name", GUEST_NAME_MAX),
      phone: mobileOptional,
      whatsapp_opt_in: z.boolean().default(false),
      marketing_opt_in: z.boolean().default(false),
    }),
    note: optionalText(ORDER_NOTE_MAX),
  })
  .superRefine((v, ctx) => {
    if (!v.table_token && !v.guest.phone) {
      ctx.addIssue({
        code: "custom",
        path: ["guest", "phone"],
        message: "Enter your mobile number, so we can reach you about your order",
      });
    }
  });

export type PlaceOrderFormInput = z.input<typeof placeOrderSchema>;

export const orderTokenSchema = z.object({
  token: z.string().regex(ORDER_TOKEN_PATTERN, "This order is not available"),
});
