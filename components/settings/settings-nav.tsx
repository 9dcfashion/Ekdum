"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useShellData } from "@/components/app/topbar";
import { activeSettingsHref, settingsNavItems, showRestaurantSettings } from "@/lib/settings/nav";
import { cn } from "@/lib/utils";

/** Settings sub-navigation: scrolling chips on phones, wrapping tabs from the sm breakpoint up. */
export function SettingsNav() {
  const pathname = usePathname();
  const shell = useShellData();
  const active = activeSettingsHref(pathname);
  const items = settingsNavItems({
    restaurant: showRestaurantSettings(shell?.businessType, shell?.outlets.map((o) => o.kind) ?? []),
    activeHref: active,
  });

  return (
    <div className="no-print mb-6">
      {/* Phones: one row of chips that scrolls sideways, so every section stays one tap away. */}
      <nav aria-label="Settings sections" className="-mx-4 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:hidden">
        <ul className="flex gap-2">
          {items.map((item) => {
            const isActive = item.href === active;
            return (
              <li key={item.href} className="shrink-0">
                <Link
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "inline-flex h-9 items-center rounded-full border px-3.5 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    isActive ? "border-navy bg-navy text-white" : "bg-card text-muted-foreground",
                  )}
                >
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <nav aria-label="Settings sections" className="hidden flex-wrap gap-x-1 gap-y-0.5 border-b sm:flex">
        {items.map((item) => {
          const isActive = item.href === active;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "-mb-px rounded-t-md border-b-2 px-2.5 py-2 text-sm whitespace-nowrap outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                isActive
                  ? "border-saffron font-semibold text-navy"
                  : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
              )}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
