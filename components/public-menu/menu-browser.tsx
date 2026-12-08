"use client";

import { useEffect, useRef, useState } from "react";
import { Search, UtensilsCrossed, X } from "lucide-react";
import { VegMark } from "@/components/restaurant/veg-mark";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { countDishes, filterMenu, hasVegDishes, normalizeSearch } from "@/lib/public-menu/filter";
import { dishAddOnGroups, dishCount } from "@/lib/public-menu/format";
import type { PublicAddOnGroup, PublicDish, PublicMenuCategory } from "@/lib/public-menu/types";
import { cn } from "@/lib/utils";
import { DishCard } from "./dish-card";

export interface MenuBrowserProps {
  categories: readonly PublicMenuCategory[];
  addOnGroups: readonly PublicAddOnGroup[];
  /** The seller charges GST (`chargesGst(business.gst_scheme)`). */
  chargesGst: boolean;
  /** Ordering: an Add button on every dish card. */
  onAdd?: (dish: PublicDish) => void;
  /** Dish id → how many the guest has picked. */
  quantities?: ReadonlyMap<string, number>;
  /** Replaces the Add button of a dish card (for example a stepper). */
  renderAction?: (dish: PublicDish) => React.ReactNode;
  className?: string;
}

/** Anchor id of a menu section. */
export function menuSectionId(key: string): string {
  return `menu-${key}`;
}

/** How long the scroll-spy waits after a tab tap, so the smooth scroll does not flick through tabs. */
const JUMP_LOCK_MS = 900;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Scroll the tab strip (only the strip, never the page) so the active tab is in view. */
function revealTab(strip: HTMLElement | null, key: string) {
  const tab = strip?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(key)}"]`);
  if (!strip || !tab) return;
  const left = tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2;
  strip.scrollTo({ left: Math.max(left, 0), behavior: prefersReducedMotion() ? "auto" : "smooth" });
}

/**
 * The guest's view of the menu: a sticky bar with search, veg-only and section tabs
 * (the tab of the section on screen lights up as the guest scrolls), then the dishes
 * section by section. View-only by default; pass `onAdd` / `renderAction` to let guests
 * pick dishes (the ordering wave wraps this with a cart).
 */
export function MenuBrowser({ categories, addOnGroups, chargesGst, onAdd, quantities, renderAction, className }: MenuBrowserProps) {
  const [query, setQuery] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLUListElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<string | null>(null);
  // True for a moment after a tab tap (see jumpTo).
  const jumping = useRef(false);
  const jumpTimer = useRef<number | undefined>(undefined);

  const total = countDishes(categories);
  const allVeg = total > 0 && categories.every((c) => c.dishes.every((d) => d.food_type === "veg"));
  const showVegSwitch = !allVeg && hasVegDishes(categories);
  const searching = normalizeSearch(query).length > 0;
  const shown = filterMenu(categories, { query, vegOnly: vegOnly && showVegSwitch });
  const found = countDishes(shown);
  const keys = shown.map((c) => c.key);
  const keysKey = keys.join("|");
  const current = active && keys.includes(active) ? active : (keys[0] ?? null);
  const groupsById = new Map(addOnGroups.map((g) => [g.id, g]));

  // Scroll-spy: the last section whose top has passed under the sticky bar is the active one.
  useEffect(() => {
    const list = keysKey ? keysKey.split("|") : [];
    if (list.length === 0) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      if (jumping.current) return;
      const line = (toolbarRef.current?.getBoundingClientRect().bottom ?? 0) + 24;
      let next = list[0]!;
      for (const key of list) {
        const section = document.getElementById(menuSectionId(key));
        if (!section) continue;
        if (section.getBoundingClientRect().top > line) break;
        next = key;
      }
      // At the very bottom a short last section can never reach the line: it is the one being read.
      const doc = document.documentElement;
      if (window.scrollY > 0 && window.innerHeight + window.scrollY >= doc.scrollHeight - 4) next = list[list.length - 1]!;
      if (next !== activeRef.current) {
        activeRef.current = next;
        setActive(next);
        revealTab(stripRef.current, next);
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [keysKey]);

  /** Smooth-scroll to a section, leaving room for the sticky bar. */
  function jumpTo(key: string) {
    const section = document.getElementById(menuSectionId(key));
    if (!section) return;
    const barHeight = toolbarRef.current?.getBoundingClientRect().height ?? 0;
    const top = section.getBoundingClientRect().top + window.scrollY - barHeight - 8;
    jumping.current = true;
    window.clearTimeout(jumpTimer.current);
    jumpTimer.current = window.setTimeout(() => {
      jumping.current = false;
    }, JUMP_LOCK_MS);
    activeRef.current = key;
    setActive(key);
    revealTab(stripRef.current, key);
    window.scrollTo({ top: Math.max(top, 0), behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }

  /** After the list changes (search, veg-only), bring its top back under the bar if the guest had scrolled past it. */
  function keepListInView() {
    const list = listRef.current;
    if (!list) return;
    const barHeight = toolbarRef.current?.getBoundingClientRect().height ?? 0;
    const top = list.getBoundingClientRect().top + window.scrollY - barHeight;
    if (window.scrollY > top) window.scrollTo({ top: Math.max(top, 0) });
  }

  function changeQuery(value: string) {
    setQuery(value);
    keepListInView();
  }

  function toggleVeg() {
    setVegOnly(!vegOnly);
    keepListInView();
  }

  if (total === 0) {
    return (
      <div className={cn("mx-auto w-full max-w-4xl px-4 py-6", className)}>
        <EmptyState
          icon={UtensilsCrossed}
          title="The menu is being updated"
          description="Dishes will show here soon. Please ask our staff what is available today."
          className="bg-card"
        />
      </div>
    );
  }

  return (
    <div className={className}>
      <div ref={toolbarRef} className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/85">
        <div className="mx-auto w-full max-w-4xl px-4 pt-2.5 pb-2">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                type="search"
                value={query}
                onChange={(e) => changeQuery(e.target.value)}
                placeholder="Search dishes"
                aria-label="Search dishes"
                autoComplete="off"
                enterKeyHint="search"
                className="h-11 rounded-xl pr-11 pl-9 text-base [&::-webkit-search-cancel-button]:hidden"
              />
              {query ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => changeQuery("")}
                  className="absolute top-1/2 right-0 flex size-11 -translate-y-1/2 items-center justify-center rounded-xl text-muted-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <X className="size-4" aria-hidden />
                </button>
              ) : null}
            </div>
            {showVegSwitch ? (
              <button
                type="button"
                aria-pressed={vegOnly}
                onClick={toggleVeg}
                className={cn(
                  "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  vegOnly ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "bg-background hover:bg-muted",
                )}
              >
                <VegMark type="veg" />
                Veg only
              </button>
            ) : allVeg ? (
              <span className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-emerald-600/40 bg-emerald-50 px-3 text-sm font-semibold text-emerald-800">
                <VegMark type="veg" />
                Pure veg
              </span>
            ) : null}
          </div>

          {searching ? (
            <p className="flex h-11 items-center text-sm text-muted-foreground" role="status">
              {found > 0 ? `${dishCount(found)} found` : "No dishes found"}
            </p>
          ) : shown.length > 1 ? (
            <nav aria-label="Menu sections" className="-mx-4 mt-2">
              <ul
                ref={stripRef}
                className="flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {shown.map((c) => {
                  const on = c.key === current;
                  return (
                    <li key={c.key} className="shrink-0">
                      <a
                        href={`#${menuSectionId(c.key)}`}
                        data-tab={c.key}
                        aria-current={on ? "true" : undefined}
                        onClick={(e) => {
                          e.preventDefault();
                          jumpTo(c.key);
                        }}
                        className={cn(
                          "inline-flex h-11 items-center rounded-full px-4 text-sm font-semibold whitespace-nowrap outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                          on ? "bg-navy text-white" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                        )}
                      >
                        {c.name}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </nav>
          ) : null}
        </div>
      </div>

      <div ref={listRef} className="mx-auto w-full max-w-4xl px-4 pb-4">
        {shown.length === 0 ? (
          <EmptyState
            icon={Search}
            title={searching ? `No dishes match "${query.trim()}"` : "No veg dishes here"}
            description={
              searching && vegOnly ? "Veg only is on, and it hides some dishes." : searching ? "Check the spelling, or try part of the name." : undefined
            }
            action={
              <div className="flex flex-wrap justify-center gap-2">
                {searching ? (
                  <Button variant="outline" size="lg" onClick={() => changeQuery("")}>
                    Clear search
                  </Button>
                ) : null}
                {vegOnly ? (
                  <Button variant="outline" size="lg" onClick={toggleVeg}>
                    Show all dishes
                  </Button>
                ) : null}
              </div>
            }
            className="mt-6 bg-card"
          />
        ) : (
          shown.map((c) => (
            <section key={c.key} id={menuSectionId(c.key)} aria-labelledby={`${menuSectionId(c.key)}-title`} className="scroll-mt-32 pt-6">
              <h2 id={`${menuSectionId(c.key)}-title`} className="flex items-baseline gap-2 text-lg font-bold">
                {c.name}
                <span className="tabular text-sm font-medium text-muted-foreground">{c.dishes.length}</span>
              </h2>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {c.dishes.map((d) => (
                  <DishCard
                    key={d.id}
                    dish={d}
                    addOnGroups={dishAddOnGroups(d, groupsById)}
                    chargesGst={chargesGst}
                    onAdd={onAdd}
                    quantity={quantities?.get(d.id) ?? 0}
                    action={renderAction?.(d)}
                  />
                ))}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
