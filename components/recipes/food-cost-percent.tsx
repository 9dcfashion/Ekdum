import { formatPercent, HIGH_FOOD_COST_PERCENT, isHighFoodCost } from "@/lib/recipes/units";
import { cn } from "@/lib/utils";

/** A food cost %: red and marked when it is over the 35 % line, plain otherwise. */
export function FoodCostPercent({ percent, className }: { percent: number | null | undefined; className?: string }) {
  if (percent === null || percent === undefined) {
    return <span className={cn("text-muted-foreground", className)}>—</span>;
  }
  const high = isHighFoodCost(percent);
  return (
    <span
      className={cn(
        "tabular inline-flex items-center gap-1 font-semibold",
        high ? "rounded-md bg-red-50 px-1.5 text-red-700" : "text-foreground",
        className,
      )}
      title={high ? `Over ${HIGH_FOOD_COST_PERCENT}%: the dish costs a lot to make for its price` : undefined}
    >
      {formatPercent(percent)}
      {high ? <span className="sr-only"> (over {HIGH_FOOD_COST_PERCENT}%)</span> : null}
    </span>
  );
}
