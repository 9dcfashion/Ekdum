import { StickyNote } from "lucide-react";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatDate } from "@/lib/dates";
import {
  dayMonthLabel,
  daysAgoLabel,
  daysBetween,
  formatRupeesShort,
  inDaysLabel,
  initials,
  maskPhone,
  usualLabel,
} from "@/lib/guests/format";
import { SEGMENT_INFO } from "@/lib/guests/segments";
import type { GuestStats } from "@/lib/guests/types";

export interface GuestProfileCustomer {
  name: string;
  phone: string | null;
  city: string | null;
  birthday: string | null;
  anniversary: string | null;
  notes: string | null;
  marketing_opt_in: boolean;
}

/**
 * The guest at a glance, built from their bills: visits, spend, favourite
 * dishes, when they usually come and when they last came.
 */
export function GuestProfileCard({
  customer,
  stats,
  showOutlets,
}: {
  customer: GuestProfileCustomer;
  stats: GuestStats;
  /** Show the outlets row (the business has more than one outlet). */
  showOutlets: boolean;
}) {
  const usual = usualLabel(stats.usual_weekdays, stats.usual_time_band);
  const favourites = stats.favourites.map((f) => f.name).join(", ");
  const soon = (next: string | null) => {
    if (!next || !stats.as_of) return "";
    const days = daysBetween(stats.as_of, next);
    return days <= 30 ? ` · ${inDaysLabel(days)}` : "";
  };
  const subtitle = [maskPhone(customer.phone), customer.city].filter(Boolean).join(" · ");

  const rows: Array<{ label: string; value: React.ReactNode }> = [
    { label: "Favourites", value: favourites || <Muted>Shows up after a few bills</Muted> },
    { label: "Usually", value: usual ?? <Muted>No pattern yet</Muted> },
    {
      label: "Last visit",
      value: stats.last_visit ? (
        <>
          {daysAgoLabel(stats.days_since_last_visit)}
          <span className="tabular ml-1.5 text-xs font-normal text-muted-foreground">{formatDate(stats.last_visit)}</span>
        </>
      ) : (
        <Muted>No visits yet</Muted>
      ),
    },
    ...(stats.first_visit
      ? [{ label: "First visit", value: <span className="tabular">{formatDate(stats.first_visit)}</span> }]
      : []),
    ...(showOutlets && stats.outlets.length > 0
      ? [
          {
            label: "Outlets",
            value: stats.outlets.map((o) => `${o.name} (${o.visits.toLocaleString("en-IN")})`).join(", "),
          },
        ]
      : []),
    ...(customer.birthday
      ? [{ label: "Birthday", value: `${dayMonthLabel(customer.birthday)}${soon(stats.next_birthday)}` }]
      : []),
    ...(customer.anniversary
      ? [{ label: "Anniversary", value: `${dayMonthLabel(customer.anniversary)}${soon(stats.next_anniversary)}` }]
      : []),
  ];

  return (
    <section aria-label="Guest profile" className="rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className="flex size-12 shrink-0 items-center justify-center rounded-full bg-saffron/20 text-base font-bold text-navy"
        >
          {initials(customer.name)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg leading-tight font-semibold">{customer.name}</p>
          {subtitle ? <p className="tabular truncate text-sm text-muted-foreground">{subtitle}</p> : null}
        </div>
      </div>

      {stats.segments.length > 0 || customer.marketing_opt_in ? (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {stats.segments.map((s) => (
            <StatusBadge key={s} label={SEGMENT_INFO[s].label} tone={SEGMENT_INFO[s].tone} />
          ))}
          {customer.marketing_opt_in ? <StatusBadge tone="green" label="Said yes to offers" /> : null}
        </div>
      ) : null}

      <div className="mt-4 grid grid-cols-3 gap-2">
        <Tile label="Visits" value={stats.visits.toLocaleString("en-IN")} />
        <Tile label="Spent" value={formatRupeesShort(stats.spend_paise)} />
        <Tile label="Avg. bill" value={stats.visits > 0 ? formatRupeesShort(stats.avg_bill_paise) : "-"} />
      </div>

      <dl className="mt-4 grid gap-2.5 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="min-w-0 font-medium break-words">{row.value}</dd>
          </div>
        ))}
      </dl>

      {customer.notes ? (
        <div className="mt-4 flex gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
          <StickyNote className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p className="min-w-0 break-words whitespace-pre-line">
            <span className="sr-only">Note: </span>
            {customer.notes}
          </p>
        </div>
      ) : null}
    </section>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg bg-muted px-3 py-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="tabular truncate text-base font-bold">{value}</p>
    </div>
  );
}

function Muted({ children }: { children: React.ReactNode }) {
  return <span className="font-normal text-muted-foreground">{children}</span>;
}
