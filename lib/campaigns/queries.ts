import "server-only";
import type { AppContext } from "@/lib/auth/context";
import type { AdminClient } from "@/lib/supabase/admin";
import { isOptOutToken } from "./text";
import {
  parseAudience,
  parseCampaignList,
  parseFigures,
  parseRecipientPage,
  type CampaignAudience,
  type CampaignFigures,
  type CampaignListPage,
  type CampaignRecipientPage,
  type CampaignRow,
} from "./types";

/**
 * Server loaders for the offer screens. They call the offer RPCs as the
 * signed-in user; each RPC checks `guests.message` and outlet access itself.
 * Guest names come back only for users who may see customers.
 */

type Ctx = Pick<AppContext, "supabase" | "business">;

interface RpcError {
  message?: string;
  code?: string;
  hint?: string | null;
}

const notAllowedOrMissing = (error: RpcError) => error.code === "42501" || error.hint === "not_found";

/** Group sizes and how many said yes, for the whole business (outletId null) or one outlet. */
export async function loadAudience(ctx: Ctx, outletId: string | null): Promise<CampaignAudience> {
  const { data, error } = await ctx.supabase.rpc("campaign_audience", {
    p_business_id: ctx.business.id,
    p_outlet_id: outletId,
  });
  if (error) throw new Error("Could not load your guest groups. Please try again.");
  return parseAudience(data);
}

/** Offers sent, newest first, with their figures. */
export async function loadCampaignList(ctx: Ctx, opts: { page: number; pageSize: number }): Promise<CampaignListPage> {
  const { data, error } = await ctx.supabase.rpc("campaign_list", {
    p_business_id: ctx.business.id,
    p_offset: Math.max(0, (opts.page - 1) * opts.pageSize),
    p_limit: opts.pageSize,
  });
  if (error) throw new Error("Could not load your offers. Please try again.");
  return parseCampaignList(data);
}

export interface CampaignDetail {
  campaign: CampaignRow;
  figures: CampaignFigures;
  outletName: string | null;
  createdByName: string | null;
  cancelledByName: string | null;
}

/** One offer with its figures; null when it is not in this business or the user may not see it. */
export async function loadCampaign(ctx: Ctx, id: string): Promise<CampaignDetail | null> {
  const { data: row, error } = await ctx.supabase
    .from("campaigns")
    .select(
      "id, business_id, outlet_id, name, segment, message, channel, status, recipients_count, skipped_count, created_by, created_at, queued_at, sent_at, cancelled_at, cancelled_by",
    )
    .eq("business_id", ctx.business.id)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("Could not load this offer. Please try again.");
  if (!row) return null;
  const campaign = row as CampaignRow;

  const [stats, outlet, people] = await Promise.all([
    ctx.supabase.rpc("campaign_stats", { p_campaign_id: id }),
    campaign.outlet_id
      ? ctx.supabase.from("outlets").select("name").eq("id", campaign.outlet_id).maybeSingle()
      : Promise.resolve({ data: null }),
    loadNames(ctx, [campaign.created_by, campaign.cancelled_by]),
  ]);
  if (stats.error) {
    if (notAllowedOrMissing(stats.error as RpcError)) return null;
    throw new Error("Could not load this offer's figures. Please try again.");
  }

  return {
    campaign: {
      ...campaign,
      recipients_count: Number(campaign.recipients_count),
      skipped_count: Number(campaign.skipped_count),
    },
    figures: parseFigures(stats.data),
    outletName: (outlet.data as { name: string } | null)?.name ?? null,
    createdByName: campaign.created_by ? (people.get(campaign.created_by) ?? null) : null,
    cancelledByName: campaign.cancelled_by ? (people.get(campaign.cancelled_by) ?? null) : null,
  };
}

/** Who sent / stopped it: created_by points at auth.users, so names come from profiles. */
async function loadNames(ctx: Ctx, ids: Array<string | null>): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const userIds = [...new Set(ids.filter((v): v is string => !!v))];
  if (userIds.length === 0) return names;
  const { data } = await ctx.supabase.from("profiles").select("id, full_name, email").in("id", userIds);
  for (const p of (data ?? []) as Array<{ id: string; full_name: string | null; email: string | null }>) {
    names.set(p.id, p.full_name || p.email || "");
  }
  return names;
}

/** One page of who the offer went to (phones masked). */
export async function loadRecipients(
  ctx: Ctx,
  id: string,
  opts: { page: number; pageSize: number },
): Promise<CampaignRecipientPage> {
  const { data, error } = await ctx.supabase.rpc("campaign_recipient_list", {
    p_campaign_id: id,
    p_offset: Math.max(0, (opts.page - 1) * opts.pageSize),
    p_limit: opts.pageSize,
  });
  if (error) throw new Error("Could not load who got this offer. Please try again.");
  return parseRecipientPage(data);
}

export interface OptOutInfo {
  businessName: string;
  /** The guest has already stopped offers. */
  optedOut: boolean;
}

/** PUBLIC: what the opt-out page shows for a link. Null for an unknown or malformed link. */
export async function loadOptOut(admin: AdminClient, token: string): Promise<OptOutInfo | null> {
  if (!isOptOutToken(token)) return null;
  const { data, error } = await admin.rpc("campaign_unsubscribe_info", { p_token: token });
  if (error) throw new Error("Could not open this link. Please try again.");
  if (!data || typeof data !== "object") return null;
  const r = data as { business_name?: unknown; opted_out?: unknown };
  return {
    businessName: typeof r.business_name === "string" && r.business_name ? r.business_name : "this business",
    optedOut: r.opted_out === true,
  };
}
