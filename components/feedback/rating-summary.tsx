import Link from "next/link";
import { Star } from "lucide-react";
import type { FeedbackSummary, StarKey } from "@/lib/feedback/types";
import { StarRating } from "./stars";

const STARS: StarKey[] = ["5", "4", "3", "2", "1"];

function percent(n: number, total: number): number {
  return total > 0 ? Math.round((n / total) * 100) : 0;
}

/**
 * The average rating and how the stars are spread. One hue (saffron, like the stars), bars as a
 * share of all ratings, every figure also written out as text so nothing depends on colour.
 */
export function RatingSummary({ summary, lowHref }: { summary: FeedbackSummary; lowHref: string }) {
  const { count, average, low_count: low, distribution } = summary;
  return (
    <section aria-label="Rating summary" className="mb-5 grid gap-3 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
      <div className="flex flex-col justify-between gap-3 rounded-xl border bg-card p-4 sm:p-5">
        <div>
          <p className="text-xs text-muted-foreground">Average rating</p>
          <p className="mt-1 flex items-baseline gap-2">
            <span className="tabular text-4xl leading-none font-bold">{average === null ? "–" : average.toFixed(1)}</span>
            <span className="text-sm text-muted-foreground">out of 5</span>
          </p>
          {average !== null ? (
            <StarRating
              rating={average}
              size="lg"
              label={`Average ${average.toFixed(1)} out of 5 stars`}
              className="mt-2"
            />
          ) : null}
          <p className="mt-2 text-sm text-muted-foreground">
            From <span className="tabular font-medium text-foreground">{count}</span> {count === 1 ? "rating" : "ratings"}
          </p>
        </div>
        {low > 0 ? (
          <Link
            href={lowHref}
            className="inline-flex min-h-11 items-center justify-between gap-2 rounded-lg border px-3 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <span>Low ratings (1–3 stars)</span>
            <span className="tabular font-semibold">{low}</span>
          </Link>
        ) : (
          <p className="text-sm text-muted-foreground">No low ratings in these dates.</p>
        )}
      </div>

      <div className="rounded-xl border bg-card p-4 sm:p-5">
        <h2 className="mb-4 text-sm font-semibold">How guests rated</h2>
        <ul className="grid gap-3">
          {STARS.map((star) => {
            const n = distribution[star];
            const share = percent(n, count);
            const label = `${star} ${star === "1" ? "star" : "stars"}: ${n} ${n === 1 ? "rating" : "ratings"} (${share}%)`;
            return (
              <li key={star} title={label} className="grid grid-cols-[2.25rem_minmax(0,1fr)_5.5rem] items-center gap-3 text-sm">
                <span className="sr-only">{label}</span>
                <span aria-hidden className="tabular inline-flex items-center gap-1 font-medium">
                  {star}
                  <Star className="size-3.5 fill-saffron text-saffron" />
                </span>
                <span aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
                  {n > 0 ? (
                    <span className="block h-full min-w-1 rounded-full bg-saffron" style={{ width: `${share}%` }} />
                  ) : null}
                </span>
                <span aria-hidden className="tabular text-right text-muted-foreground">
                  <span className="font-medium text-foreground">{n}</span> · {share}%
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
