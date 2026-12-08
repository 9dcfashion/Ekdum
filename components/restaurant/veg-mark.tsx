import type { FoodType } from "@/lib/types/db";
import { cn } from "@/lib/utils";

/**
 * Colours of the marks Indian menus and packs use (FSSAI): green for veg, brown for non-veg.
 * There is no official egg mark; yellow is the common convention.
 */
const MARKS: Record<FoodType, { label: string; color: string }> = {
  veg: { label: "Veg", color: "#15803d" },
  non_veg: { label: "Non-veg", color: "#8a3a12" },
  egg: { label: "Contains egg", color: "#ca8a04" },
};

const SIZES = { sm: "size-3.5", md: "size-[18px]" } as const;

/**
 * The veg / non-veg / egg mark shown next to a dish: a square outline with a dot inside,
 * or a triangle for non-veg (so the two still differ on a black-and-white printout).
 * Renders nothing for products that are not food.
 */
export function VegMark({
  type,
  size = "sm",
  className,
}: {
  type: FoodType | null | undefined;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const mark = type ? MARKS[type] : undefined;
  if (!type || !mark) return null;
  return (
    <svg
      viewBox="0 0 16 16"
      role="img"
      aria-label={mark.label}
      className={cn("inline-block shrink-0 align-middle", SIZES[size], className)}
    >
      <title>{mark.label}</title>
      <rect x="0.75" y="0.75" width="14.5" height="14.5" rx="2" fill="#ffffff" stroke={mark.color} strokeWidth="1.5" />
      {type === "non_veg" ? (
        <path d="M8 3.6 12.4 11.4H3.6Z" fill={mark.color} />
      ) : (
        <circle cx="8" cy="8" r="3.6" fill={mark.color} />
      )}
    </svg>
  );
}
