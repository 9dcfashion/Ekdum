import { CalendarCheck, CircleAlert } from "lucide-react";
import { formatDayLabel, formatTimeIST, type SinceCloseChange } from "@/lib/day-close/summary";
import type { DayCloseRecord } from "@/lib/day-close/types";
import { formatINR, formatQty } from "@/lib/money";
import { CashDifferenceBadge } from "./cash-badge";

/** A closed day: the cash count as stored, who closed it and when, and the note. */
export function ClosedDayCard({
  close,
  recipients,
  changes = [],
  children,
}: {
  close: DayCloseRecord;
  /** Where night reports go now (worded), or null. */
  recipients: string | null;
  /** What differs between the saved numbers and the same day now (empty when nothing changed). */
  changes?: SinceCloseChange[];
  /** The cash breakdown of the stored snapshot. */
  children?: React.ReactNode;
}) {
  return (
    <section aria-labelledby="closed-title" className="rounded-2xl border border-emerald-200 bg-card p-4 shadow-xs sm:p-5">
      <div className="mb-4 flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
          <CalendarCheck className="size-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 id="closed-title" className="font-semibold">
            Day closed
          </h2>
          <p className="text-xs text-muted-foreground">
            {formatDayLabel(close.close_date)} · closed by {close.closed_by_name ?? "a former staff member"} at{" "}
            {formatTimeIST(close.created_at)}
          </p>
        </div>
      </div>

      {children}

      <dl className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-muted px-3 py-2.5">
          <dt className="text-xs text-muted-foreground">Cash counted</dt>
          <dd className="tabular text-lg font-semibold">{formatINR(close.counted_cash_paise)}</dd>
        </div>
        <div className="rounded-xl bg-muted px-3 py-2.5">
          <dt className="text-xs text-muted-foreground">Expected</dt>
          <dd className="tabular text-lg font-semibold">{formatINR(close.expected_cash_paise)}</dd>
        </div>
      </dl>
      <div className="mt-3">
        <CashDifferenceBadge expectedPaise={close.expected_cash_paise} countedPaise={close.counted_cash_paise} />
      </div>

      {close.note ? (
        <blockquote className="mt-4 rounded-xl border-l-4 border-saffron bg-saffron/10 px-3 py-2 text-sm whitespace-pre-line">
          {close.note}
        </blockquote>
      ) : null}

      {changes.length > 0 ? (
        <div role="status" className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="flex items-start gap-2 font-semibold">
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
            Changed since the day was closed
          </p>
          <p className="mt-0.5 text-xs text-amber-900/80">These changes are not in the night report.</p>
          <dl className="mt-2 grid gap-1">
            {changes.map((c) => {
              const show = (v: number) => (c.money ? formatINR(v) : formatQty(v));
              return (
                <div key={c.key} className="flex items-baseline justify-between gap-3">
                  <dt className="min-w-0">{c.label}</dt>
                  <dd className="tabular shrink-0 font-medium">
                    <span className="sr-only">at closing </span>
                    {show(c.atClose)} <span aria-hidden>→</span>
                    <span className="sr-only"> now</span> {show(c.now)}
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>
      ) : null}

      <p className="mt-4 text-xs text-muted-foreground">
        These numbers were saved when the day was closed; bills made later do not change them.
        {recipients ? ` Night reports go to ${recipients}.` : ""}
      </p>
    </section>
  );
}
