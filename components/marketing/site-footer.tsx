import Link from "next/link";
import { Logo, TAGLINE } from "@/components/brand";
import { NineAgentsCredit } from "@/components/nine-agents";
import { LEGAL_LINKS, NAV_LINKS } from "./site";

export function SiteFooter() {
  return (
    <footer className="border-t bg-canvas">
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          <Logo className="h-8" />
          <p className="mt-4 text-xl font-bold tracking-tight">{TAGLINE}</p>
          <p className="mt-2 max-w-sm text-sm text-muted-foreground">
            Billing, stock, staff and daily sales for Indian shops, cafés and quick-service restaurants, on one simple
            panel.
          </p>
        </div>
        <nav aria-label="Product">
          <h2 className="text-sm font-bold">Product</h2>
          <ul className="mt-3 space-y-1 text-[15px] text-muted-foreground">
            {NAV_LINKS.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="inline-block py-1 hover:text-navy hover:underline">
                  {link.label}
                </Link>
              </li>
            ))}
            <li>
              <Link href="/login" className="inline-block py-1 hover:text-navy hover:underline">
                Sign in
              </Link>
            </li>
            <li>
              <Link href="/signup" className="inline-block py-1 hover:text-navy hover:underline">
                Start free
              </Link>
            </li>
          </ul>
        </nav>
        <nav aria-label="Company and legal">
          <h2 className="text-sm font-bold">Company</h2>
          <ul className="mt-3 space-y-1 text-[15px] text-muted-foreground">
            {LEGAL_LINKS.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="inline-block py-1 hover:text-navy hover:underline">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <div className="border-t">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-5 sm:px-6">
          <NineAgentsCredit prefix="Sethly is a" className="text-sm text-muted-foreground" />
          <p className="text-xs text-muted-foreground">Made in India for Indian businesses.</p>
        </div>
      </div>
    </footer>
  );
}
