import Link from "next/link";
import { GUEST_SEGMENTS, SEGMENT_INFO, segmentChipLabel, type GuestSegment, type SegmentCounts } from "@/lib/guests/segments";
import { cn } from "@/lib/utils";

/**
 * The guest groups as a row of tappable chips with their counts. On phones the
 * row scrolls sideways; from `sm` up it wraps.
 */
export function SegmentChips({
  active,
  counts,
  hrefs,
}: {
  active: GuestSegment;
  counts: SegmentCounts;
  /** Where each chip goes (keeps the other filters). */
  hrefs: Record<GuestSegment, string>;
}) {
  return (
    <nav
      aria-label="Guest groups"
      className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0"
    >
      {GUEST_SEGMENTS.map((segment) => {
        const selected = segment === active;
        return (
          <Link
            key={segment}
            href={hrefs[segment]}
            scroll={false}
            aria-current={selected ? "page" : undefined}
            title={SEGMENT_INFO[segment].rule}
            className={cn(
              "inline-flex h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              selected ? "border-navy bg-navy text-white" : "bg-card hover:bg-muted",
            )}
          >
            {segmentChipLabel(segment)}
            <span
              className={cn(
                "tabular rounded-full px-2 py-0.5 text-xs font-semibold",
                selected ? "bg-white/15 text-white" : "bg-muted text-muted-foreground",
              )}
            >
              {counts[segment].toLocaleString("en-IN")}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
