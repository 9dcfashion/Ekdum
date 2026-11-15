import Link from "next/link";
import { Logo } from "@/components/brand";
import { NineAgentsCredit } from "@/components/nine-agents";
import { MobileMenu } from "./mobile-menu";
import { NAV_LINKS } from "./site";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-white/85 backdrop-blur-md supports-[backdrop-filter]:bg-white/70">
      <div className="relative mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:h-[72px] sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Logo className="h-6 sm:h-8" />
          <span aria-hidden className="hidden h-6 w-px bg-border sm:block lg:hidden xl:block" />
          <NineAgentsCredit prefix="by" suffix="" className="hidden text-[13px] text-navy/60 sm:inline-flex lg:hidden xl:inline-flex" />
        </div>
        <nav aria-label="Main" className="hidden lg:block">
          <ul className="flex items-center gap-1">
            {NAV_LINKS.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className="rounded-lg px-3 py-2 text-[15px] font-semibold text-navy/70 transition-colors hover:text-navy"
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex items-center gap-2">
          <Link
            href="/login"
            className="hidden h-10 items-center rounded-xl px-4 text-[15px] font-semibold text-navy hover:bg-muted md:inline-flex"
          >
            Sign in
          </Link>
          <Link
            href="/signup"
            className="inline-flex h-10 items-center rounded-xl bg-navy px-4 text-sm font-bold text-white shadow-sm transition-colors hover:bg-navy/90 sm:h-11 sm:px-5 sm:text-[15px]"
          >
            Start free
          </Link>
          <MobileMenu />
        </div>
      </div>
    </header>
  );
}
