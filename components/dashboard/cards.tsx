import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** A dashboard card: title, optional link, content. */
export function DashCard({
  title,
  description,
  href,
  linkLabel,
  className,
  children,
}: {
  title: string;
  description?: React.ReactNode;
  href?: string;
  linkLabel?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("flex min-w-0 flex-col rounded-2xl border bg-card p-4 shadow-xs sm:p-5", className)}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold">{title}</h2>
          {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
        </div>
        {href ? (
          <Link href={href} className="-my-1 inline-flex h-8 shrink-0 items-center gap-0.5 rounded-lg px-2 text-xs font-semibold text-navy hover:bg-muted">
            {linkLabel ?? "View"} <ArrowRight className="size-3" aria-hidden />
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}

/** The four headline numbers. */
export function KpiTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="min-w-0 rounded-2xl border bg-card p-4 shadow-xs">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="tabular mt-1 truncate text-2xl font-semibold tracking-tight" title={value}>
        {value}
      </p>
      {hint ? <p className="tabular mt-0.5 truncate text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** Small secondary figure under the headline tiles. */
export function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-xl border bg-card px-3.5 py-2.5 shadow-xs">
      <dt className="truncate text-xs text-muted-foreground">{label}</dt>
      <dd className="tabular mt-0.5 truncate text-[15px] font-semibold">{value}</dd>
    </div>
  );
}

export function Muted({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

/** A label, a figure and a proportion bar. */
export function BarRow({ label, value, sub, share }: { label: string; value: string; sub?: string; share: number }) {
  const pct = Number.isFinite(share) ? Math.min(Math.max(share, 0), 1) * 100 : 0;
  return (
    <li>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 truncate">{label}</span>
        <span className="tabular shrink-0 font-medium">{value}</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div className="h-full rounded-full bg-[var(--chart-1)]" style={{ width: `${pct > 0 ? Math.max(pct, 2) : 0}%` }} />
      </div>
      {sub ? <p className="tabular mt-0.5 text-xs text-muted-foreground">{sub}</p> : null}
    </li>
  );
}

/** The headline: money in for the chosen period, on a navy card. */
export function SalesHero({
  label,
  total,
  stats,
}: {
  label: string;
  total: string;
  stats: Array<{ label: string; value: string }>;
}) {
  return (
    <section aria-label="Sales summary" className="relative mb-5 overflow-hidden rounded-3xl bg-navy p-5 text-white shadow-md sm:p-6">
      {/* The logo's tile grid, as a quiet corner motif. */}
      <div aria-hidden className="pointer-events-none absolute -top-6 -right-6 grid grid-cols-3 gap-1.5 opacity-90">
        {["bg-saffron", "bg-saffron", "bg-saffron", "bg-saffron", "bg-white/10", "bg-mint", "bg-white/10", "bg-white/10", "bg-white/10"].map((c, i) => (
          <span key={i} className={cn("size-8 rounded-lg sm:size-10", c)} />
        ))}
      </div>
      <p className="relative text-sm font-medium text-white/70">{label}</p>
      <p className="tabular relative mt-1 text-4xl font-extrabold tracking-tight sm:text-5xl" title={total}>
        {total}
      </p>
      <dl className="relative mt-5 grid grid-cols-3 gap-3 border-t border-white/15 pt-4">
        {stats.map((s) => (
          <div key={s.label} className="min-w-0">
            <dt className="truncate text-xs text-white/65">{s.label}</dt>
            <dd className="tabular mt-0.5 truncate text-base font-bold sm:text-lg">{s.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
