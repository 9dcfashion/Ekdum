import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { VegMark } from "@/components/restaurant/veg-mark";
import { MobileList, MobileListItem } from "@/components/shared/mobile-list";
import { formatINR, formatQty } from "@/lib/money";
import type { CostSource, FoodCostDish } from "@/lib/recipes/types";
import { isHighFoodCost } from "@/lib/recipes/units";
import { cn } from "@/lib/utils";
import { FoodCostPercent } from "./food-cost-percent";

const SOURCE_HINT: Record<Exclude<CostSource, null>, string> = {
  recipe: "From its recipe",
  main_recipe: "Recipe for every size",
  purchase: "Bought in: purchase price",
  sizes: "From each size",
};

function costHint(d: { cost_source: CostSource; cost_paise: number | null }): string {
  if (d.cost_paise === null || !d.cost_source) return "No recipe yet";
  return SOURCE_HINT[d.cost_source];
}

/**
 * Food cost per dish: a card list on phones, a table with size rows from md up.
 * `link`: open the recipe (menu.manage), the dish (products.view), or nothing.
 */
export function FoodCostTable({ dishes, link }: { dishes: FoodCostDish[]; link: "recipe" | "dish" | null }) {
  const href = (id: string) => (link === "recipe" ? `/app/menu/${id}/recipe` : link === "dish" ? `/app/menu/${id}` : undefined);

  return (
    <>
      <MobileList label="Food cost by dish">
        {dishes.map((d) => (
          <MobileListItem
            key={d.product_id}
            href={href(d.product_id)}
            className={cn(isHighFoodCost(d.food_cost_percent) && "[&>*]:border-red-200")}
            title={
              <span className="flex items-center gap-1.5">
                <VegMark type={d.food_type} />
                <span className="truncate">{d.name}</span>
              </span>
            }
            subtitle={`${formatQty(d.quantity)} sold · ${formatINR(d.sales_paise)}`}
            value={<FoodCostPercent percent={d.food_cost_percent} />}
            valueHint={d.cost_paise !== null ? `cost ${formatINR(d.cost_paise)}` : "no recipe"}
            badges={<DishNotes dish={d} />}
            details={
              d.sizes.length > 0
                ? d.sizes.map((s) => ({
                    label: `${s.label} · ${formatQty(s.quantity)} sold`,
                    value: (
                      <span className="flex items-center gap-2">
                        {s.cost_per_portion_paise !== null ? formatINR(s.cost_per_portion_paise) : "—"}
                        <FoodCostPercent percent={s.food_cost_percent} className="text-xs" />
                      </span>
                    ),
                  }))
                : d.cost_per_portion_paise !== null
                  ? [{ label: "Cost per portion", value: formatINR(d.cost_per_portion_paise) }]
                  : undefined
            }
          />
        ))}
      </MobileList>

      <div className="hidden overflow-x-auto rounded-xl border bg-card md:block">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">Dish</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Sold</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Sales (before GST)</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Cost per portion</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Cost</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Food cost</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {dishes.map((d) => (
              <DishRows key={d.product_id} dish={d} href={href(d.product_id)} />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function DishRows({ dish: d, href }: { dish: FoodCostDish; href: string | undefined }) {
  const high = isHighFoodCost(d.food_cost_percent);
  return (
    <>
      <tr className={cn("hover:bg-muted/40", high && "bg-red-50/60")}>
        <td className="max-w-80 px-3 py-2.5">
          {href ? (
            <Link href={href} className="flex items-center gap-1.5 font-medium hover:underline">
              <VegMark type={d.food_type} />
              <span className="truncate">{d.name}</span>
            </Link>
          ) : (
            <span className="flex items-center gap-1.5 font-medium">
              <VegMark type={d.food_type} />
              <span className="truncate">{d.name}</span>
            </span>
          )}
          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            {costHint(d)}
            <DishNotes dish={d} />
          </span>
        </td>
        <td className="tabular px-3 py-2.5 text-right">{formatQty(d.quantity)}</td>
        <td className="tabular px-3 py-2.5 text-right">{formatINR(d.sales_paise)}</td>
        <td className="tabular px-3 py-2.5 text-right">{d.cost_per_portion_paise !== null ? formatINR(d.cost_per_portion_paise) : "—"}</td>
        <td className="tabular px-3 py-2.5 text-right">{d.cost_paise !== null ? formatINR(d.cost_paise) : "—"}</td>
        <td className="px-3 py-2.5 text-right">
          <FoodCostPercent percent={d.food_cost_percent} />
        </td>
      </tr>
      {d.sizes.map((s) => (
        <tr key={s.product_id} className={cn("text-muted-foreground", isHighFoodCost(s.food_cost_percent) && "bg-red-50/40")}>
          <td className="py-1.5 pr-3 pl-9">
            {s.label}
            <span className="ml-2 text-xs">{costHint(s)}</span>
          </td>
          <td className="tabular px-3 py-1.5 text-right">{formatQty(s.quantity)}</td>
          <td className="tabular px-3 py-1.5 text-right">{formatINR(s.sales_paise)}</td>
          <td className="tabular px-3 py-1.5 text-right">{s.cost_per_portion_paise !== null ? formatINR(s.cost_per_portion_paise) : "—"}</td>
          <td className="tabular px-3 py-1.5 text-right">{s.cost_paise !== null ? formatINR(s.cost_paise) : "—"}</td>
          <td className="px-3 py-1.5 text-right">
            <FoodCostPercent percent={s.food_cost_percent} className="font-medium" />
          </td>
        </tr>
      ))}
    </>
  );
}

function DishNotes({ dish: d }: { dish: FoodCostDish }) {
  if (!d.missing_prices && !d.partly_costed) return null;
  return (
    <span className="inline-flex items-center gap-1 text-xs text-amber-700">
      <AlertTriangle className="size-3.5" aria-hidden />
      {d.partly_costed ? "Some sizes have no recipe" : "Some items have no purchase price"}
    </span>
  );
}
