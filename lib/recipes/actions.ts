"use server";

import { revalidatePath } from "next/cache";
import { ActionError, runAction, unwrap, type ActionResult } from "@/lib/actions";
import { createIngredientSchema, logWastageSchema, saveRecipeSchema } from "./schema";
import type { RecipeIngredient } from "./types";
import { wastageStockQuantity } from "./wastage";

/**
 * Recipe and wastage actions. Each one validates with the shared Zod schema and
 * checks the permission, then writes as the signed-in user: save_recipe and
 * log_wastage are security-definer functions that check the permission (and
 * outlet access) again and write the audit log.
 */

/** Replace the recipe of a dish or one of its sizes. An empty list removes it. */
export async function saveRecipeAction(input: unknown): Promise<ActionResult<{ count: number }>> {
  return runAction(saveRecipeSchema, input, { perm: "menu.manage" }, async (data, ctx) => {
    const product = unwrap(
      await ctx.supabase
        .from("products")
        .select("id, variant_of")
        .eq("business_id", ctx.business.id)
        .eq("id", data.product_id)
        .maybeSingle(),
    ) as { id: string; variant_of: string | null } | null;
    if (!product) throw new ActionError("This dish no longer exists");

    const count = unwrap(
      await ctx.supabase.rpc("save_recipe", {
        p_product_id: data.product_id,
        p_items: data.items.map((i) => ({ ingredient_id: i.ingredient_id, quantity: i.quantity, unit_code: i.unit_code })),
      }),
    ) as number;
    revalidatePath(`/app/menu/${product.variant_of ?? product.id}/recipe`);
    revalidatePath("/app/menu/food-cost");
    return { count: Number(count) };
  });
}

/**
 * A new stock item made from the recipe screen: tracked, not on the menu, no
 * GST of its own (purchases carry their own GST). The purchase price is saved
 * only for people who may see cost prices.
 */
export async function createIngredientAction(input: unknown): Promise<ActionResult<RecipeIngredient & { warning: string | null }>> {
  return runAction(createIngredientSchema, input, { perm: "products.manage" }, async (data, ctx) => {
    if (!ctx.can("menu.manage")) throw new ActionError("You don't have permission to do this");

    const same = unwrap(
      await ctx.supabase
        .from("products")
        .select("id, track_inventory, has_variants, is_active")
        .eq("business_id", ctx.business.id)
        .ilike("name", data.name.replace(/[\\%_]/g, (c) => `\\${c}`))
        .limit(5),
    ) as Array<{ id: string; track_inventory: boolean; has_variants: boolean; is_active: boolean }> | null;
    if (same?.length) {
      // Only active stock items are in the list; say what to do about the others.
      const pickable = same.some((p) => p.track_inventory && !p.has_variants && p.is_active);
      const message = pickable
        ? "An item with this name already exists. Pick it from the list."
        : "A product with this name already exists but is not a stock item. Turn on stock tracking for it in Products, or use another name.";
      throw new ActionError(message, { name: [message] });
    }

    const created = unwrap(
      await ctx.supabase
        .from("products")
        .insert({
          business_id: ctx.business.id,
          name: data.name,
          unit_code: data.unit_code,
          track_inventory: true,
          is_menu_item: false,
          gst_rate: 0,
          sale_price_paise: 0,
          price_includes_tax: true,
          is_active: true,
          created_by: ctx.user.id,
        })
        .select("id, name, unit_code")
        .single(),
    ) as { id: string; name: string; unit_code: string };

    let price: number | null = null;
    let warning: string | null = null;
    if (ctx.can("products.view_cost") && data.purchase_price !== null) {
      const { error } = await ctx.supabase.from("product_costs").upsert(
        { product_id: created.id, business_id: ctx.business.id, purchase_price_paise: data.purchase_price, updated_by: ctx.user.id },
        { onConflict: "product_id" },
      );
      if (error) warning = "The item was added, but its purchase price was not saved. Add it on the product page.";
      else price = data.purchase_price;
    }

    revalidatePath("/app/products");
    revalidatePath("/app/inventory");
    return {
      id: created.id,
      name: created.name,
      unit_code: created.unit_code,
      price_paise: price,
      is_active: true,
      track_inventory: true,
      warning,
    };
  });
}

/** Record stock thrown away at an outlet. The quantity may be typed in g / ml for kg / litre items. */
export async function logWastageAction(input: unknown): Promise<ActionResult<{ id: string; quantity: string; unit_code: string }>> {
  return runAction(logWastageSchema, input, { perm: "inventory.adjust" }, async (data, ctx) => {
    if (!ctx.outlets.some((o) => o.id === data.outlet_id)) {
      const message = "Choose an outlet you have access to";
      throw new ActionError(message, { outlet_id: [message] });
    }
    const product = unwrap(
      await ctx.supabase
        .from("products")
        .select("id, unit_code")
        .eq("business_id", ctx.business.id)
        .eq("id", data.product_id)
        .maybeSingle(),
    ) as { id: string; unit_code: string } | null;
    if (!product) {
      const message = "This item no longer exists";
      throw new ActionError(message, { product_id: [message] });
    }
    const quantity = wastageStockQuantity(data.quantity, data.unit_code, product.unit_code);
    if (!quantity) {
      const message = "Enter a bigger quantity (at least 0.001 of the item's unit)";
      throw new ActionError(message, { quantity: [message] });
    }

    const id = unwrap(
      await ctx.supabase.rpc("log_wastage", {
        p_outlet_id: data.outlet_id,
        p_product_id: product.id,
        p_quantity: quantity,
        p_reason: data.reason,
        p_note: data.note,
      }),
    ) as string;
    revalidatePath("/app/wastage");
    revalidatePath("/app/inventory", "layout");
    return { id, quantity, unit_code: product.unit_code };
  });
}
