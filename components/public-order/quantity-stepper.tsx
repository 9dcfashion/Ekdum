"use client";

import { Minus, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * − 2 + with 44 px (or 48 px) buttons. With `min={0}` the minus button turns into a bin at 1,
 * so taking the last one out of the cart is clear.
 */
export function QuantityStepper({
  value,
  min,
  max,
  onChange,
  label,
  size = "md",
  disabled = false,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  /** What is counted, for screen readers ("Masala Chai"). */
  label: string;
  size?: "md" | "lg";
  disabled?: boolean;
}) {
  const button = cn(
    "flex items-center justify-center outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-40",
    size === "lg" ? "size-12" : "size-11",
  );
  const removes = min === 0 && value <= 1;
  return (
    <div className="flex shrink-0 items-center rounded-xl border bg-background">
      <button
        type="button"
        aria-label={removes ? `Remove ${label}` : `One less ${label}`}
        disabled={disabled || value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
        className={cn(button, "rounded-l-xl")}
      >
        {removes ? <Trash2 className="size-4.5" aria-hidden /> : <Minus className="size-5" aria-hidden />}
      </button>
      <span className={cn("tabular text-center font-semibold", size === "lg" ? "w-9 text-lg" : "w-7 text-base")} aria-live="polite">
        <span className="sr-only">{label}: </span>
        {value}
      </span>
      <button
        type="button"
        aria-label={`One more ${label}`}
        disabled={disabled || value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
        className={cn(button, "rounded-r-xl")}
      >
        <Plus className="size-5" aria-hidden />
      </button>
    </div>
  );
}
