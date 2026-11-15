import Link from "next/link";
import { cn } from "@/lib/utils";
import { GAP, MARK, RADIUS, TILE, TILES, WORDMARK, WORD_H, WORD_W, BRAND_COLORS, tileColour } from "./brand-paths";
import { NineAgentsCredit } from "@/components/nine-agents";

export { BRAND_COLORS };

/*
 * The Sethly logo, drawn inline so it stays sharp at every size and can turn
 * white on dark backgrounds. Mark: a 3x3 grid of rounded tiles (orange, navy, one teal).
 */

function Tiles({ light }: { light: boolean }) {
  return (
    <>
      {TILES.map(([x, y, tone]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={TILE} height={TILE} rx={RADIUS} fill={tileColour(tone, light)} />
      ))}
    </>
  );
}

/** The 3x3 tile mark on its own. Size it with a `size-*` class. */
export function LogoMark({ className, tone = "dark" }: { className?: string; tone?: "dark" | "light" }) {
  return (
    <svg viewBox={`0 0 ${MARK} ${MARK}`} className={cn("size-8 shrink-0", className)} aria-hidden focusable="false">
      <Tiles light={tone === "light"} />
    </svg>
  );
}

/** Mark + "sethly" wordmark. Height comes from the `h-*` class (default h-7). */
export function Logo({
  className,
  href = "/",
  tone = "dark",
  label = "Sethly home",
}: {
  className?: string;
  href?: string | null;
  tone?: "dark" | "light";
  label?: string;
}) {
  const light = tone === "light";
  const svg = (
    <svg
      viewBox={`0 0 ${MARK + GAP + WORD_W} ${WORD_H}`}
      className={cn("block h-7 w-auto shrink-0", className)}
      role="img"
      aria-label="Sethly"
      focusable="false"
    >
      <Tiles light={light} />
      <path
        transform={`translate(${MARK + GAP} 0)`}
        fill={light ? "#FFFFFF" : BRAND_COLORS.navy}
        fillRule="evenodd"
        d={WORDMARK}
      />
    </svg>
  );
  return href ? (
    <Link href={href} aria-label={label} className="inline-flex shrink-0 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
      {svg}
    </Link>
  ) : (
    svg
  );
}

export function PoweredBy({ className }: { className?: string }) {
  return (
    <p className={cn("text-xs text-muted-foreground", className)}>
      <NineAgentsCredit prefix="Made by" suffix="" />
    </p>
  );
}

export const TAGLINE = "Business, made simple.";
