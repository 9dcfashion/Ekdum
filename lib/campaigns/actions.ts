"use server";

import { revalidatePath } from "next/cache";
import { ActionError, describeDbError, runAction, type ActionResult } from "@/lib/actions";
import { absoluteUrl } from "@/lib/env";
import { sendSoon } from "@/lib/notifications/actions";
import { isPublicUrl } from "@/lib/providers/whatsapp";
import { SEND_HINT_MESSAGES } from "./format";
import { campaignIdSchema, sendCampaignSchema } from "./schema";
import { parseSendResult, type SendCampaignResult } from "./types";

/**
 * WhatsApp offer actions. Each validates with the shared Zod schema and checks
 * guests.message, then calls the security-definer function as the signed-in
 * user; the function checks the permission and outlet access again, applies
 * the consent rules and limits, and writes the audit log.
 */

interface PgError {
  message?: string;
  code?: string;
  details?: string | null;
  hint?: string | null;
}

function fail(error: PgError): never {
  const known = error.hint ? SEND_HINT_MESSAGES[error.hint] : undefined;
  throw new ActionError(known ?? describeDbError(error));
}

/**
 * Queue an offer to a guest group, then start sending right after the response.
 * Safe to retry with the same client_uuid (returns the offer already queued).
 */
export async function sendCampaignAction(input: unknown): Promise<ActionResult<SendCampaignResult>> {
  return runAction(sendCampaignSchema, input, { perm: "guests.message" }, async (data, ctx) => {
    if (data.outlet_id && !ctx.outlets.some((o) => o.id === data.outlet_id)) {
      throw new ActionError("Choose an outlet you have access to");
    }
    // The stop link in every message: <app>/u/<token>. A live site must never send
    // a link a guest's phone cannot open (localhost or a private network address),
    // because then the guest has no working way to stop offers.
    const appUrl = absoluteUrl("/").replace(/\/+$/, "");
    if (process.env.NODE_ENV === "production" && !isPublicUrl(appUrl)) {
      throw new ActionError(SEND_HINT_MESSAGES.app_url_invalid);
    }
    const { data: raw, error } = await ctx.supabase.rpc("send_campaign", {
      p: {
        client_uuid: data.client_uuid,
        business_id: ctx.business.id,
        outlet_id: data.outlet_id,
        name: data.name,
        segment: data.segment,
        message: data.message,
        channel: data.also_email ? "whatsapp_email" : "whatsapp",
        app_url: appUrl,
      },
    });
    if (error) fail(error);
    const result = parseSendResult(raw);
    await sendSoon();
    revalidatePath("/app/campaigns", "layout");
    return result;
  });
}

/** Stop an offer that is still going out: messages not picked up yet are withdrawn. */
export async function cancelCampaignAction(input: unknown): Promise<ActionResult<{ withdrawn: number }>> {
  return runAction(campaignIdSchema, input, { perm: "guests.message" }, async (data, ctx) => {
    const { data: raw, error } = await ctx.supabase.rpc("cancel_campaign", { p_campaign_id: data.id });
    if (error) fail(error);
    revalidatePath("/app/campaigns", "layout");
    return { withdrawn: Number((raw as { withdrawn?: unknown } | null)?.withdrawn ?? 0) || 0 };
  });
}
