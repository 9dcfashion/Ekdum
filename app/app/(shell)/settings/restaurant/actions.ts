"use server";

import { randomInt } from "node:crypto";
import { revalidatePath } from "next/cache";
import { ActionError, runAction, unwrap } from "@/lib/actions";
import type { AppContext } from "@/lib/auth/context";
import { rateLimit } from "@/lib/rate-limit";
import { ACTIVE_ORDER_STATUSES } from "@/lib/restaurant/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { slugCandidates, slugWithSuffix } from "@/lib/tables/slug";
import {
  outletKindSchema,
  restaurantSettingsSchema,
  slugCheckSchema,
  slugSuggestSchema,
} from "@/lib/validation/restaurant-settings";

/**
 * Restaurant settings of an outlet (docs/RESTAURANTS.md §2.1, `outlets`).
 * Changing an outlet needs `settings.manage`, like the rest of the outlet.
 */

const SETTINGS = { perm: "settings.manage" } as const;
const SLUG_TAKEN = "This web address is taken. Try another one.";

interface OutletInfo {
  id: string;
  name: string;
  city: string | null;
  kind: string;
  is_active: boolean;
}

/** The shell (nav, "New order" button), the POS, order screens and the public menu all read these columns. */
function refreshAll() {
  revalidatePath("/app", "layout");
}

async function loadOutlet(ctx: AppContext, outletId: string): Promise<OutletInfo> {
  const { data } = await ctx.supabase
    .from("outlets")
    .select("id, name, city, kind, is_active")
    .eq("id", outletId)
    .eq("business_id", ctx.business.id)
    .maybeSingle();
  if (!data) throw new ActionError("This outlet was not found, or you don't have access to it.");
  return data as OutletInfo;
}

async function slowDown(ctx: AppContext) {
  if (!(await rateLimit(`settings:slug:${ctx.user.id}`, 60, 60))) {
    throw new ActionError("Too many checks in a minute. Wait a little and try again.");
  }
}

/**
 * Which of `slugs` another outlet (of any business) already uses. Web addresses are
 * unique across Sethly, and RLS only shows this business's outlets, so this reads
 * with the service role, one column, exact matches only. Null when it cannot check.
 */
async function slugsTakenElsewhere(slugs: string[], outletId: string): Promise<Set<string> | null> {
  try {
    const { data, error } = await createAdminClient().from("outlets").select("id, public_slug").in("public_slug", slugs).limit(50);
    if (error) return null;
    return new Set(
      ((data ?? []) as Array<{ id: string; public_slug: string | null }>)
        .filter((row) => row.id !== outletId && row.public_slug)
        .map((row) => row.public_slug as string),
    );
  } catch {
    return null;
  }
}

/**
 * A new restaurant needs somewhere to send its tickets. When the business has no
 * kitchen station at all, add "Kitchen". Needs `menu.manage` (stations belong to the
 * menu); never fails the outlet change.
 */
async function ensureKitchenStation(ctx: AppContext): Promise<boolean> {
  if (!ctx.can("menu.manage")) return false;
  const { count, error } = await ctx.supabase
    .from("kitchen_stations")
    .select("id", { count: "exact", head: true })
    .eq("business_id", ctx.business.id);
  if (error || (count ?? 0) > 0) return false;
  const { error: insertError } = await ctx.supabase
    .from("kitchen_stations")
    .insert({ business_id: ctx.business.id, name: "Kitchen", sort_order: 10, created_by: ctx.user.id });
  return !insertError;
}

/** Turn restaurant mode on for an outlet (or back to a shop). */
export async function setOutletKindAction(input: unknown) {
  return runAction(outletKindSchema, input, SETTINGS, async ({ outlet_id, kind }, ctx) => {
    const outlet = await loadOutlet(ctx, outlet_id);
    if (!outlet.is_active) throw new ActionError("This outlet is switched off. Switch it on under Outlets first.");
    if (outlet.kind === kind) return { stationCreated: false };

    if (kind === "shop") {
      // Running orders would be stranded: the order screens are only shown on restaurant outlets.
      const { count } = await ctx.supabase
        .from("orders")
        .select("id", { count: "exact", head: true })
        .eq("business_id", ctx.business.id)
        .eq("outlet_id", outlet_id)
        .in("status", [...ACTIVE_ORDER_STATUSES]);
      if (count) {
        throw new ActionError(
          `${outlet.name} still has ${count} running ${count === 1 ? "order" : "orders"}. Settle or cancel ${count === 1 ? "it" : "them"} before switching to a shop.`,
        );
      }
    }

    unwrap(await ctx.supabase.from("outlets").update({ kind }).eq("id", outlet_id).eq("business_id", ctx.business.id));
    const stationCreated = kind === "restaurant" ? await ensureKitchenStation(ctx) : false;
    refreshAll();
    return { stationCreated };
  });
}

/** Save the restaurant settings of one outlet. */
export async function saveRestaurantSettingsAction(input: unknown) {
  return runAction(restaurantSettingsSchema, input, SETTINGS, async ({ outlet_id, ...fields }, ctx) => {
    const outlet = await loadOutlet(ctx, outlet_id);
    if (outlet.kind !== "restaurant") throw new ActionError("Turn on restaurant mode for this outlet first.");

    const { error } = await ctx.supabase.from("outlets").update(fields).eq("id", outlet_id).eq("business_id", ctx.business.id);
    if (error) {
      if (error.code === "23505" && /public_slug/.test(`${error.message ?? ""} ${error.details ?? ""}`)) {
        throw new ActionError(SLUG_TAKEN, { public_slug: [SLUG_TAKEN] });
      }
      unwrap({ data: null, error });
    }
    refreshAll();
  });
}

/** Is this web address free? `available` is null when it could not be checked (saving still checks). */
export async function checkSlugAction(input: unknown) {
  return runAction(slugCheckSchema, input, SETTINGS, async ({ outlet_id, slug }, ctx) => {
    await loadOutlet(ctx, outlet_id);
    await slowDown(ctx);
    const taken = await slugsTakenElsewhere([slug], outlet_id);
    return { slug, available: taken ? !taken.has(slug) : null };
  });
}

/** A free web address made from the business and outlet names (and the city when needed). */
export async function suggestSlugAction(input: unknown) {
  return runAction(slugSuggestSchema, input, SETTINGS, async ({ outlet_id }, ctx) => {
    const outlet = await loadOutlet(ctx, outlet_id);
    await slowDown(ctx);
    const candidates = slugCandidates({
      businessName: ctx.business.trade_name || ctx.business.legal_name,
      outletName: outlet.name,
      city: outlet.city,
    });
    const taken = await slugsTakenElsewhere(candidates, outlet_id);
    if (!taken) return { slug: candidates[0], checked: false };
    const free = candidates.find((s) => !taken.has(s));
    if (free) return { slug: free, checked: true };
    // Every likely address is used: add a random number and let the save confirm it.
    return { slug: slugWithSuffix(candidates[0], randomInt(10, 1000)), checked: false };
  });
}
