"use client";

import { useOptimistic, useState } from "react";
import { AlertTriangle, Ban, Loader2, Search, UtensilsCrossed } from "lucide-react";
import { VegMark } from "@/components/restaurant/veg-mark";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { setSoldOutAction } from "@/lib/restaurant/actions";
import type { MenuDish, MenuVariant, OrderMenu } from "@/lib/restaurant/types";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";

/** Sold-out flags changed on this screen but not yet confirmed by the server, by product id. */
type Overrides = Record<string, boolean>;
const NO_OVERRIDES: Overrides = {};

function sizeSoldOut(size: MenuVariant, overrides: Overrides): boolean {
  return overrides[size.id] ?? size.sold_out;
}

/** A dish with sizes is sold out when every size is (marking the dish marks all its sizes). */
function dishSoldOut(dish: MenuDish, overrides: Overrides): boolean {
  if (dish.has_variants && dish.variants.length > 0) return dish.variants.every((v) => sizeSoldOut(v, overrides));
  return overrides[dish.id] ?? dish.sold_out;
}

/**
 * The kitchen's "Sold out" panel: every menu dish with a switch. A dish marked
 * sold out disappears from ordering for the rest of the day (IST) on every
 * outlet and comes back on its own tomorrow.
 */
export function SoldOutPanel({
  open,
  onOpenChange,
  menu,
  failed = false,
  onRetry,
  canView,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Null while it loads (it is only read while the panel is open). */
  menu: OrderMenu | null;
  /** The menu could not be read. */
  failed?: boolean;
  /** Reads the menu again (refreshes the page). */
  onRetry?: () => void;
  /** The role can see products (needed to list the menu). */
  canView: boolean;
}) {
  const [query, setQuery] = useState("");
  const [onlySoldOut, setOnlySoldOut] = useState(false);
  const [overrides, addOverrides] = useOptimistic<Overrides, Overrides>(NO_OVERRIDES, (state, patch) => ({ ...state, ...patch }));
  const { run } = useAction();

  function markDish(dish: MenuDish, soldOut: boolean) {
    const patch: Overrides = { [dish.id]: soldOut };
    for (const v of dish.variants) patch[v.id] = soldOut;
    run(
      () => {
        addOverrides(patch);
        return setSoldOutAction({ product_ids: [dish.id], sold_out: soldOut });
      },
      { success: soldOut ? `${dish.name} is sold out for today` : `${dish.name} is back on the menu` },
    );
  }

  function markSize(dish: MenuDish, size: MenuVariant, soldOut: boolean) {
    // Bringing a size back also brings back its main dish (the database does the same).
    const patch: Overrides = soldOut ? { [size.id]: true } : { [size.id]: false, [dish.id]: false };
    const label = `${dish.name} (${size.variant_label})`;
    run(
      () => {
        addOverrides(patch);
        return setSoldOutAction({ product_ids: [size.id], sold_out: soldOut });
      },
      { success: soldOut ? `${label} is sold out for today` : `${label} is back on the menu` },
    );
  }

  const term = query.trim().toLowerCase();
  const sections = (menu?.categories ?? [])
    .map((category) => ({
      ...category,
      dishes: category.dishes.filter(
        (d) =>
          (!onlySoldOut || dishSoldOut(d, overrides) || d.variants.some((v) => sizeSoldOut(v, overrides))) &&
          (!term || d.name.toLowerCase().includes(term) || category.name.toLowerCase().includes(term)),
      ),
    }))
    .filter((c) => c.dishes.length > 0);
  const allDishes = (menu?.categories ?? []).flatMap((c) => c.dishes);
  // Same rule as the "Sold out" filter: the dish, or at least one of its sizes.
  const soldOutCount = allDishes.filter((d) => dishSoldOut(d, overrides) || d.variants.some((v) => sizeSoldOut(v, overrides))).length;

  let body: React.ReactNode;
  if (!canView) {
    body = (
      <EmptyState
        icon={Ban}
        title="You can't see the menu"
        description="Ask the owner to add “View products” to your role, then open this panel again."
        className="m-4"
      />
    );
  } else if (failed && !menu) {
    body = (
      <EmptyState
        icon={AlertTriangle}
        title="Could not load the menu"
        description="This is usually the internet connection. The tickets keep updating meanwhile."
        action={
          onRetry ? (
            <Button variant="outline" size="lg" onClick={onRetry}>
              Try again
            </Button>
          ) : null
        }
        className="m-4"
      />
    );
  } else if (!menu) {
    body = (
      <div role="status" className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-muted-foreground">
        <Loader2 className="size-7 animate-spin text-navy" aria-hidden />
        Loading the menu…
      </div>
    );
  } else if (allDishes.length === 0) {
    body = (
      <EmptyState
        icon={UtensilsCrossed}
        title="No dishes on the menu yet"
        description="Once dishes are added to the menu, you can mark them sold out here."
        className="m-4"
      />
    );
  } else if (sections.length === 0) {
    body = (
      <EmptyState
        icon={Search}
        title={onlySoldOut && !term ? "Nothing is sold out" : "No dish matches"}
        description={onlySoldOut && !term ? "Every dish is available today." : "Try another name."}
        className="m-4"
      />
    );
  } else {
    body = (
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-6">
        {sections.map((category) => (
          <section key={category.id ?? "other"} aria-label={category.name}>
            <h3 className="sticky top-0 z-10 border-y bg-muted px-4 py-1.5 text-xs font-bold tracking-wide text-muted-foreground uppercase">
              {category.name}
            </h3>
            <ul className="divide-y">
              {category.dishes.map((dish) => {
                const soldOut = dishSoldOut(dish, overrides);
                const switchId = `sold-out-${dish.id}`;
                return (
                  <li key={dish.id} className="flex min-h-16 items-center gap-3 px-4 py-2.5">
                    <VegMark type={dish.food_type} size="md" />
                    <div className="min-w-0 flex-1">
                      <label htmlFor={switchId} className="block cursor-pointer text-base leading-snug font-semibold">
                        {dish.name}
                      </label>
                      <span className={cn("text-sm", soldOut ? "font-semibold text-red-600" : "text-muted-foreground")}>
                        {soldOut ? "Sold out today" : "Available"}
                      </span>
                      {dish.has_variants && dish.variants.length > 1 ? (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {dish.variants.map((size) => {
                            const out = sizeSoldOut(size, overrides);
                            return (
                              <button
                                key={size.id}
                                type="button"
                                aria-pressed={out}
                                aria-label={`${dish.name} ${size.variant_label}: ${out ? "sold out, tap to bring back" : "available, tap to mark sold out"}`}
                                onClick={() => markSize(dish, size, !out)}
                                className={cn(
                                  "h-9 rounded-full border px-3 text-sm font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                                  out ? "border-red-200 bg-red-50 text-red-700 line-through" : "bg-background hover:bg-muted",
                                )}
                              >
                                {size.variant_label}
                              </button>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                    <Switch
                      id={switchId}
                      checked={!soldOut}
                      onCheckedChange={(available) => markDish(dish, !available)}
                      aria-label={`${dish.name} available today`}
                      className="shrink-0 scale-125 data-checked:bg-emerald-600"
                    />
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    );
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        <SheetHeader className="border-b pr-12">
          <SheetTitle className="text-lg font-bold">Sold out today</SheetTitle>
          <SheetDescription>
            Switch a dish off when it runs out. Nobody can order it for the rest of today, at any of your outlets. It comes back
            on its own tomorrow.
          </SheetDescription>
        </SheetHeader>
        {canView && menu && allDishes.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 border-b p-3">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Find a dish"
                aria-label="Find a dish"
                className="h-11 pl-9 text-base"
              />
            </div>
            <button
              type="button"
              aria-pressed={onlySoldOut}
              onClick={() => setOnlySoldOut((v) => !v)}
              className={cn(
                "h-11 rounded-lg border px-3 text-sm font-semibold whitespace-nowrap outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                onlySoldOut ? "border-red-600 bg-red-600 text-white" : "bg-background hover:bg-muted",
              )}
            >
              Sold out ({soldOutCount})
            </button>
          </div>
        ) : null}
        {body}
      </SheetContent>
    </Sheet>
  );
}
