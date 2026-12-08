"use client";

import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { VegMark } from "@/components/restaurant/veg-mark";
import { addOnHint, addOnPrice, dishAddsGst, dishPriceLabel, menuPrice, selectionRule } from "@/lib/public-menu/format";
import type { PublicAddOnGroup, PublicDish } from "@/lib/public-menu/types";
import { cn } from "@/lib/utils";

/** Descriptions longer than this get a "More" toggle (they are clamped to two lines). */
const LONG_DESCRIPTION = 110;

export interface DishCardProps {
  dish: PublicDish;
  /** The dish's add-on groups, in order (see `dishAddOnGroups`). */
  addOnGroups?: readonly PublicAddOnGroup[];
  /** The seller charges GST (`chargesGst(business.gst_scheme)`); false hides every "+ GST". */
  chargesGst: boolean;
  /** Ordering: shows an "Add" button (disabled while the dish is sold out). */
  onAdd?: (dish: PublicDish) => void;
  /** How many of this dish the guest has picked (shown on the Add button). */
  quantity?: number;
  /** Replaces the default Add button, for example a − 2 + stepper. */
  action?: React.ReactNode;
  className?: string;
}

/**
 * One dish on the public menu: veg mark, name, price (or "from ₹x" with size chips),
 * description, add-ons and photo. View-only unless the caller passes `onAdd` or `action`,
 * which the ordering screens use to put an Add button or a stepper on the card.
 */
export function DishCard({ dish, addOnGroups = [], chargesGst, onAdd, quantity = 0, action, className }: DishCardProps) {
  const titleId = useId();
  const [expanded, setExpanded] = useState(false);
  const plusGst = dishAddsGst(dish, chargesGst);
  const sizes = dish.has_sizes ? dish.sizes : [];
  const hint = addOnHint(addOnGroups);
  // Clamped to two lines, so a short text with several line breaks needs the toggle too.
  const longText = (dish.description?.length ?? 0) > LONG_DESCRIPTION || (dish.description?.split("\n").length ?? 0) > 2;

  const actionNode =
    action ??
    (onAdd ? (
      <button
        type="button"
        onClick={() => onAdd(dish)}
        disabled={dish.sold_out}
        aria-label={dish.sold_out ? `${dish.name} is sold out` : quantity > 0 ? `Add another ${dish.name}, ${quantity} added` : `Add ${dish.name}`}
        className="inline-flex h-11 min-w-[88px] items-center justify-center rounded-xl bg-saffron px-4 text-sm font-bold text-navy shadow-md outline-none transition-transform focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-95 disabled:bg-muted disabled:text-muted-foreground disabled:shadow-none motion-reduce:transition-none"
      >
        {dish.sold_out ? "Sold out" : quantity > 0 ? `Add · ${quantity}` : "Add"}
      </button>
    ) : null);

  return (
    <article
      aria-labelledby={titleId}
      className={cn("flex min-w-0 gap-3 rounded-2xl border bg-card p-3.5 sm:p-4", dish.sold_out && "bg-muted/40", className)}
    >
      <div className="min-w-0 flex-1">
        <div className={cn(dish.sold_out && "opacity-60")}>
          <div className="flex items-start gap-2">
            {dish.food_type ? <VegMark type={dish.food_type} size="md" className="mt-0.5" /> : null}
            <h3 id={titleId} className="min-w-0 text-[15px] leading-snug font-semibold text-pretty sm:text-base">
              {dish.name}
            </h3>
          </div>

          <p className="mt-1 flex flex-wrap items-baseline gap-x-1.5">
            <span className="tabular text-[15px] font-semibold">{dishPriceLabel(dish)}</span>
            {plusGst ? <span className="text-xs text-muted-foreground">+ GST</span> : null}
          </p>

          {sizes.length > 1 ? (
            <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={`Sizes of ${dish.name}`}>
              {sizes.map((s) => (
                <li
                  key={s.id}
                  className={cn(
                    "inline-flex items-baseline gap-1 rounded-full border bg-background px-2.5 py-1 text-xs",
                    s.sold_out && "text-muted-foreground line-through",
                  )}
                >
                  <span>{s.label}</span>
                  <span className="tabular font-semibold">{menuPrice(s.price_paise)}</span>
                  {s.sold_out ? <span className="sr-only">(sold out)</span> : null}
                </li>
              ))}
            </ul>
          ) : null}

          {dish.description ? (
            <div className="mt-1.5 text-sm text-muted-foreground">
              <p className={cn("text-pretty whitespace-pre-line", !expanded && "line-clamp-2")}>{dish.description}</p>
              {longText ? (
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setExpanded(!expanded)}
                  className="-mt-1 -mb-1.5 -ml-1 inline-flex min-h-11 items-center rounded px-1 text-xs font-semibold text-navy outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {expanded ? "Show less" : "More"}
                </button>
              ) : null}
            </div>
          ) : null}

          {hint ? (
            <details className="group mt-2 text-sm">
              <summary className="-my-1.5 inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded text-xs font-semibold text-navy outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
                Add-ons: {hint}
                <ChevronDown className="size-3.5 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
              </summary>
              <div className="mt-1.5 space-y-2.5 rounded-xl bg-muted/60 p-3">
                {addOnGroups.map((g) => (
                  <div key={g.id}>
                    <p className="text-xs font-semibold text-foreground">
                      {g.name} <span className="font-normal text-muted-foreground">· {selectionRule(g.min_select, g.max_select)}</span>
                    </p>
                    <ul className="mt-1 space-y-0.5">
                      {g.add_ons.map((a) => (
                        <li key={a.id} className="flex justify-between gap-3 text-xs text-muted-foreground">
                          <span className="min-w-0">{a.name}</span>
                          <span className="tabular shrink-0">{addOnPrice(a.price_paise)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </details>
          ) : null}
        </div>

        {dish.sold_out ? (
          <p className="mt-2 inline-flex rounded-md bg-foreground/10 px-2 py-0.5 text-xs font-semibold text-foreground">Sold out today</p>
        ) : null}
      </div>

      {dish.image_url || actionNode ? (
        <div className="flex w-24 shrink-0 flex-col items-center sm:w-28">
          {dish.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={dish.image_url}
              alt=""
              width={112}
              height={112}
              loading="lazy"
              decoding="async"
              className={cn("size-24 rounded-xl bg-muted object-cover sm:size-28", dish.sold_out && "opacity-50 grayscale")}
            />
          ) : null}
          {actionNode ? <div className={cn("relative", dish.image_url ? "-mt-5" : "my-auto")}>{actionNode}</div> : null}
        </div>
      ) : null}
    </article>
  );
}
