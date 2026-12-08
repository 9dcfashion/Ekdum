import Link from "next/link";
import { AlertTriangle, Info, PieChart, TrendingUp } from "lucide-react";
import { GroupCards, PopularityCards } from "@/components/insights/group-cards";
import { InsightsChart } from "@/components/insights/insights-chart";
import { InsightsTable } from "@/components/insights/insights-table";
import { StatCard } from "@/components/parties/stat-card";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterSelect } from "@/components/shared/list-controls";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { requirePage } from "@/lib/auth/context";
import { formatDate } from "@/lib/dates";
import { INSIGHT_PRESET_LABELS, chartPoints, costNotice, formatMargin, formatPerDay, groupDishes, insightsPeriod } from "@/lib/insights/menu";
import { loadMenuInsights } from "@/lib/insights/queries";
import { param, type SearchParams } from "@/lib/list";
import { formatINR, formatQty } from "@/lib/money";

export const metadata = { title: "What's selling" };

const RANGE_OPTIONS = [
  { value: "", label: INSIGHT_PRESET_LABELS["30d"] },
  { value: "7d", label: INSIGHT_PRESET_LABELS["7d"] },
  { value: "90d", label: INSIGHT_PRESET_LABELS["90d"] },
];

export default async function MenuInsightsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePage("reports.view");
  const sp = await searchParams;

  const { preset, from, to } = insightsPeriod(param(sp, "range"));
  const outletParam = param(sp, "outlet");
  const outletId = ctx.outlets.some((o) => o.id === outletParam) ? outletParam : null;

  const report = await loadMenuInsights(ctx, { from, to, outletId });
  const t = report.totals;
  const avg = report.averages;
  const showCost = report.can_view_cost;
  const groups = groupDishes(report.dishes);
  const points = showCost ? chartPoints(report.dishes) : [];
  const notice = costNotice(report);
  const period = `${formatDate(report.from)} to ${formatDate(report.to)}`;

  // The dish page needs products.view or menu.manage; the recipe page both.
  const canMenu = ctx.can(["products.view", "menu.manage"]);
  const canRecipe = ctx.can("menu.manage") && ctx.can("products.view");
  const dishHref = (id: string) => (canMenu ? `/app/menu/${id}` : undefined);
  const recipeHref = (id: string) => (canRecipe ? `/app/menu/${id}/recipe` : undefined);

  return (
    <>
      <PageHeader
        title="What's selling"
        backHref={canMenu ? "/app/menu" : undefined}
        description="Which dishes sell, which make money, and what to do about each."
        actions={
          showCost ? (
            <Button variant="outline" asChild>
              <Link href="/app/menu/food-cost">
                <PieChart aria-hidden /> Food cost
              </Link>
            </Button>
          ) : null
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <FilterSelect param="range" label="Period" options={RANGE_OPTIONS} />
        {ctx.outlets.length > 1 ? (
          <FilterSelect
            param="outlet"
            label="Outlet"
            options={[{ value: "", label: "All outlets" }, ...ctx.outlets.map((o) => ({ value: o.id, label: o.name }))]}
          />
        ) : null}
      </div>

      {report.dishes.length === 0 ? (
        <EmptyState
          icon={TrendingUp}
          title="No dishes sold in this period"
          description="Once bills are made, this shows which dishes sell well, which make good money, and what to do about the rest."
          action={
            preset !== "90d" ? (
              <Button variant="outline" asChild>
                <Link href={outletId ? `/app/menu/insights?range=90d&outlet=${outletId}` : "/app/menu/insights?range=90d"}>See the last 90 days</Link>
              </Button>
            ) : canMenu ? (
              <Button variant="outline" asChild>
                <Link href="/app/menu">Go to the menu</Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Dishes sold" value={t.dishes} hint={`${formatQty(t.quantity)} portions`} />
            <StatCard
              label="Portions a day"
              value={formatPerDay(t.per_day)}
              hint={`Average dish ${formatPerDay(avg.per_day)} a day · ${report.days} ${report.days === 1 ? "day" : "days"}`}
            />
            <StatCard label="Sales (before GST)" value={formatINR(t.sales_paise)} hint={period} />
            {showCost ? (
              <StatCard
                label="Margin"
                value={formatMargin(t.margin_percent)}
                hint={avg.margin_percent !== null ? `Average dish ${formatMargin(avg.margin_percent)}` : "No costs yet"}
              />
            ) : (
              <StatCard label="Margin" value="—" hint="Needs permission to see costs" />
            )}
          </div>

          {notice ? <CostNotice notice={notice} withoutCost={t.dishes_without_cost} canMenu={canMenu} /> : null}
          {showCost && t.dishes_missing_prices > 0 ? (
            <p className="mb-4 flex gap-2 text-sm text-amber-700">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t.dishes_missing_prices === 1 ? "1 dish uses" : `${t.dishes_missing_prices} dishes use`} items with no purchase price. They count as ₹0, so the
              margin looks better than it is.
            </p>
          ) : null}

          {points.length > 0 ? (
            <section className="mb-4 hidden rounded-xl border bg-card p-4 md:block" aria-labelledby="insights-chart">
              <h2 id="insights-chart" className="mb-3 font-semibold">
                Every dish on one chart
              </h2>
              <InsightsChart points={points} avgPerDay={avg.per_day} avgMargin={avg.margin_percent} />
            </section>
          ) : null}

          <div className="mb-6">
            {showCost && t.dishes_with_cost > 0 ? (
              <GroupCards groups={groups} dishHref={dishHref} />
            ) : (
              <PopularityCards dishes={report.dishes} dishHref={dishHref} />
            )}
          </div>

          <h2 className="mb-3 font-semibold">Every dish</h2>
          <InsightsTable dishes={report.dishes} showCost={showCost} dishHref={dishHref} recipeHref={recipeHref} />

          <p className="mt-4 text-xs text-muted-foreground">
            Sales are bill amounts before GST, after discounts. Sizes count under their dish. Add-ons, free dishes and the service charge are left
            out. &ldquo;A day&rdquo; counts the days you were billing in this period. Costs use today&apos;s purchase prices, from each dish&apos;s
            recipe or its own purchase price. Groups compare each dish with your menu&apos;s averages.
          </p>
        </>
      )}
    </>
  );
}

function CostNotice({
  notice,
  withoutCost,
  canMenu,
}: {
  notice: "no_permission" | "none_costed" | "some_missing";
  withoutCost: number;
  canMenu: boolean;
}) {
  if (notice === "no_permission") {
    return (
      <div className="mb-4 flex gap-3 rounded-xl border bg-muted/40 px-4 py-3 text-sm">
        <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <p>
          Profit is hidden because your role can&apos;t see purchase prices, so dishes are split only by how well they sell. Ask the owner if you
          need it.
        </p>
      </div>
    );
  }
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-saffron/40 bg-saffron/10 px-4 py-3 text-sm">
      <div className="flex gap-3">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
        <div>
          <p className="font-medium">Add purchase prices or recipes to see profit</p>
          <p className="mt-0.5 text-muted-foreground">
            {notice === "none_costed"
              ? "None of the dishes sold has a cost yet (a recipe with purchase prices, or its own purchase price), so we can't tell which ones make money."
              : `${withoutCost === 1 ? "1 dish has" : `${withoutCost} dishes have`} no cost yet: no recipe, or no purchase prices for what goes in. ${withoutCost === 1 ? "It is" : "They are"} marked "No cost yet" below and left out of the four groups.`}
          </p>
        </div>
      </div>
      {canMenu ? (
        <Button variant="outline" size="sm" className="h-11 sm:h-9" asChild>
          <Link href="/app/menu">Go to the menu</Link>
        </Button>
      ) : null}
    </div>
  );
}
