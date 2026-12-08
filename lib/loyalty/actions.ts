"use server";

import { revalidatePath } from "next/cache";
import { ActionError, describeDbError, runAction, type ActionResult } from "@/lib/actions";
import {
  adjustPointsSchema,
  attachGuestSchema,
  programmeSchema,
  redeemSchema,
  rewardActiveSchema,
  rewardIdSchema,
  rewardSchema,
  rewardsPanelSchema,
} from "./schema";
import { parseBalance, parseRedeemResult, type LoyaltyBalance, type RedeemResult, type RewardsPanelData } from "./types";

/**
 * Reward points actions. The programme and rewards are written under RLS
 * (loyalty.manage); points move only through the database functions, which
 * check permissions themselves, lock the guest and write the history.
 * Their errors are plain English (raised with a hint), shown as they are.
 */

interface PgError {
  message?: string;
  code?: string;
  details?: string | null;
  hint?: string | null;
}

function refreshRewardsPage() {
  revalidatePath("/app/loyalty");
}

/** Switch reward points on or off and set how many points a bill earns. */
export async function saveProgrammeAction(input: unknown) {
  return runAction(programmeSchema, input, { perm: "loyalty.manage" }, async (data, ctx) => {
    const { error } = await ctx.supabase
      .from("loyalty_programs")
      .upsert({ business_id: ctx.business.id, ...data }, { onConflict: "business_id" });
    if (error) throw new ActionError(describeDbError(error));
    refreshRewardsPage();
    return data;
  });
}

function rewardError(error: PgError): never {
  if (error.code === "23505") throw new ActionError("This dish already has a reward. Change that one instead.");
  throw new ActionError(describeDbError(error));
}

/** Add a reward (a dish guests get free for points) or change one. */
export async function saveRewardAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(rewardSchema, input, { perm: "loyalty.manage" }, async (data, ctx) => {
    const fields = { name: data.name, points: data.points, product_id: data.product_id, is_active: data.is_active };
    if (data.id) {
      const { data: row, error } = await ctx.supabase
        .from("loyalty_rewards")
        .update(fields)
        .eq("id", data.id)
        .eq("business_id", ctx.business.id)
        .select("id")
        .maybeSingle();
      if (error) rewardError(error);
      if (!row) throw new ActionError("Reward not found");
      refreshRewardsPage();
      return { id: data.id };
    }
    const { data: row, error } = await ctx.supabase
      .from("loyalty_rewards")
      .insert({ ...fields, business_id: ctx.business.id, created_by: ctx.user.id })
      .select("id")
      .single();
    if (error) rewardError(error);
    refreshRewardsPage();
    return { id: (row as { id: string }).id };
  });
}

/** Offer a reward to guests again, or stop offering it (its history stays). */
export async function setRewardActiveAction(input: unknown) {
  return runAction(rewardActiveSchema, input, { perm: "loyalty.manage" }, async (data, ctx) => {
    const { data: row, error } = await ctx.supabase
      .from("loyalty_rewards")
      .update({ is_active: data.is_active })
      .eq("id", data.id)
      .eq("business_id", ctx.business.id)
      .select("id")
      .maybeSingle();
    if (error) rewardError(error);
    if (!row) throw new ActionError("Reward not found");
    refreshRewardsPage();
    return { id: data.id, is_active: data.is_active };
  });
}

/** Delete a reward that was never given. A reward guests have used can only be switched off. */
export async function deleteRewardAction(input: unknown) {
  return runAction(rewardIdSchema, input, { perm: "loyalty.manage" }, async (data, ctx) => {
    const { data: row, error } = await ctx.supabase
      .from("loyalty_rewards")
      .delete()
      .eq("id", data.id)
      .eq("business_id", ctx.business.id)
      .select("id")
      .maybeSingle();
    if (error) {
      if (error.code === "23503") {
        throw new ActionError("Guests have had this reward, so it stays in their points history. Switch it off instead.");
      }
      throw new ActionError(describeDbError(error));
    }
    if (!row) throw new ActionError("Reward not found");
    refreshRewardsPage();
    return { id: data.id };
  });
}

/** Add or take away a guest's points by hand, with a reason (audited). */
export async function adjustPointsAction(input: unknown): Promise<ActionResult<{ points: number }>> {
  return runAction(adjustPointsSchema, input, { perm: "loyalty.manage" }, async (data, ctx) => {
    const { data: raw, error } = await ctx.supabase.rpc("adjust_points", {
      p_customer_id: data.customer_id,
      p_delta: data.direction === "add" ? data.points : -data.points,
      p_note: data.note,
    });
    if (error) throw new ActionError(describeDbError(error));
    revalidatePath(`/app/guests/${data.customer_id}`);
    refreshRewardsPage();
    return { points: Number((raw as { points?: unknown } | null)?.points ?? 0) || 0 };
  });
}

/** Give a reward on an order: its dish goes on the bill for free and the points are taken. */
export async function redeemRewardAction(input: unknown): Promise<ActionResult<RedeemResult>> {
  return runAction(redeemSchema, input, { perm: "orders.take" }, async (data, ctx) => {
    const { data: raw, error } = await ctx.supabase.rpc("redeem_reward", {
      p_order_id: data.order_id,
      p_reward_id: data.reward_id,
      p_client_uuid: data.client_uuid ?? null,
    });
    if (error) throw new ActionError(describeDbError(error));
    revalidatePath("/app/orders", "layout");
    revalidatePath("/app/kitchen");
    return parseRedeemResult(raw);
  });
}

/** What the rewards panel shows for an order: the guest, their points and the rewards. */
export async function loadRewardsPanelAction(input: unknown): Promise<ActionResult<RewardsPanelData>> {
  return runAction(rewardsPanelSchema, input, { perm: ["orders.take", "sales.create"] }, async (data, ctx) => {
    const { data: order, error } = await ctx.supabase
      .from("orders")
      .select("id, status, customer_id, customer_phone")
      .eq("id", data.order_id)
      .eq("business_id", ctx.business.id)
      .maybeSingle();
    if (error) throw new ActionError(describeDbError(error));
    if (!order) throw new ActionError("Order not found");
    const o = order as { id: string; status: string; customer_id: string | null; customer_phone: string | null };

    const { data: prog } = await ctx.supabase
      .from("loyalty_programs")
      .select("enabled")
      .eq("business_id", ctx.business.id)
      .maybeSingle();
    const enabled = (prog as { enabled?: boolean } | null)?.enabled === true;
    const base: RewardsPanelData = {
      enabled,
      orderOpen: o.status === "open" || o.status === "billed",
      guest: null,
      unknownPhone: false,
      balance: null,
      canRedeem: ctx.can("orders.take"),
    };
    if (!enabled) return base;

    // The order's guest, or the guest with the phone typed on the order.
    let query = ctx.supabase.from("customers").select("id, name").eq("business_id", ctx.business.id);
    if (o.customer_id) query = query.eq("id", o.customer_id);
    else if (o.customer_phone) query = query.eq("phone", o.customer_phone);
    else return base;
    const { data: guest } = await query.maybeSingle();
    if (!guest) return { ...base, unknownPhone: !o.customer_id && !!o.customer_phone };
    const g = guest as { id: string; name: string };

    const { data: raw, error: balanceError } = await ctx.supabase.rpc("loyalty_balance", { p_customer_id: g.id });
    const balance: LoyaltyBalance | null = balanceError ? null : parseBalance(raw);
    return { ...base, guest: g, balance };
  });
}

/**
 * Put a guest on the order by their mobile number, so their points can be used.
 * Only a guest who is already in the guest list (no new guest is created here).
 */
export async function attachGuestAction(
  input: unknown,
): Promise<ActionResult<{ found: boolean; name: string | null }>> {
  return runAction(attachGuestSchema, input, { perm: "orders.take" }, async (data, ctx) => {
    const { data: guest, error } = await ctx.supabase
      .from("customers")
      .select("id, name")
      .eq("business_id", ctx.business.id)
      .eq("phone", data.phone)
      .maybeSingle();
    if (error) throw new ActionError(describeDbError(error));
    if (!guest) return { found: false, name: null };
    const g = guest as { id: string; name: string };

    const { data: order } = await ctx.supabase
      .from("orders")
      .select("customer_name")
      .eq("id", data.order_id)
      .eq("business_id", ctx.business.id)
      .maybeSingle();
    const patch: Record<string, unknown> = { customer_id: g.id, customer_phone: data.phone };
    if (order && !(order as { customer_name: string | null }).customer_name) patch.customer_name = g.name.slice(0, 100);

    const { error: updateError } = await ctx.supabase.rpc("update_order", { p_order_id: data.order_id, p: patch });
    if (updateError) throw new ActionError(describeDbError(updateError));
    revalidatePath("/app/orders", "layout");
    return { found: true, name: g.name };
  });
}
