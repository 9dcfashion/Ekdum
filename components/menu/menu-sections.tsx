import Link from "next/link";
import { ChevronRight, Plus } from "lucide-react";
import { ProductThumb } from "@/components/products/product-thumb";
import { VegMark } from "@/components/restaurant/veg-mark";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { dishCount, menuPrice } from "@/lib/menu/format";
import type { ManagerDish } from "@/lib/menu/queries";
import type { MenuSection } from "@/lib/menu/sections";
import { cn } from "@/lib/utils";
import { MoveButtons } from "./move-buttons";
import { SoldOutSwitch } from "./sold-out-switch";

type Limits = { up: boolean; down: boolean };

export interface MenuSectionsProps {
  sections: Array<MenuSection<ManagerDish>>;
  stationNames: Record<string, string>;
  /** Show the up / down arrows instead of the sold-out switches. */
  reorder: boolean;
  /** Arrow limits per category id and per dish id (reorder mode only). */
  categoryLimits: Record<string, Limits>;
  dishLimits: Record<string, Limits>;
  canSoldOut: boolean;
  canAddDish: boolean;
}

/** The menu, section by section, with a row per dish. */
export function MenuSections({ sections, stationNames, reorder, categoryLimits, dishLimits, canSoldOut, canAddDish }: MenuSectionsProps) {
  return (
    <div className="grid gap-4">
      {sections.map((section) => {
        const limits = section.id ? categoryLimits[section.id] : undefined;
        return (
          <section
            key={section.id ?? "other"}
            aria-labelledby={`menu-section-${section.id ?? "other"}`}
            className={cn("overflow-hidden rounded-xl border bg-card", section.parent && "ml-3 sm:ml-6")}
          >
            <header className="flex items-center gap-2 border-b bg-muted/30 px-3 py-2 sm:px-4">
              <div className="min-w-0 flex-1">
                <h2 id={`menu-section-${section.id ?? "other"}`} className="truncate text-base font-semibold">
                  {section.name}
                </h2>
                <p className="truncate text-xs text-muted-foreground">
                  {section.parent ? `In ${section.parent.name} · ` : ""}
                  {section.dishes.length > 0 ? dishCount(section.dishes.length) : "Dishes are in the sections below"}
                </p>
              </div>
              {reorder && section.id && limits ? (
                <MoveButtons kind="category" id={section.id} name={section.name} canUp={limits.up} canDown={limits.down} />
              ) : null}
              {!reorder && canAddDish ? (
                <Button variant="ghost" size="sm" className="h-11 sm:h-9" asChild>
                  <Link href={section.id ? `/app/menu/new?category=${section.id}` : "/app/menu/new"}>
                    <Plus aria-hidden /> Add<span className="sr-only"> a dish to {section.name}</span>
                  </Link>
                </Button>
              ) : null}
            </header>
            {section.dishes.length > 0 ? (
              <ul className="divide-y">
                {section.dishes.map((dish) => (
                  <DishRow
                    key={dish.id}
                    dish={dish}
                    station={dish.station_id ? (stationNames[dish.station_id] ?? null) : null}
                    reorder={reorder}
                    limits={dishLimits[dish.id]}
                    canSoldOut={canSoldOut}
                  />
                ))}
              </ul>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

function DishRow({
  dish,
  station,
  reorder,
  limits,
  canSoldOut,
}: {
  dish: ManagerDish;
  station: string | null;
  reorder: boolean;
  limits: Limits | undefined;
  canSoldOut: boolean;
}) {
  const details = [station ? `Station: ${station}` : null, dish.group_names.length > 0 ? `Add-ons: ${dish.group_names.join(", ")}` : null]
    .filter(Boolean)
    .join(" · ");
  const sizes = dish.sizes.filter((s) => s.is_active || !dish.is_active);
  return (
    <li className="flex items-start gap-2 px-3 py-3 sm:gap-3 sm:px-4">
      <Link
        href={`/app/menu/${dish.id}`}
        className="group flex min-w-0 flex-1 items-start gap-3 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <ProductThumb path={dish.image_path} className={cn("size-14 sm:size-16", !dish.is_active && "opacity-60")} />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5">
            <VegMark type={dish.food_type} />
            <span className={cn("truncate text-[15px] font-semibold group-hover:underline", !dish.is_active && "text-muted-foreground")}>
              {dish.name}
            </span>
          </p>
          {dish.has_sizes ? (
            <ul className="mt-1 flex flex-wrap gap-1.5" aria-label={`Sizes of ${dish.name}`}>
              {sizes.map((s) => (
                <li
                  key={s.id}
                  className={cn(
                    "rounded-md border bg-muted/40 px-1.5 py-0.5 text-xs",
                    (s.sold_out || !s.is_active) && "text-muted-foreground line-through",
                  )}
                >
                  {s.label} <span className="tabular font-semibold">{menuPrice(s.price_paise)}</span>
                  {s.sold_out && !dish.sold_out ? <span className="sr-only"> (sold out today)</span> : null}
                </li>
              ))}
              {sizes.length === 0 ? <li className="text-xs text-destructive">No sizes. Open the dish to add them.</li> : null}
            </ul>
          ) : (
            <p className="tabular mt-0.5 text-sm font-semibold">{menuPrice(dish.price_paise)}</p>
          )}
          {details ? <p className="mt-1 truncate text-xs text-muted-foreground">{details}</p> : null}
          {!dish.is_active || (dish.sold_out && !canSoldOut) ? (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {!dish.is_active ? <StatusBadge tone="gray" label="Off the menu" /> : null}
              {dish.is_active && dish.sold_out && !canSoldOut ? <StatusBadge tone="red" label="Sold out today" /> : null}
            </div>
          ) : null}
        </div>
      </Link>
      <div className="flex shrink-0 items-center gap-1 self-center">
        {reorder ? (
          limits ? <MoveButtons kind="dish" id={dish.id} name={dish.name} canUp={limits.up} canDown={limits.down} /> : null
        ) : canSoldOut && dish.is_active ? (
          <SoldOutSwitch productId={dish.id} name={dish.name} soldOut={dish.sold_out} partly={dish.sold_out_partly} />
        ) : (
          <ChevronRight className="size-5 text-muted-foreground/70" aria-hidden />
        )}
      </div>
    </li>
  );
}
