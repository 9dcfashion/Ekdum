import "server-only";
import type { AppContext } from "@/lib/auth/context";
import type { MenuInsightsReport } from "./types";

type Ctx = Pick<AppContext, "supabase" | "business">;

export class InsightsLoadError extends Error {
  constructor() {
    super("Could not work out what's selling. Please refresh the page.");
    this.name = "InsightsLoadError";
  }
}

/**
 * Menu insights for IST dates from..to at one outlet, or every outlet the user
 * can see (outletId null). The RPC checks reports.view and outlet access, and
 * leaves costs and margins out without products.view_cost.
 */
export async function loadMenuInsights(ctx: Ctx, opts: { from: string; to: string; outletId: string | null }): Promise<MenuInsightsReport> {
  const { data, error } = await ctx.supabase.rpc("menu_insights", {
    p_business_id: ctx.business.id,
    p_outlet_id: opts.outletId,
    p_from: opts.from,
    p_to: opts.to,
  });
  if (error || !data) throw new InsightsLoadError();
  const report = data as MenuInsightsReport;
  return { ...report, dishes: report.dishes ?? [] };
}
