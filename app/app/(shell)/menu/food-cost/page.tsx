import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, ChefHat, Trash2 } from "lucide-react";
import { StatCard } from "@/components/parties/stat-card";
import { FoodCostPercent } from "@/components/recipes/food-cost-percent";
import { FoodCostTable } from "@/components/recipes/food-cost-table";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterDate, FilterSelect } from "@/components/shared/list-controls";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { requirePage } from "@/lib/auth/context";
import { formatDate } from "@/lib/dates";
import { param, type SearchParams } from "@/lib/list";
import { formatINR } from "@/lib/money";
import { foodCostPeriod } from "@/lib/recipes/period";
import { loadFoodCost } from "@/lib/recipes/queries";
import { HIGH_FOOD_COST_PERCENT, isHighFoodCost } from "@/lib/recipes/units";

export const metadata = { title: "Food cost" };

const RANGE_OPTIONS = [
  { value: "", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "custom", label: "Pick dates" },
];

export default async function FoodCostPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePage("reports.view");
  // Costs are purchase prices: the report needs both permissions.
  if (!ctx.can("products.view_cost")) redirect("/app/no-access");
  const sp = await searchParams;

  // Bad dates in the address fall back to today; the database allows one year at most.
  const { preset, from, to } = foodCostPeriod(param(sp, "range"), { from: param(sp, "from"), to: param(sp, "to") });
  const outletParam = param(sp, "outlet");
  const outletId = ctx.outlets.some((o) => o.id === outletParam) ? outletParam : null;

  const report = await loadFoodCost(ctx, { from, to, outletId });
  const t = report.totals;
  const high = report.dishes.filter((d) => isHighFoodCost(d.food_cost_percent)).length;
  const period = from === to ? formatDate(from) : `${formatDate(from)} to ${formatDate(to)}`;
  // The recipe page needs menu.manage + products.view; the dish page either of them.
  const dishLink = ctx.can("menu.manage") && ctx.can("products.view") ? "recipe" : ctx.can(["products.view", "menu.manage"]) ? "dish" : null;

  return (
    <>
      <PageHeader
        title="Food cost"
        backHref={dishLink ? "/app/menu" : undefined}
        description="What your dishes cost to make, from their recipes and today's purchase prices, against what they sold for."
        actions={
          ctx.can("inventory.view") ? (
            <Button variant="outline" asChild>
              <Link href="/app/wastage">
                <Trash2 aria-hidden /> Wastage
              </Link>
            </Button>
          ) : null
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <FilterSelect param="range" label="Period" options={RANGE_OPTIONS} />
        {preset === "custom" ? (
          <>
            <FilterDate param="from" label="From" />
            <FilterDate param="to" label="To" />
          </>
        ) : null}
        {ctx.outlets.length > 1 ? (
          <FilterSelect
            param="outlet"
            label="Outlet"
            options={[{ value: "", label: "All outlets" }, ...ctx.outlets.map((o) => ({ value: o.id, label: o.name }))]}
          />
        ) : null}
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border bg-card px-4 py-3">
          <p className="text-xs text-muted-foreground">Food cost</p>
          <p className="mt-0.5 text-lg">
            <FoodCostPercent percent={t.food_cost_percent} />
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">Aim for {HIGH_FOOD_COST_PERCENT}% or less</p>
        </div>
        <StatCard label="Sales (before GST)" value={formatINR(t.sales_paise)} hint={`${period} · ${t.dishes} dishes`} />
        <StatCard label="Cost of dishes sold" value={formatINR(t.cost_paise)} hint={t.dishes_without_cost ? `${t.dishes_without_cost} without a cost` : undefined} />
        <StatCard
          label="Wastage"
          value={formatINR(t.wastage_paise)}
          hint={t.wastage_count ? `${t.wastage_count} ${t.wastage_count === 1 ? "entry" : "entries"}` : "Nothing logged"}
          tone={t.wastage_paise > 0 ? "warning" : "default"}
        />
      </div>

      {t.dishes_without_cost > 0 || t.dishes_missing_prices > 0 || high > 0 ? (
        <ul className="mb-4 grid gap-1.5 text-sm">
          {high > 0 ? (
            <li className="flex gap-2 text-red-700">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              {high === 1 ? "1 dish costs" : `${high} dishes cost`} over {HIGH_FOOD_COST_PERCENT}% of its price to make. Check the portion or the price.
            </li>
          ) : null}
          {t.dishes_without_cost > 0 ? (
            <li className="flex gap-2 text-amber-700">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t.dishes_without_cost === 1 ? "1 dish has" : `${t.dishes_without_cost} dishes have`} no recipe yet, so{" "}
              {t.dishes_without_cost === 1 ? "its" : "their"} sales are left out of the food cost %.
            </li>
          ) : null}
          {t.dishes_missing_prices > 0 ? (
            <li className="flex gap-2 text-amber-700">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t.dishes_missing_prices === 1 ? "1 dish uses" : `${t.dishes_missing_prices} dishes use`} items with no purchase price. They count as ₹0
              until you record a purchase or set the price.
            </li>
          ) : null}
        </ul>
      ) : null}

      {report.dishes.length === 0 ? (
        <EmptyState
          icon={ChefHat}
          title="No dishes sold in this period"
          description="Food cost shows up here once bills are made. Add recipes to your dishes so each sale knows what it used."
          action={
            dishLink ? (
              <Button variant="outline" asChild>
                <Link href="/app/menu">Go to the menu</Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <FoodCostTable dishes={report.dishes} link={dishLink} />
      )}

      <p className="mt-4 text-xs text-muted-foreground">
        Sales are bill amounts before GST, after discounts. Free dishes and add-ons are not dishes here. Costs use the latest purchase price of
        each item, so they change when prices change.
      </p>
    </>
  );
}
