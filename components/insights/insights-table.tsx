import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { VegMark } from "@/components/restaurant/veg-mark";
import { MobileList, MobileListItem } from "@/components/shared/mobile-list";
import { UNKNOWN_COLOR, classLabel, formatMargin, formatPerDay, insightGroup } from "@/lib/insights/menu";
import type { InsightDish } from "@/lib/insights/types";
import { formatINR, formatQty } from "@/lib/money";

type Href = (id: string) => string | undefined;

/** Where a dish sits: the group with its chart colour, or popular / slow without costs. */
function GroupTag({ dish: d, showCost }: { dish: InsightDish; showCost: boolean }) {
  const color = !showCost ? undefined : d.class === "unknown" ? UNKNOWN_COLOR : insightGroup(d.class).color;
  const label = showCost ? classLabel(d.class) : d.popular ? "Selling well" : "Slow to sell";
  return (
    <span className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap">
      {color ? <span className="size-2.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden /> : null}
      {label}
    </span>
  );
}

function CostNote({ dish: d, recipeHref }: { dish: InsightDish; recipeHref: Href }) {
  if (d.class === "unknown") {
    const href = recipeHref(d.product_id);
    // A recipe with no purchase prices for what goes in is not costed either.
    return href ? (
      <Link href={href} className="text-xs font-medium underline underline-offset-2 hover:text-foreground">
        {d.has_recipe ? "Add prices for the recipe" : "Add a recipe"}
      </Link>
    ) : null;
  }
  if (!d.missing_prices && !d.partly_costed) return null;
  return (
    <span className="inline-flex items-center gap-1 text-xs text-amber-700">
      <AlertTriangle className="size-3.5" aria-hidden />
      {d.partly_costed ? "Some sizes have no cost" : "Some items have no purchase price"}
    </span>
  );
}

function DishName({ dish: d, href }: { dish: InsightDish; href: string | undefined }) {
  const inner = (
    <>
      <VegMark type={d.food_type} />
      <span className="truncate">{d.name}</span>
    </>
  );
  return href ? (
    <Link href={href} className="flex min-w-0 items-center gap-1.5 font-medium hover:underline">
      {inner}
    </Link>
  ) : (
    <span className="flex min-w-0 items-center gap-1.5 font-medium">{inner}</span>
  );
}

/**
 * Every dish sold in the period, biggest sales first: cards on phones, a table
 * with size rows from md up. Costs and margins only when the user can see them.
 */
export function InsightsTable({
  dishes,
  showCost,
  dishHref,
  recipeHref,
}: {
  dishes: InsightDish[];
  showCost: boolean;
  dishHref: Href;
  recipeHref: Href;
}) {
  return (
    <>
      <MobileList label="Every dish sold">
        {dishes.map((d) => (
          <MobileListItem
            key={d.product_id}
            href={dishHref(d.product_id)}
            title={
              <span className="flex items-center gap-1.5">
                <VegMark type={d.food_type} />
                <span className="truncate">{d.name}</span>
              </span>
            }
            subtitle={`${formatQty(d.quantity)} sold · ${formatPerDay(d.per_day)} a day`}
            value={showCost ? formatMargin(d.margin_percent) : formatINR(d.sales_paise)}
            valueHint={showCost ? (d.margin_percent !== null ? "margin" : "no cost yet") : "before GST"}
            badges={
              <>
                <GroupTag dish={d} showCost={showCost} />
                {showCost && d.class !== "unknown" ? <CostNote dish={d} recipeHref={recipeHref} /> : null}
              </>
            }
            details={[
              ...(showCost ? [{ label: "Sales (before GST)", value: formatINR(d.sales_paise) }] : []),
              { label: "Average price", value: formatINR(d.avg_price_paise) },
              ...(showCost
                ? [{ label: "Cost per portion", value: d.cost_per_portion_paise !== null ? formatINR(d.cost_per_portion_paise) : "—" }]
                : []),
              ...d.sizes.map((s) => ({
                label: `${s.label} · ${formatQty(s.quantity)} sold`,
                value: showCost && s.margin_percent !== null ? `${formatINR(s.avg_price_paise)} · ${formatMargin(s.margin_percent)}` : formatINR(s.avg_price_paise),
              })),
            ]}
          />
        ))}
      </MobileList>

      <div className="hidden overflow-x-auto rounded-xl border bg-card md:block">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">Dish</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Sold</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">A day</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Sales (before GST)</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Average price</th>
              {showCost ? (
                <>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Cost per portion</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Margin</th>
                </>
              ) : null}
              <th scope="col" className="px-3 py-2 font-medium">Group</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {dishes.map((d) => (
              <DishRows key={d.product_id} dish={d} showCost={showCost} href={dishHref(d.product_id)} recipeHref={recipeHref} />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function DishRows({ dish: d, showCost, href, recipeHref }: { dish: InsightDish; showCost: boolean; href: string | undefined; recipeHref: Href }) {
  return (
    <>
      <tr className="hover:bg-muted/40">
        <td className="max-w-72 px-3 py-2.5">
          <DishName dish={d} href={href} />
          {showCost ? (
            <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
              <CostNote dish={d} recipeHref={recipeHref} />
            </span>
          ) : null}
        </td>
        <td className="tabular px-3 py-2.5 text-right">{formatQty(d.quantity)}</td>
        <td className="tabular px-3 py-2.5 text-right">{formatPerDay(d.per_day)}</td>
        <td className="tabular px-3 py-2.5 text-right">{formatINR(d.sales_paise)}</td>
        <td className="tabular px-3 py-2.5 text-right">{formatINR(d.avg_price_paise)}</td>
        {showCost ? (
          <>
            <td className="tabular px-3 py-2.5 text-right">{d.cost_per_portion_paise !== null ? formatINR(d.cost_per_portion_paise) : "—"}</td>
            <td className="tabular px-3 py-2.5 text-right font-medium">{formatMargin(d.margin_percent)}</td>
          </>
        ) : null}
        <td className="px-3 py-2.5">
          <GroupTag dish={d} showCost={showCost} />
        </td>
      </tr>
      {d.sizes.map((s) => (
        <tr key={s.product_id} className="text-muted-foreground">
          <td className="py-1.5 pr-3 pl-9">{s.label}</td>
          <td className="tabular px-3 py-1.5 text-right">{formatQty(s.quantity)}</td>
          <td className="px-3 py-1.5" />
          <td className="tabular px-3 py-1.5 text-right">{formatINR(s.sales_paise)}</td>
          <td className="tabular px-3 py-1.5 text-right">{formatINR(s.avg_price_paise)}</td>
          {showCost ? (
            <>
              <td className="tabular px-3 py-1.5 text-right">{s.cost_per_portion_paise !== null ? formatINR(s.cost_per_portion_paise) : "—"}</td>
              <td className="tabular px-3 py-1.5 text-right">{formatMargin(s.margin_percent)}</td>
            </>
          ) : null}
          <td className="px-3 py-1.5" />
        </tr>
      ))}
    </>
  );
}
