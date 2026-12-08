import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/*
 * Phone and small-tablet replacement for wide tables. Pair it with the table:
 *
 *   <MobileList>…<MobileListItem /></MobileList>      // shown below md
 *   <div className="hidden md:block">…<Table /></div> // shown from md up
 *
 * Each row is one big tap target: title on the left, the key figure on the right,
 * small details underneath.
 */

export function MobileList({ children, className, label }: { children: React.ReactNode; className?: string; label?: string }) {
  return (
    <ul aria-label={label} className={cn("grid gap-2 md:hidden", className)}>
      {children}
    </ul>
  );
}

export function MobileListItem({
  href,
  media,
  title,
  subtitle,
  value,
  valueHint,
  badges,
  details,
  actions,
  className,
}: {
  /** Whole row links here when set. */
  href?: string;
  /** A small picture before the title (e.g. a product photo). */
  media?: React.ReactNode;
  title: React.ReactNode;
  /** One short line under the title (number, phone, date…). */
  subtitle?: React.ReactNode;
  /** The figure that matters most, right-aligned (amount, stock…). */
  value?: React.ReactNode;
  valueHint?: React.ReactNode;
  /** Status badges, shown under the subtitle. */
  badges?: React.ReactNode;
  /** Extra label/value pairs in a compact grid. */
  details?: Array<{ label: string; value: React.ReactNode }>;
  /** Buttons along the bottom. Only for rows without `href` (no buttons inside a link). */
  actions?: React.ReactNode;
  className?: string;
}) {
  const body = (
    <>
      <div className="flex items-start gap-3">
        {media}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] leading-snug font-semibold">{title}</p>
          {subtitle ? <p className="mt-0.5 truncate text-sm text-muted-foreground">{subtitle}</p> : null}
        </div>
        {value !== undefined || valueHint ? (
          <div className="shrink-0 text-right">
            {value !== undefined ? <p className="tabular text-[15px] font-semibold">{value}</p> : null}
            {valueHint ? <p className="tabular mt-0.5 text-xs text-muted-foreground">{valueHint}</p> : null}
          </div>
        ) : null}
        {href ? <ChevronRight className="mt-0.5 size-5 shrink-0 text-muted-foreground/70" aria-hidden /> : null}
      </div>
      {badges ? <div className="mt-2 flex flex-wrap items-center gap-1.5">{badges}</div> : null}
      {details && details.length > 0 ? (
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t pt-3 text-sm">
          {details.map((d) => (
            <div key={d.label} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{d.label}</dt>
              <dd className="tabular truncate font-medium">{d.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {actions && !href ? <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3">{actions}</div> : null}
    </>
  );

  const base = "block rounded-xl border bg-card p-4 shadow-xs";
  return (
    <li className={className}>
      {href ? (
        <Link
          href={href}
          className={cn(
            base,
            "transition-colors outline-none hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 active:bg-muted/60",
          )}
        >
          {body}
        </Link>
      ) : (
        <div className={base}>{body}</div>
      )}
    </li>
  );
}
