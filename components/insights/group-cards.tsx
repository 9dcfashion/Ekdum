import Link from "next/link";
import { VegMark } from "@/components/restaurant/veg-mark";
import { INSIGHT_GROUPS, formatMargin, formatPerDay, nextStepText } from "@/lib/insights/menu";
import type { InsightClass, InsightDish } from "@/lib/insights/types";
import { cn } from "@/lib/utils";

/** Dishes listed on a card before "and N more". */
const CARD_DISHES = 6;

function DishLines({ dishes, showMargin, dishHref }: { dishes: InsightDish[]; showMargin: boolean; dishHref: (id: string) => string | undefined }) {
  const shown = dishes.slice(0, CARD_DISHES);
  const more = dishes.length - shown.length;
  return (
    <>
      <ul className="mt-3 divide-y text-sm">
        {shown.map((d) => {
          const href = dishHref(d.product_id);
          const name = (
            <span className="flex min-w-0 items-center gap-1.5">
              <VegMark type={d.food_type} />
              <span className="truncate">{d.name}</span>
            </span>
          );
          return (
            <li key={d.product_id} className="flex min-h-11 items-center justify-between gap-3 py-1.5">
              {href ? (
                <Link href={href} className="min-w-0 font-medium hover:underline">
                  {name}
                </Link>
              ) : (
                <span className="min-w-0 font-medium">{name}</span>
              )}
              <span className="tabular shrink-0 text-right text-xs text-muted-foreground">
                {formatPerDay(d.per_day)} a day{showMargin ? ` · ${formatMargin(d.margin_percent)}` : ""}
              </span>
            </li>
          );
        })}
      </ul>
      {more > 0 ? (
        <p className="mt-1 text-xs text-muted-foreground">
          and {more} more in the list below
        </p>
      ) : null}
    </>
  );
}

function Card({
  title,
  color,
  meaning,
  nextStep,
  dishes,
  showMargin,
  dishHref,
}: {
  title: string;
  color?: string;
  meaning: string;
  nextStep: string;
  dishes: InsightDish[];
  showMargin: boolean;
  dishHref: (id: string) => string | undefined;
}) {
  return (
    <section className="flex flex-col rounded-xl border bg-card p-4">
      <div className="flex items-start justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold">
          {color ? <span className="size-3 shrink-0 rounded-full" style={{ background: color }} aria-hidden /> : null}
          {title}
        </h2>
        <span className="tabular shrink-0 text-sm text-muted-foreground">
          {dishes.length} {dishes.length === 1 ? "dish" : "dishes"}
        </span>
      </div>
      <p className="mt-0.5 text-sm text-muted-foreground">{meaning}</p>
      <p className={cn("mt-3 rounded-lg px-3 py-2 text-sm font-medium", dishes.length > 0 ? "bg-saffron/10 text-foreground" : "bg-muted/60 text-muted-foreground")}>
        <span className="sr-only">Next step: </span>
        {nextStep}
      </p>
      {dishes.length > 0 ? (
        <DishLines dishes={dishes} showMargin={showMargin} dishHref={dishHref} />
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">No dishes here in this period.</p>
      )}
    </section>
  );
}

/** The four menu groups with the next step for each (needs costs). */
export function GroupCards({ groups, dishHref }: { groups: Record<InsightClass, InsightDish[]>; dishHref: (id: string) => string | undefined }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {INSIGHT_GROUPS.map((g) => (
        <Card
          key={g.key}
          title={g.title}
          color={g.color}
          meaning={g.meaning}
          nextStep={nextStepText(g.key, groups[g.key])}
          dishes={groups[g.key]}
          showMargin
          dishHref={dishHref}
        />
      ))}
    </div>
  );
}

/** Without cost prices: dishes split only by how well they sell. */
export function PopularityCards({ dishes, dishHref }: { dishes: InsightDish[]; dishHref: (id: string) => string | undefined }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Card
        title="Selling well"
        meaning="Sell at least as many a day as your average dish."
        nextStep="Keep them at the top of the QR menu, with a photo."
        dishes={dishes.filter((d) => d.popular)}
        showMargin={false}
        dishHref={dishHref}
      />
      <Card
        title="Slow to sell"
        meaning="Sell fewer a day than your average dish."
        nextStep="Push with a live offer or a combo, or take them off the menu."
        dishes={dishes.filter((d) => !d.popular)}
        showMargin={false}
        dishHref={dishHref}
      />
    </div>
  );
}
