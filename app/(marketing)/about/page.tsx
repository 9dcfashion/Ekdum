import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { TAGLINE } from "@/components/brand";
import { PLACEHOLDER } from "@/components/marketing/legal-page";

export const metadata: Metadata = {
  title: "About",
  description:
    "Sethly runs Indian shops, cafés and quick-service restaurants from one panel, made by Nine Agents. What we are building, and what is in the product today.",
  alternates: { canonical: "/about" },
};

const TODAY: Array<{ title: string; items: string[] }> = [
  {
    title: "For every business",
    items: [
      "GST billing and POS, with thermal and A4 printing",
      "Inventory with a stock ledger and low-stock alerts",
      "Purchase bills with photo attachments",
      "Staff logins with roles and permissions",
      "Digital receipts by email and WhatsApp",
      "A courier dispatch log with photo proof",
      "An owner dashboard and CSV reports",
    ],
  },
  {
    title: "For cafés and quick-service restaurants",
    items: [
      "Counter, token and table orders, with captain phones and KOTs",
      "A kitchen screen by station, and a pickup screen for tokens",
      "A live QR menu on every table: add today's special, change a price or mark a dish sold out, and the next scan shows it",
      "Split bills, tabs, a UPI payment link at the table and an optional service charge",
      "A day close with a cash count and a night report on WhatsApp, and a home screen with the day at a glance",
      "A guest list with groups, WhatsApp offers to guests who said yes (each with a link to stop them), reward points spent on real dishes, and ratings with your Google review link for every guest",
      "Recipes, food cost, wastage, what's selling and what isn't, and stock transfers between outlets",
    ],
  },
];

export default function AboutPage() {
  return (
    <article className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6 lg:py-16">
      <p className="font-mono text-xs font-semibold tracking-[0.18em] text-brand uppercase">About Sethly</p>
      <h1 className="mt-3 text-4xl leading-tight font-black tracking-tight sm:text-6xl">{TAGLINE}</h1>

      <div className="mt-8 space-y-5 text-lg leading-relaxed text-foreground/80">
        <p>
          Sethly runs Indian shops, cafés and quick-service restaurants from one panel. The idea is simple: an owner
          should be able to run billing, stock, staff and the rest from one place, instead of five tools that do not
          talk to each other.
        </p>
        <p>
          We started with the part that has to be right every single day: GST billing at the counter. It has to be
          fast, it has to get the tax right, and it has to keep working when the internet does not. Cafés and
          quick-service restaurants came next, starting with what a busy Friday night needs: orders that reach the
          kitchen, bills that reach the guest, and guests who come back.
        </p>
      </div>

      <h2 className="mt-12 text-2xl font-bold tracking-tight">What is in the product today</h2>
      {TODAY.map((group) => (
        <section key={group.title} aria-label={group.title}>
          <h3 className="mt-6 text-lg font-semibold">{group.title}</h3>
          <ul className="mt-3 list-disc space-y-2 pl-5 leading-relaxed text-foreground/80 marker:text-brand">
            {group.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ))}
      <p className="mt-4 text-sm text-muted-foreground">
        More about the café tools on the{" "}
        <Link href="/restaurants" className="font-semibold text-brand underline-offset-4 hover:underline">
          page for cafés
        </Link>
        .
      </p>

      <h2 className="mt-12 text-2xl font-bold tracking-tight">What comes next</h2>
      <p className="mt-4 leading-relaxed text-foreground/80">
        For shops: Shopify listings and orders, orders from your own website, courier pickup booking and reading supplier
        bills from a photo. For cafés: Swiggy and Zomato orders once they approve Sethly, a payment gateway that marks
        bills paid on its own, replying to Google reviews from Sethly, tickets printed straight to kitchen printers, table
        bookings, a prepaid wallet, and reward levels with referrals. None of these are available yet, and we would rather say that plainly than put them on a feature
        list.
      </p>

      <h2 className="mt-12 text-2xl font-bold tracking-tight">Who is behind it</h2>
      <p className="mt-4 leading-relaxed text-foreground/80">
        Sethly is made by Nine Agents, an applied AI studio from India. It is our own product. Sethly is in beta, and early access is free while it is.
      </p>
      <dl className="mt-4 grid gap-3 rounded-2xl border bg-muted/40 p-5 text-sm sm:grid-cols-[10rem_minmax(0,1fr)]">
        <dt className="font-semibold">Company</dt>
        <dd className="text-muted-foreground">{PLACEHOLDER.company}</dd>
        <dt className="font-semibold">Registered address</dt>
        <dd className="text-muted-foreground">{PLACEHOLDER.address}</dd>
        <dt className="font-semibold">Contact</dt>
        <dd className="text-muted-foreground">{PLACEHOLDER.email}</dd>
      </dl>
      <p className="mt-2 text-xs text-muted-foreground">Details in [square brackets] are still to be filled in.</p>

      <div className="mt-10">
        <Link
          href="/signup"
          className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-brand px-6 text-base font-semibold text-white transition-colors hover:bg-brand/90"
        >
          Start free <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
    </article>
  );
}
