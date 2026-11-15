import Link from "next/link";
import { BarChart3, PackagePlus, ScanBarcode, ShoppingBag, Truck, UserPlus, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface Action {
  href: string;
  label: string;
  icon: LucideIcon;
  perm: string;
  tint: string;
}

const ACTIONS: Action[] = [
  { href: "/app/pos", label: "New bill", icon: ScanBarcode, perm: "sales.create", tint: "" },
  { href: "/app/purchases/new", label: "Add purchase", icon: ShoppingBag, perm: "purchases.create", tint: "bg-saffron/15 text-[#b85f00]" },
  { href: "/app/products/new", label: "Add product", icon: PackagePlus, perm: "products.manage", tint: "bg-mint/15 text-[#0b7f76]" },
  { href: "/app/customers/new", label: "Add customer", icon: UserPlus, perm: "customers.manage", tint: "bg-sky-100 text-sky-700" },
  { href: "/app/shipments/new", label: "New shipment", icon: Truck, perm: "shipments.create", tint: "bg-violet-100 text-violet-700" },
  { href: "/app/reports", label: "Reports", icon: BarChart3, perm: "reports.view", tint: "bg-navy/10 text-navy" },
];

/** The everyday jobs as big tiles at the top of Home. Hidden ones are the ones this role can't do. */
export function QuickActions({ permissions }: { permissions: string[] }) {
  const allowed = new Set(permissions);
  const actions = ACTIONS.filter((a) => allowed.has(a.perm));
  if (actions.length === 0) return null;

  return (
    <nav aria-label="Shortcuts" className="mb-5">
      <ul className="grid grid-cols-3 gap-2.5 sm:gap-3 lg:grid-cols-6">
        {actions.map((a) => {
          const primary = a.href === "/app/pos";
          return (
            <li key={a.href}>
              <Link
                href={a.href}
                className={cn(
                  "flex h-full min-h-[92px] flex-col items-center justify-center gap-2 rounded-2xl border bg-card p-3 text-center text-[13px] leading-tight font-semibold shadow-xs transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.98] sm:text-sm",
                  primary ? "border-saffron bg-saffron text-navy hover:bg-saffron/90" : "bg-card hover:bg-muted/50",
                )}
              >
                <span
                  className={cn(
                    "flex size-11 items-center justify-center rounded-xl",
                    primary ? "bg-white/30 text-navy" : a.tint,
                  )}
                >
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
