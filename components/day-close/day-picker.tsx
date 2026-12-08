"use client";

import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { useListParams } from "@/components/shared/list-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addDays } from "@/lib/dates";
import { resolveCloseDate } from "@/lib/day-close/summary";

/** Which day to look at: previous / date / next, and back to today. Kept in `?date=`. */
export function DayPicker({ date, today }: { date: string; today: string }) {
  const { setParams, pending } = useListParams();
  const go = (next: string) => {
    const day = resolveCloseDate(next, today);
    setParams({ date: day === today ? null : day });
  };

  return (
    <div role="group" aria-label="Day" className="flex items-center gap-1.5">
      <Button variant="outline" size="icon" className="size-11" aria-label="Previous day" onClick={() => go(addDays(date, -1))}>
        <ChevronLeft aria-hidden />
      </Button>
      <Input
        type="date"
        aria-label="Date"
        value={date}
        max={today}
        onChange={(e) => {
          if (e.target.value) go(e.target.value);
        }}
        className="h-11 w-[9.5rem]"
      />
      <Button
        variant="outline"
        size="icon"
        className="size-11"
        aria-label="Next day"
        disabled={date >= today}
        onClick={() => go(addDays(date, 1))}
      >
        <ChevronRight aria-hidden />
      </Button>
      {date !== today ? (
        <Button variant="ghost" className="h-11" onClick={() => go(today)}>
          Today
        </Button>
      ) : null}
      {pending ? <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Loading" /> : null}
    </div>
  );
}
