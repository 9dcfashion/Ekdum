"use server";

import { revalidatePath } from "next/cache";
import { ActionError, runAction, unwrap, type ActionResult } from "@/lib/actions";
import { ilikeTerm } from "@/lib/list";
import { loadStockAt } from "./queries";
import { cancelTransferSchema, postTransferSchema, transferProductSearchSchema, transferStockSchema } from "./schema";
import type { TransferProductOption } from "./types";

/**
 * Stock transfer actions. Each one validates with the shared Zod schema and
 * checks the permission, then calls the security-definer function as the
 * signed-in user; the function checks inventory.adjust and access to BOTH
 * outlets again, applies the negative-stock rule and writes the audit log.
 */

/** The transfer pages and every stock page (levels and ledgers changed). */
function refresh() {
  revalidatePath("/app/transfers", "layout");
  revalidatePath("/app/inventory", "layout");
}

function outletError(field: "from_outlet_id" | "to_outlet_id"): ActionError {
  const message = "Choose an outlet you have access to";
  return new ActionError(message, { [field]: [message] });
}

/** Move stock from one outlet to another. Safe to retry with the same client_uuid. */
export async function postTransferAction(input: unknown): Promise<ActionResult<{ id: string; transfer_no: number }>> {
  return runAction(postTransferSchema, input, { perm: "inventory.adjust" }, async (data, ctx) => {
    const mine = new Set(ctx.outlets.map((o) => o.id));
    if (!mine.has(data.from_outlet_id)) throw outletError("from_outlet_id");
    if (!mine.has(data.to_outlet_id)) throw outletError("to_outlet_id");

    const result = unwrap(
      await ctx.supabase.rpc("post_stock_transfer", {
        p: {
          client_uuid: data.client_uuid,
          from_outlet_id: data.from_outlet_id,
          to_outlet_id: data.to_outlet_id,
          note: data.note,
          items: data.items.map((i) => ({ product_id: i.product_id, quantity: i.quantity })),
        },
      }),
    ) as { id: string; transfer_no: number };
    refresh();
    return { id: result.id, transfer_no: Number(result.transfer_no) };
  });
}

/** Cancel a transfer: the stock goes back to the outlet it came from. */
export async function cancelTransferAction(input: unknown): Promise<ActionResult<undefined>> {
  return runAction(cancelTransferSchema, input, { perm: "inventory.adjust" }, async (data, ctx) => {
    unwrap(await ctx.supabase.rpc("cancel_stock_transfer", { p_transfer_id: data.id, p_reason: data.reason }));
    refresh();
    return undefined;
  });
}

/**
 * Stock-tracked products for the transfer form, with their stock at the source.
 * With no search text: what the source outlet has in stock, most recently moved first.
 */
export async function searchTransferProductsAction(input: unknown): Promise<ActionResult<TransferProductOption[]>> {
  return runAction(transferProductSearchSchema, input, { perm: "inventory.adjust" }, async ({ q, outlet_id }, ctx) => {
    if (!ctx.outlets.some((o) => o.id === outlet_id)) throw new ActionError("Choose an outlet you have access to");
    const term = ilikeTerm(q);

    if (!term) {
      const rows = unwrap(
        await ctx.supabase
          .from("stock_levels")
          .select("quantity, product:products!inner(id, name, sku, unit_code, track_inventory, is_active)")
          .eq("business_id", ctx.business.id)
          .eq("outlet_id", outlet_id)
          .gt("quantity", 0)
          .eq("product.track_inventory", true)
          .eq("product.is_active", true)
          .order("updated_at", { ascending: false })
          .limit(12),
      ) as unknown as Array<{ quantity: string | number; product: { id: string; name: string; sku: string | null; unit_code: string } | null }> | null;
      return (rows ?? []).flatMap(({ quantity, product: p }) =>
        p ? [{ id: p.id, name: p.name, sku: p.sku, unit_code: p.unit_code, stock: String(quantity) }] : [],
      );
    }

    const products = unwrap(
      await ctx.supabase
        .from("products")
        .select("id, name, sku, unit_code")
        .eq("business_id", ctx.business.id)
        .eq("track_inventory", true)
        .eq("is_active", true)
        .or(`name.ilike.%${term}%,sku.ilike.%${term}%,barcode.ilike.%${term}%`)
        .order("name")
        .limit(10),
    ) as Array<{ id: string; name: string; sku: string | null; unit_code: string }> | null;
    const list = products ?? [];
    const stock = await loadStockAt(ctx, outlet_id, list.map((p) => p.id));
    return list.map((p) => ({ ...p, stock: stock[p.id] ?? "0" }));
  });
}

/** Stock of the form's products at an outlet, after the source outlet changes. */
export async function transferStockAction(input: unknown): Promise<ActionResult<Record<string, string>>> {
  return runAction(transferStockSchema, input, { perm: "inventory.adjust" }, async ({ outlet_id, product_ids }, ctx) => {
    if (!ctx.outlets.some((o) => o.id === outlet_id)) throw new ActionError("Choose an outlet you have access to");
    return loadStockAt(ctx, outlet_id, [...new Set(product_ids)]);
  });
}
