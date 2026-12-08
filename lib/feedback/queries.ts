import "server-only";
import type { AppContext } from "@/lib/auth/context";
import { PAGE_SIZE } from "@/lib/list";
import type { FeedbackListPage, FeedbackSummary } from "./types";

export interface FeedbackFilters {
  /** null = every outlet of the business the user can access. */
  outletId: string | null;
  /** IST dates (YYYY-MM-DD); null = open-ended. */
  from: string | null;
  to: string | null;
  lowOnly: boolean;
  page: number;
}

/** Count, average and the spread of stars (feedback_summary checks feedback.view and outlet access). */
export async function loadFeedbackSummary(ctx: AppContext, f: FeedbackFilters): Promise<FeedbackSummary> {
  const { data, error } = await ctx.supabase.rpc("feedback_summary", {
    p_business_id: ctx.business.id,
    p_outlet_id: f.outletId,
    p_from: f.from,
    p_to: f.to,
  });
  if (error) throw new Error("Could not load the ratings. Please try again.");
  const s = data as FeedbackSummary;
  return {
    count: Number(s.count) || 0,
    average: s.average === null ? null : Number(s.average),
    low_count: Number(s.low_count) || 0,
    distribution: {
      "1": Number(s.distribution["1"]) || 0,
      "2": Number(s.distribution["2"]) || 0,
      "3": Number(s.distribution["3"]) || 0,
      "4": Number(s.distribution["4"]) || 0,
      "5": Number(s.distribution["5"]) || 0,
    },
  };
}

/** One page of ratings, newest first. */
export async function loadFeedbackList(ctx: AppContext, f: FeedbackFilters): Promise<FeedbackListPage> {
  const { data, error } = await ctx.supabase.rpc("feedback_list", {
    p_business_id: ctx.business.id,
    p_outlet_id: f.outletId,
    p_from: f.from,
    p_to: f.to,
    p_low_only: f.lowOnly,
    p_limit: PAGE_SIZE,
    p_offset: (f.page - 1) * PAGE_SIZE,
  });
  if (error) throw new Error("Could not load the ratings. Please try again.");
  const page = data as FeedbackListPage;
  return { total: Number(page.total) || 0, rows: page.rows ?? [] };
}
