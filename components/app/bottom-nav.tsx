"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGrid } from "lucide-react";
import { cn } from "@/lib/utils";
import { NEW_BILL, allowedItems, canBill, isActivePath, type NavItem } from "./nav";
import { MoreSheet, type ShellData } from "./topbar";

// The sections people open most, in order. Up to four fill the bar around the New bill button.
const PREFERRED = ["/app/dashboard", "/app/sales", "/app/inventory", "/app/purchases", "/app/products", "/app/shipments", "/app/customers"];

function pickTabs(permissions: string[], count: number): NavItem[] {
  const items = allowedItems(permissions);
  const byHref = new Map(items.map((i) => [i.href, i]));
  return PREFERRED.map((href) => byHref.get(href)).filter((i): i is NavItem => !!i).slice(0, count);
}

function Tab({ item, active }: { item: NavItem; active: boolean }) {
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-semibold outline-none focus-visible:bg-muted",
        active ? "text-navy" : "text-muted-foreground",
      )}
    >
      <span className={cn("flex h-7 w-12 items-center justify-center rounded-full transition-colors", active && "bg-navy text-white")}>
        <item.icon className="size-5" aria-hidden />
      </span>
      {item.label}
    </Link>
  );
}

/** Phone bottom bar: the main sections, a big New bill button in the middle, and "More". */
export function BottomNav({ data }: { data: ShellData }) {
  const pathname = usePathname();
  const bill = canBill(data.permissions);
  const tabs = pickTabs(data.permissions, bill ? 3 : 4);
  const left = bill ? tabs.slice(0, 2) : tabs;
  const right = bill ? tabs.slice(2) : [];

  return (
    <nav
      aria-label="Quick navigation"
      className="no-print fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgb(25_29_61/0.06)] backdrop-blur md:hidden"
    >
      <ul className="mx-auto grid max-w-lg grid-cols-5 items-stretch">
        {left.map((t) => (
          <li key={t.href}>
            <Tab item={t} active={isActivePath(pathname, t.href)} />
          </li>
        ))}
        {bill ? (
          <li className="flex justify-center">
            <Link
              href={NEW_BILL.href}
              className="-mt-5 flex flex-col items-center gap-1 text-[11px] font-semibold text-navy outline-none"
            >
              <span className="flex size-14 items-center justify-center rounded-2xl bg-saffron text-navy shadow-lg ring-4 ring-background transition-transform active:scale-95">
                <NEW_BILL.icon className="size-7" aria-hidden />
              </span>
              {NEW_BILL.label}
            </Link>
          </li>
        ) : null}
        {right.map((t) => (
          <li key={t.href}>
            <Tab item={t} active={isActivePath(pathname, t.href)} />
          </li>
        ))}
        {/* Keep "More" in the last column even when there are fewer tabs. */}
        {Array.from({ length: Math.max(0, 4 - (left.length + right.length + (bill ? 1 : 0))) }, (_, i) => (
          <li key={`spacer-${i}`} aria-hidden />
        ))}
        <li>
          <MoreSheet
            data={data}
            trigger={
              <button
                type="button"
                className="flex h-16 w-full flex-col items-center justify-center gap-1 text-[11px] font-semibold text-muted-foreground outline-none focus-visible:bg-muted"
              >
                <span className="flex h-7 w-12 items-center justify-center rounded-full">
                  <LayoutGrid className="size-5" aria-hidden />
                </span>
                More
              </button>
            }
          />
        </li>
      </ul>
    </nav>
  );
}
