import Link from "next/link";
import {
  BarChart3,
  ChefHat,
  ClipboardList,
  MoonStar,
  Plus,
  TrendingDown,
  TrendingUp,
  UtensilsCrossed,
  Minus,
  type LucideIcon,
} from "lucide-react";
import { formatINR } from "@/lib/money";
import type { Comparison } from "@/lib/reports/restaurant-dashboard";
import { cn } from "@/lib/utils";

/** The headline: the day's sales against last week, on a navy card (like the shop's SalesHero). */
export function RestaurantHero({
  label,
  total,
  comparison,
  stats,
}: {
  label: string;
  total: string;
  comparison: Comparison;
  stats: Array<{ label: string; value: string; hint?: string }>;
}) {
  const { direction, percent } = comparison;
  const Icon = direction === "up" ? TrendingUp : direction === "down" ? TrendingDown : Minus;
  // A short chip ("Up 19%") and the plain sentence next to it, which may wrap on a phone.
  const chip = percent === null ? null : direction === "same" ? "Same" : `${direction === "up" ? "Up" : "Down"} ${Math.abs(percent)}%`;
  const text =
    percent === null
      ? direction === "same"
        ? `No sales ${comparison.label} either.`
        : `No sales ${comparison.label} to compare with.`
      : `vs ${formatINR(comparison.basePaise)} ${comparison.label}`;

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
      <p className="relative mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 pr-16 text-xs sm:pr-0">
        {chip ? (
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 font-semibold",
              direction === "up" ? "bg-mint/20 text-mint" : direction === "down" ? "bg-saffron/20 text-saffron" : "bg-white/10 text-white/80",
            )}
          >
            <Icon className="size-3.5 shrink-0" aria-hidden />
            {chip}
          </span>
        ) : null}
        <span className="tabular text-white/70">{text}</span>
      </p>
      <dl className="relative mt-5 grid grid-cols-3 gap-3 border-t border-white/15 pt-4">
        {stats.map((s) => (
          <div key={s.label} className="min-w-0">
            <dt className="truncate text-xs text-white/65">{s.label}</dt>
            <dd className="tabular mt-0.5 truncate text-base font-bold sm:text-lg">{s.value}</dd>
            {s.hint ? <dd className="tabular truncate text-[11px] text-white/55">{s.hint}</dd> : null}
          </div>
        ))}
      </dl>
    </section>
  );
}

interface Action {
  href: string;
  label: string;
  icon: LucideIcon;
  perms: string[];
  tint: string;
}

const ACTIONS: Action[] = [
  { href: "/app/orders/new", label: "New order", icon: Plus, perms: ["orders.take"], tint: "" },
  { href: "/app/orders", label: "Orders", icon: ClipboardList, perms: ["orders.take"], tint: "bg-navy/10 text-navy" },
  { href: "/app/kitchen", label: "Kitchen", icon: ChefHat, perms: ["kitchen.use"], tint: "bg-saffron/15 text-[#b85f00]" },
  { href: "/app/day-close", label: "Day close", icon: MoonStar, perms: ["day.close"], tint: "bg-violet-100 text-violet-700" },
  { href: "/app/menu", label: "Menu", icon: UtensilsCrossed, perms: ["menu.manage", "products.view"], tint: "bg-mint/15 text-[#0b7f76]" },
  { href: "/app/reports", label: "Reports", icon: BarChart3, perms: ["reports.view"], tint: "bg-sky-100 text-sky-700" },
];

/** The everyday jobs of a café as big tiles. Hidden ones are the ones this role can't do. */
export function RestaurantQuickActions({ permissions }: { permissions: string[] }) {
  const allowed = new Set(permissions);
  const actions = ACTIONS.filter((a) => a.perms.some((p) => allowed.has(p)));
  if (actions.length === 0) return null;

  return (
    <nav aria-label="Shortcuts" className="mb-5">
      <ul className="grid grid-cols-3 gap-2.5 sm:gap-3 lg:grid-cols-6">
        {actions.map((a) => {
          const primary = a.href === "/app/orders/new";
          return (
            <li key={a.href}>
              <Link
                href={a.href}
                className={cn(
                  "flex h-full min-h-[92px] flex-col items-center justify-center gap-2 rounded-2xl border bg-card p-3 text-center text-[13px] leading-tight font-semibold shadow-xs transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.98] sm:text-sm",
                  primary ? "border-saffron bg-saffron text-navy hover:bg-saffron/90" : "bg-card hover:bg-muted/50",
                )}
              >
                <span className={cn("flex size-11 items-center justify-center rounded-xl", primary ? "bg-white/30 text-navy" : a.tint)}>
                  <a.icon className="size-[22px]" aria-hidden />
                </span>
                {a.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
