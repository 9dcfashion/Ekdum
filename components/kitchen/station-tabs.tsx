"use client";

import type { KdsStation } from "@/lib/kitchen/tickets";
import { cn } from "@/lib/utils";

/**
 * "All" plus one tab per kitchen station. Each tab shows how many tickets are
 * cooking for it. Scrolls sideways when there are many stations.
 */
export function StationTabs({
  stations,
  active,
  counts,
  onPick,
}: {
  stations: readonly KdsStation[];
  /** Null = All. */
  active: string | null;
  /** Cooking tickets per station id ("all" for every station). */
  counts: Record<string, number>;
  onPick: (stationId: string | null) => void;
}) {
  const tabs = [{ id: null as string | null, name: "All stations" }, ...stations];
  return (
    <nav aria-label="Kitchen stations" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
      {tabs.map((tab) => {
        const selected = tab.id === active;
        const count = counts[tab.id ?? "all"] ?? 0;
        return (
          <button
            key={tab.id ?? "all"}
            type="button"
            aria-pressed={selected}
            onClick={() => onPick(tab.id)}
            className={cn(
              "inline-flex h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-base font-bold whitespace-nowrap outline-none focus-visible:ring-3 focus-visible:ring-saffron/60",
              selected ? "border-saffron bg-saffron text-navy" : "border-white/15 bg-white/10 text-white hover:bg-white/20",
            )}
          >
            {tab.name}
            <span
              className={cn(
                "tabular min-w-6 rounded-full px-1.5 text-center text-sm",
                selected ? "bg-navy text-white" : "bg-white/15 text-white",
              )}
            >
              {count}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
