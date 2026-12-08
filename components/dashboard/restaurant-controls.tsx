"use client";

import { useEffect, useRef } from "react";
import { Loader2 } from "lucide-react";
import { useListParams } from "@/components/shared/list-controls";
import { Input } from "@/components/ui/input";
import { useOutletLive } from "@/lib/restaurant/realtime";
import { useAppRouter as useRouter } from "@/lib/use-app-router";
import { cn } from "@/lib/utils";

/** Pick the day the restaurant home screen shows (`?date=`, today when absent). */
export function RestaurantDatePicker({ date, today, yesterday }: { date: string; today: string; yesterday: string }) {
  const { setParams, pending } = useListParams();
  const pick = (value: string) => setParams({ date: !value || value >= today ? null : value });
  const presets = [
    { value: today, label: "Today" },
    { value: yesterday, label: "Yesterday" },
  ];

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label="Day" className="flex gap-1 rounded-full border bg-background p-0.5">
        {presets.map((p) => {
          const active = p.value === date;
          return (
            <button
              key={p.value}
              type="button"
              aria-pressed={active}
              onClick={() => pick(p.value)}
              className={cn(
                "h-11 shrink-0 rounded-full px-4 text-sm font-medium whitespace-nowrap outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                active ? "bg-navy text-white shadow-sm" : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {p.label}
            </button>
          );
        })}
      </div>
      <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <span className="sr-only sm:not-sr-only">Day</span>
        <Input
          type="date"
          value={date}
          max={today}
          onChange={(e) => e.target.value && pick(e.target.value)}
          className="h-11 w-auto"
          aria-label="Pick a day"
        />
      </label>
      {pending ? <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Loading" /> : null}
    </div>
  );
}

/** Never refresh the whole home screen more often than this, however busy the kitchen is. */
const MIN_REFRESH_GAP_MS = 20_000;

/**
 * Keeps today's numbers moving while the screen is open: running tables and
 * kitchen tickets change on other devices. Realtime (with polling as the
 * fallback) asks for a refresh; refreshes are throttled because the home
 * screen is one larger query.
 */
export function RestaurantLiveRefresh({ outletId }: { outletId: string }) {
  const router = useRouter();
  const lastRefresh = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    lastRefresh.current = Date.now();
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const refresh = () => {
    const wait = lastRefresh.current + MIN_REFRESH_GAP_MS - Date.now();
    if (wait <= 0) {
      lastRefresh.current = Date.now();
      router.refresh();
      return;
    }
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      lastRefresh.current = Date.now();
      router.refresh();
    }, wait);
  };

  const { live } = useOutletLive({ outletId, tables: ["orders", "order_items", "kots"], onChange: refresh, pollMs: 60_000 });

  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
      <span aria-hidden className={cn("size-2 rounded-full", live ? "bg-success" : "bg-zinc-300")} />
      {live ? "Live" : "Refreshes on its own"}
    </span>
  );
}
