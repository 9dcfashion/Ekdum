"use server";

import { refresh } from "next/cache";
import type { ActionResult } from "@/lib/actions";
import { rateLimit, rateLimitByIp } from "@/lib/rate-limit";
import type { OrderStatus } from "@/lib/restaurant/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { publicOrderError } from "./rules";
import { orderTokenSchema, placeOrderSchema } from "./schema";
import type { PlacedOrder, PlaceOrderInput } from "./types";

/**
 * PUBLIC actions: a guest orders from the table QR or the web menu, and says "I have paid".
 * No session (runAction needs one), so each one validates strictly, rate-limits and calls a
 * service-role-only SQL function that finds the menu, table or order by its public key itself
 * and prices every dish from the menu.
 */

/** Orders per IP per minute (docs: `order:public`), and per menu per minute across every IP. */
const ORDER_LIMIT_PER_IP = { bucket: "order:public", limit: 10, windowSeconds: 60 } as const;
const ORDER_LIMIT_PER_MENU = { limit: 60, windowSeconds: 60 } as const;
const CLAIM_LIMIT_PER_IP = { bucket: "order:claim", limit: 10, windowSeconds: 60 } as const;

const BUSY = "Too many orders in a short while. Please wait a minute and try again, or ask the staff.";

export async function placePublicOrderAction(input: unknown): Promise<ActionResult<PlacedOrder>> {
  const parsed = placeOrderSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path.join(".") || "order";
    return { ok: false, error: issue?.message ?? "Please check your order.", fieldErrors: { [field]: [issue?.message ?? ""] } };
  }
  const p: PlaceOrderInput = parsed.data;

  if (!(await rateLimitByIp(ORDER_LIMIT_PER_IP.bucket, ORDER_LIMIT_PER_IP.limit, ORDER_LIMIT_PER_IP.windowSeconds))) {
    return { ok: false, error: BUSY };
  }
  if (!(await rateLimit(`order:menu:${p.slug}`, ORDER_LIMIT_PER_MENU.limit, ORDER_LIMIT_PER_MENU.windowSeconds))) {
    return { ok: false, error: BUSY };
  }

  try {
    const { data, error } = await createAdminClient().rpc("place_public_order", { p });
    if (error) {
      if (!error.hint) console.error("[public-order] place failed:", error.code ?? "", error.message);
      return { ok: false, error: publicOrderError(error), fieldErrors: error.hint ? { hint: [error.hint] } : undefined };
    }
    const r = data as { order_token?: unknown; order_no?: unknown; status?: unknown } | null;
    if (!r || typeof r.order_token !== "string" || typeof r.order_no !== "number") {
      console.error("[public-order] place returned an unexpected answer");
      return { ok: false, error: publicOrderError(null) };
    }
    return { ok: true, data: { token: r.order_token, orderNo: r.order_no, status: r.status as OrderStatus } };
  } catch (error) {
    console.error("[public-order] place failed:", error instanceof Error ? error.message : "unknown error");
    return { ok: false, error: publicOrderError(null) };
  }
}

/** The guest tapped "I have paid": recorded once; the staff confirm when they settle the order. */
export async function claimUpiPaymentAction(input: unknown): Promise<ActionResult<{ claimedAt: string }>> {
  const parsed = orderTokenSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "This order is not available." };
  if (!(await rateLimitByIp(CLAIM_LIMIT_PER_IP.bucket, CLAIM_LIMIT_PER_IP.limit, CLAIM_LIMIT_PER_IP.windowSeconds))) {
    return { ok: false, error: "Too many tries. Please wait a minute and try again." };
  }
  const fallback = "Could not send that. Please try again, or tell the staff you have paid.";
  try {
    const { data, error } = await createAdminClient().rpc("claim_upi_payment", { p_token: parsed.data.token });
    if (error) {
      if (!error.hint) console.error("[public-order] claim failed:", error.code ?? "", error.message);
      return { ok: false, error: publicOrderError(error, fallback) };
    }
    const at = (data as { payment_claimed_at?: unknown } | null)?.payment_claimed_at;
    // The order page shows the new state at once.
    refresh();
    return { ok: true, data: { claimedAt: typeof at === "string" ? at : new Date().toISOString() } };
  } catch (error) {
    console.error("[public-order] claim failed:", error instanceof Error ? error.message : "unknown error");
    return { ok: false, error: fallback };
  }
}
