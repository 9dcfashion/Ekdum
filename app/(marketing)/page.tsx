import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Coffee,
  ExternalLink,
  Globe,
  MapPin,
  MessageCircle,
  Monitor,
  Moon,
  PackageOpen,
  Printer,
  ReceiptText,
  ScanLine,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Star,
  Sun,
  Tablet,
  Truck,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import { TAGLINE } from "@/components/brand";
import { NINE_AGENTS, NineAgentsCredit, NineAgentsMark } from "@/components/nine-agents";
import {
  OrderJourney,
  PickupMock,
  ReviewsMock,
  ScanMock,
  ShopifySyncMock,
  WebsiteMock,
} from "@/components/marketing/future-mocks";
import { JsonLd } from "@/components/marketing/json-ld";
import { JugaadIllustration } from "@/components/marketing/jugaad";
import { BillingMock, ClosingMock, DashboardMock, OfflineChip, PurchaseMock, ShipmentMock } from "@/components/marketing/mocks";
import { PanelHub } from "@/components/marketing/panel-hub";
import { PhoneMock } from "@/components/marketing/phone-mock";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE } from "@/components/marketing/site";
import { absoluteUrl, env } from "@/lib/env";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: { absolute: SITE_TITLE },
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: "/",
    siteName: SITE_NAME,
    locale: "en_IN",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
};

const CONTAINER = "mx-auto w-full max-w-6xl px-4 sm:px-6";
const FOCUS = "outline-none focus-visible:ring-3 focus-visible:ring-ring/60";
const CTA_PRIMARY = cn(
  "inline-flex h-13 items-center justify-center gap-2 rounded-2xl bg-saffron px-7 text-base font-bold text-navy shadow-md shadow-saffron/25 transition-colors hover:bg-saffron/90",
  FOCUS,
);
const CTA_SECONDARY = cn(
  "inline-flex h-13 items-center justify-center gap-2 rounded-2xl border-2 border-navy/15 bg-white px-7 text-base font-bold text-navy transition-colors hover:border-navy/30",
  FOCUS,
);
/** Darker orange for small text on light backgrounds (the brand orange is too light to read). */
const ORANGE_TEXT = "text-[#c46a00]";

function Eyebrow({ children, tone = "dark" }: { children: React.ReactNode; tone?: "dark" | "light" }) {
  return <p className={cn("text-sm font-bold tracking-wide", tone === "light" ? "text-saffron" : ORANGE_TEXT)}>{children}</p>;
}

/** "01 — The jugaad": the page reads as four short chapters. */
function Chapter({ n, children, tone = "dark", className }: { n: number; children: React.ReactNode; tone?: "dark" | "light"; className?: string }) {
  return (
    <p className={cn("flex items-center gap-3 text-sm font-bold", tone === "light" ? "text-white/80" : "text-navy/70", className)}>
      <span className={cn("font-mono", tone === "light" ? "text-saffron" : ORANGE_TEXT)}>0{n}</span>
      <span aria-hidden className="h-px w-8 bg-current opacity-40" />
      <span>
        <span className="sr-only">Chapter {n}: </span>
        {children}
      </span>
    </p>
  );
}

function SectionTitle({ id, children, className }: { id: string; children: React.ReactNode; className?: string }) {
  return (
    <h2 id={id} className={cn("mt-3 text-3xl leading-[1.1] font-extrabold tracking-tight text-balance sm:text-[2.75rem]", className)}>
      {children}
    </h2>
  );
}

/** Small square bullet in the logo's tile shape. */
function TileBullet({ className }: { className?: string }) {
  return <span aria-hidden className={cn("mt-[0.45em] size-2.5 shrink-0 rounded-[3px] bg-saffron", className)} />;
}

/* ------------------------------------------------------------------ Hero */

function Hero() {
  return (
    <section aria-labelledby="hero-title" className="relative overflow-hidden bg-gradient-to-b from-[#fff7ec] via-white to-white">
      <div className={cn(CONTAINER, "grid items-center gap-12 pt-10 pb-16 sm:pt-14 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-8 lg:pt-20 lg:pb-24")}>
        <div className="text-center lg:text-left">
          <p className="inline-flex items-center gap-2 rounded-full border border-saffron/30 bg-white px-3.5 py-1.5 text-sm font-semibold text-navy shadow-xs">
            <span aria-hidden className="size-2 rounded-full bg-mint" />
            Har seth ka smart saathi
          </p>
          <h1 id="hero-title" className="mt-5 text-[2.5rem] leading-[1.04] font-extrabold tracking-tight text-balance sm:text-6xl lg:text-[4.1rem]">
            Run your whole shop from <span className="text-saffron">one panel.</span>
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-lg leading-relaxed text-muted-foreground lg:mx-0">
            GST bills, stock, staff and courier parcels in one place, on the phone, tablet or computer you already have.
            Shopify, website orders and Google reviews are joining the same panel next.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center lg:justify-start">
            <Link href="/signup" className={CTA_PRIMARY}>
              Start free <ArrowRight className="size-5" aria-hidden />
            </Link>
            <Link href="/#story" className={CTA_SECONDARY}>
              See how it works
            </Link>
          </div>
          <ul className="mt-7 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm font-medium text-navy/80 lg:justify-start">
            {["Free while in beta", "No card needed", "Set up in minutes"].map((item) => (
              <li key={item} className="flex items-center gap-1.5">
                <Check className="size-4 text-success" strokeWidth={3} aria-hidden /> {item}
              </li>
            ))}
          </ul>
        </div>

        <div className="relative mx-auto">
          <div aria-hidden className="absolute inset-x-6 top-10 bottom-0 -z-0 rounded-[3rem] bg-saffron/15 blur-2xl" />
          <PhoneMock className="relative mx-auto" />
          <OfflineChip className="absolute -top-3 -left-8 hidden -rotate-3 sm:inline-flex lg:-left-20" />
          <div
            aria-hidden
            className="absolute -right-6 -bottom-4 hidden rotate-2 items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-navy shadow-lg sm:flex lg:-right-20"
          >
            <span className="flex size-6 items-center justify-center rounded-full bg-mint/20 text-[#0b7f76]">
              <MessageCircle className="size-3.5" />
            </span>
            Bill sent on WhatsApp
          </div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------ Trust strip */

const TRUST = [
  { icon: ReceiptText, label: "GST-ready bills" },
  { icon: WifiOff, label: "Bills even offline" },
  { icon: MapPin, label: "Data stored in India" },
  { icon: Smartphone, label: "Phone, tablet, PC" },
];

function TrustStrip() {
  return (
    <section aria-label="Highlights" className="border-y bg-white">
      <ul className={cn(CONTAINER, "grid grid-cols-2 gap-x-4 gap-y-4 py-6 md:grid-cols-4")}>
        {TRUST.map((t) => (
          <li key={t.label} className="flex items-center gap-3 text-sm font-semibold sm:text-[15px]">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-navy text-white">
              <t.icon className="size-5" aria-hidden />
            </span>
            {t.label}
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ------------------------------------------------- Chapter 1: the jugaad */

const PAINS = [
  "Stock is wrong by Friday, and nobody can say which sale did it.",
  "A customer calls about a parcel, and the tracking number is on a sticky note somewhere.",
  "Adding up the day takes an hour, and it still doesn't match the drawer.",
];

function Jugaad() {
  return (
    <section id="story" aria-labelledby="jugaad-title" className="scroll-mt-20 overflow-hidden bg-canvas py-16 lg:py-24">
      <div className={cn(CONTAINER, "grid items-center gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-14")}>
        <div className="reveal">
          <Chapter n={1}>The jugaad</Chapter>
          <SectionTitle id="jugaad-title">One shop. Six places to check.</SectionTitle>
          <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
            The bahi-khata for the hisaab, a calculator for totals, WhatsApp for customers, the courier&apos;s website for
            parcels, an Excel sheet for stock and another app for online orders. Every night, someone has to make them agree.
          </p>
          <ul className="mt-6 space-y-3 text-[15px] leading-relaxed">
            {PAINS.map((p) => (
              <li key={p} className="flex gap-3">
                <TileBullet />
                <span>{p}</span>
              </li>
            ))}
          </ul>
        </div>
        <figure className="reveal">
          <JugaadIllustration />
          <figcaption className="mt-4 text-center text-sm text-muted-foreground">
            Fig. 1 · A normal day at the counter. Six places to check, and none of them talk to each other.
          </figcaption>
        </figure>
      </div>
    </section>
  );
}

/* ----------------------------------------------- Chapter 2: one panel */

function OnePanel() {
  return (
    <section id="panel" aria-labelledby="panel-title" className="scroll-mt-20 bg-white py-16 lg:py-24">
      <div className={CONTAINER}>
        <div className="reveal grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-end lg:gap-16">
          <div>
            <Chapter n={2}>One panel</Chapter>
            <SectionTitle id="panel-title">Sethly puts all of it in one place.</SectionTitle>
          </div>
          <p className="text-lg leading-relaxed text-muted-foreground">
            The counter, the stockroom, the dispatch desk and the owner&apos;s phone all look at the same numbers. Change
            something in one place and it changes everywhere, with a record of who did it.
          </p>
        </div>
        <div className="reveal mt-10 lg:mt-12">
          <PanelHub />
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------- Chapter 3: a day in the shop */

const DAY: Array<{ time: string; icon: LucideIcon; title: string; body: string; uses: string; art: React.ReactNode }> = [
  {
    time: "9:00 AM",
    icon: Coffee,
    title: "Chai, and yesterday's numbers",
    body: "Before he leaves home, Ramesh opens Sethly on his phone: yesterday's sales, the cash and UPI split, and the three items about to run out. No call to the shop needed.",
    uses: "Home · Sales & reports",
    art: (
      <div className="rounded-3xl bg-navy p-2">
        <DashboardMock
          className="ring-0"
          stats={[
            { label: "Yesterday", value: "₹42,180" },
            { label: "Bills", value: "88" },
            { label: "Running low", value: "3 items" },
          ]}
          label="Illustration of the owner's morning view with sample data: yesterday's sales of 42,180 rupees from 88 bills, three items running low, a seven day sales chart and the cash, UPI and card split."
        />
      </div>
    ),
  },
  {
    time: "11:30 AM",
    icon: Sun,
    title: "Rush hour at the counter",
    body: "Priya bills on the counter tablet. She taps the items, Sethly works out the GST, and the bill goes to the customer's WhatsApp. If the internet drops, she keeps billing and it syncs later.",
    uses: "Counter billing · WhatsApp bills · Works offline",
    art: (
      <div className="relative">
        <BillingMock />
        <OfflineChip className="absolute -right-2 -bottom-4 rotate-2 sm:-right-5" />
      </div>
    ),
  },
  {
    time: "2:00 PM",
    icon: PackageOpen,
    title: "The supplier's bill",
    body: "Gupta Distributors drops off 24 bags of rice. Aman enters the bill once and snaps a photo of the paper copy. Stock goes up the moment he saves.",
    uses: "Purchases · Stock",
    art: <PurchaseMock />,
  },
  {
    time: "4:30 PM",
    icon: Truck,
    title: "Parcels out",
    body: "Two orders leave with Delhivery. Each is logged with its tracking number and a photo of the courier receipt, so when Anita calls from Udaipur the answer is one tap away.",
    uses: "Courier partners",
    art: <ShipmentMock />,
  },
  {
    time: "9:30 PM",
    icon: Moon,
    title: "Closing, already counted",
    body: "Before the shutter comes down, the day is added up: cash, UPI, card, and who billed what. The CA gets a file, not a diary.",
    uses: "Reports · Staff",
    art: <ClosingMock />,
  },
];

function DayStory() {
  return (
    <section aria-labelledby="day-title" className="bg-canvas py-16 lg:py-24">
      <div className={CONTAINER}>
        <div className="reveal mx-auto max-w-2xl text-center">
          <Chapter n={3} className="justify-center">
            A day with Sethly
          </Chapter>
          <SectionTitle id="day-title">A Tuesday at Sharma General Store.</SectionTitle>
          <p className="mt-4 text-lg text-muted-foreground">
            Ramesh owns the shop. Priya runs the counter, and Aman looks after stock and parcels. Here is their day.
          </p>
        </div>

        <ol className="relative mt-12 lg:mt-16">
          <span aria-hidden className="absolute top-3 bottom-3 left-[19px] w-0.5 bg-navy/10 lg:left-1/2 lg:-translate-x-1/2" />
          {DAY.map((moment, index) => {
            const textFirst = index % 2 === 0;
            return (
              <li key={moment.time} className="reveal relative grid gap-6 pb-14 pl-14 last:pb-0 lg:grid-cols-2 lg:gap-24 lg:pb-20 lg:pl-0">
                <span className="absolute top-0 left-0 flex size-10 items-center justify-center rounded-full bg-navy text-white ring-4 ring-canvas lg:left-1/2 lg:-translate-x-1/2">
                  <moment.icon className="size-5" aria-hidden />
                </span>
                <div className={cn("lg:pt-1", textFirst ? "lg:order-1 lg:text-right" : "lg:order-2")}>
                  <p className={cn("font-mono text-sm font-semibold", ORANGE_TEXT)}>{moment.time}</p>
                  <h3 className="mt-1 text-2xl leading-tight font-bold">{moment.title}</h3>
                  <p className={cn("mt-2 max-w-md leading-relaxed text-muted-foreground", textFirst && "lg:ml-auto")}>{moment.body}</p>
                  <p className="mt-3 text-sm font-semibold text-navy/70">{moment.uses}</p>
                </div>
                <div className={cn("w-full max-w-md", textFirst ? "lg:order-2" : "lg:order-1 lg:ml-auto")}>{moment.art}</div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------ Any device */

const DEVICES = [
  { icon: Smartphone, title: "On your phone", body: "Bill at the counter or on the go, and check the day's sales from home." },
  { icon: Tablet, title: "On a tablet", body: "A big, simple billing screen for the counter. Tap the items, take the money, done." },
  { icon: Monitor, title: "On a computer", body: "Barcode scanner and keyboard shortcuts for a busy counter, plus A4 invoices and reports." },
];

const EXTRAS = [
  { icon: WifiOff, label: "Keeps billing when the internet drops, and syncs later" },
  { icon: Printer, label: "58mm, 80mm and A4 printing from your browser" },
  { icon: MessageCircle, label: "Bills by WhatsApp or email, with a bill link" },
  { icon: Smartphone, label: "Add it to your home screen and it opens like an app" },
];

function Devices() {
  return (
    <section aria-labelledby="devices-title" className="bg-white py-16 lg:py-24">
      <div className={CONTAINER}>
        <div className="reveal mx-auto max-w-2xl text-center">
          <Eyebrow>No new machine needed</Eyebrow>
          <SectionTitle id="devices-title">Works on the screen you already have.</SectionTitle>
          <p className="mt-4 text-lg text-muted-foreground">
            Sethly runs in the browser. Nothing to install, and your data is the same on every device.
          </p>
        </div>
        <ul className="reveal mt-10 grid gap-3 md:mt-12 md:grid-cols-3 md:gap-4">
          {DEVICES.map((d) => (
            <li key={d.title} className="flex items-start gap-4 rounded-3xl border bg-canvas p-5 md:block md:p-6 md:text-center">
              <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-white text-navy shadow-xs md:mx-auto">
                <d.icon className="size-7" aria-hidden />
              </span>
              <div className="min-w-0">
                <h3 className="text-lg font-bold md:mt-4">{d.title}</h3>
                <p className="mt-1 text-muted-foreground md:mt-2">{d.body}</p>
              </div>
            </li>
          ))}
        </ul>
        <ul className="mx-auto mt-8 grid max-w-4xl gap-3 sm:grid-cols-2">
          {EXTRAS.map((e) => (
            <li key={e.label} className="flex items-center gap-3 rounded-2xl border p-4 text-[15px] font-medium">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-saffron/15 text-[#b85f00]">
                <e.icon className="size-[18px]" aria-hidden />
              </span>
              {e.label}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ------------------------------------------------- Chapter 4: what's next */

function FutureCard({
  icon: Icon,
  title,
  body,
  wide,
  className,
  children,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  wide?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <li className={cn("reveal flex flex-col rounded-3xl bg-white p-5 text-navy sm:p-6", wide && "lg:grid lg:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)] lg:gap-6", className)}>
      <div>
        <div className="flex items-center justify-between gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-navy/[0.06] text-navy">
            <Icon className="size-5" aria-hidden />
          </span>
          <span className="rounded-full border border-dashed border-navy/30 px-2.5 py-1 text-[11px] font-bold tracking-wide text-navy/70 uppercase">
            Coming soon
          </span>
        </div>
        <h3 className="mt-4 text-xl leading-snug font-bold">{title}</h3>
        <p className="mt-1.5 text-[15px] leading-relaxed text-muted-foreground">{body}</p>
      </div>
      <div className={cn("mt-5 flex flex-1 flex-col justify-center rounded-2xl bg-canvas p-4", wide && "lg:mt-0")}>{children}</div>
    </li>
  );
}

function WhatsNext() {
  return (
    <section id="next" aria-labelledby="next-title" className="scroll-mt-20 overflow-hidden bg-navy py-16 text-white lg:py-24">
      <div className={CONTAINER}>
        <div className="reveal grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,21rem)] lg:items-end lg:gap-16">
          <div>
            <Chapter n={4} tone="light">
              What&apos;s next
            </Chapter>
            <SectionTitle id="next-title">Next: your online orders, on the same panel.</SectionTitle>
            <p className="mt-4 max-w-2xl text-lg leading-relaxed text-white/75">
              Your customers also find you on Shopify, on your own website and on Google Maps. We&apos;re bringing those into
              Sethly, so an online order is handled like a counter bill: same stock, same courier list, same reports.
            </p>
          </div>
          <p className="rounded-2xl border border-dashed border-white/25 p-4 text-sm leading-relaxed text-white/75">
            <span className="font-bold text-white">&ldquo;Coming soon&rdquo; means it isn&apos;t built yet.</span> We&apos;ll
            share dates once each piece is ready. Shops on the beta get them first, at no cost.
          </p>
        </div>

        <h3 className="sr-only">One order, start to finish</h3>
        <OrderJourney className="reveal mt-10 lg:mt-12" />
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-white/60">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-mint/20 px-2 py-0.5 font-semibold text-mint">
              <Check className="size-3" strokeWidth={3} aria-hidden /> Live
            </span>
            works today
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="rounded-full border border-dashed border-white/30 px-2 py-0.5 text-white/75">Soon</span>
            coming next
          </span>
        </div>

        <ul className="mt-10 grid gap-4 md:grid-cols-2 lg:mt-12 lg:grid-cols-6">
          <FutureCard
            wide
            icon={ShoppingBag}
            title="Shopify, in step with your shop"
            body="List products on your Shopify store from Sethly. Its orders land next to your counter bills, and stock stays the same in both places."
            className="md:col-span-2 lg:col-span-4"
          >
            <ShopifySyncMock />
          </FutureCard>
          <FutureCard
            icon={Star}
            title="Google reviews, answered"
            body="See new reviews as they arrive and reply from Sethly. Happy customers get a review link with their WhatsApp bill."
            className="lg:col-span-2"
          >
            <ReviewsMock />
          </FutureCard>
          <FutureCard
            icon={Globe}
            title="Your website, connected"
            body="Connect your own website so its orders and stock live in Sethly too."
            className="lg:col-span-2"
          >
            <WebsiteMock />
          </FutureCard>
          <FutureCard
            icon={Truck}
            title="Courier pickups, booked here"
            body="Today you log parcels with tracking links. Next: book the pickup and follow the delivery without opening the courier's site."
            className="lg:col-span-2"
          >
            <PickupMock />
          </FutureCard>
          <FutureCard
            icon={ScanLine}
            title="Supplier bills, read for you"
            body="Take a photo of a supplier's bill and Sethly fills in the purchase. You check it and save."
            className="lg:col-span-2"
          >
            <ScanMock />
          </FutureCard>
        </ul>
      </div>
    </section>
  );
}

/* ---------------------------------------------------- Made by Nine Agents */

const SHIPPED = [
  "Phone-first redesign, with New bill always one tap away",
  "Bills on WhatsApp, with a link to the full invoice",
  "A billing counter that keeps working offline",
  "Courier partners with one-tap tracking links",
  "Staff roles with discount limits and hidden cost prices",
];
const UP_NEXT = ["Shopify listings and orders", "Website orders", "Google reviews", "Courier pickup booking"];

function BuildLog() {
  return (
    <div className="rounded-3xl p-6 text-[#E6E8EC] shadow-2xl shadow-navy/20 sm:p-8" style={{ backgroundColor: NINE_AGENTS.ink }}>
      <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-4">
        <p className="flex items-center gap-2 text-[15px] font-semibold tracking-[-0.02em]">
          <NineAgentsMark className="size-6" /> {NINE_AGENTS.name}
        </p>
        <p className="font-mono text-xs text-white/45">sethly / build log</p>
      </div>
      <h3 className="mt-6 font-mono text-[11px] tracking-[0.14em] text-white/45 uppercase">Shipped · Nov 2026</h3>
      <ul className="mt-3 space-y-3">
        {SHIPPED.map((item) => (
          <li key={item} className="flex gap-3 text-[15px] leading-snug">
            <Check className="mt-0.5 size-4 shrink-0 text-mint" strokeWidth={3} aria-hidden />
            {item}
          </li>
        ))}
      </ul>
      <h3 className="mt-7 font-mono text-[11px] tracking-[0.14em] text-white/45 uppercase">Up next</h3>
      <ul className="mt-3 space-y-3">
        {UP_NEXT.map((item) => (
          <li key={item} className="flex items-center gap-3 text-[15px] leading-snug text-white/75">
            <span aria-hidden className="ml-[3px] size-2.5 shrink-0 rounded-full border-2" style={{ borderColor: NINE_AGENTS.signal }} />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

function MadeBy() {
  return (
    <section id="team" aria-labelledby="team-title" className="scroll-mt-20 bg-white py-16 lg:py-24">
      <div className={cn(CONTAINER, "grid items-center gap-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-16")}>
        <div className="reveal">
          <p className="flex items-center gap-2 text-sm font-bold text-navy/70">
            <NineAgentsMark className="size-5 text-navy" /> Who builds Sethly
          </p>
          <SectionTitle id="team-title">Made by Nine Agents. It&apos;s our own product.</SectionTitle>
          <div className="mt-5 space-y-4 text-lg leading-relaxed text-muted-foreground">
            <p>
              Nine Agents is an applied AI studio from India. We design and ship software for teams in India, Europe and
              Canada.
            </p>
            <p>
              Sethly is the one we build for ourselves. The same team designs it, runs it and fixes it when a shop tells us
              something is off.
            </p>
            <p>
              That&apos;s also why this page is plain about the roadmap. If it says <em>coming soon</em>, it isn&apos;t in the
              product yet.
            </p>
          </div>
          <a href={NINE_AGENTS.url} target="_blank" rel="noopener" className={cn(CTA_SECONDARY, "mt-8")}>
            Meet Nine Agents <ExternalLink className="size-4" aria-hidden />
          </a>
        </div>
        <div className="reveal">
          <BuildLog />
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------ Start + pricing */

const STEPS = [
  { title: "Sign up free", body: "Just your name, email and a password. No card." },
  { title: "Tell us about your shop", body: "Business name, GST details and how your bill should look. A short guided setup." },
  { title: "Make your first bill", body: "Add a few products, or import your list from Excel/CSV, and start billing." },
];

function StartAndPricing() {
  return (
    <section id="pricing" aria-labelledby="start-title" className="scroll-mt-20 bg-canvas py-16 lg:py-24">
      <div className={cn(CONTAINER, "grid items-center gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-16")}>
        <div id="how-it-works" className="reveal scroll-mt-24">
          <Eyebrow>Getting started</Eyebrow>
          <SectionTitle id="start-title">Start billing today.</SectionTitle>
          <ol className="mt-8 space-y-3">
            {STEPS.map((step, index) => (
              <li key={step.title} className="flex gap-4 rounded-3xl border bg-white p-5">
                <span aria-hidden className="w-8 shrink-0 text-4xl leading-none font-extrabold text-saffron">
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <h3 className="text-lg font-bold">
                    <span className="sr-only">Step {index + 1}: </span>
                    {step.title}
                  </h3>
                  <p className="mt-1 text-muted-foreground">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <div className="reveal rounded-[2rem] border bg-white p-6 text-center shadow-sm sm:p-10">
          <Eyebrow>Pricing</Eyebrow>
          <h2 className="mt-2 text-3xl font-extrabold tracking-tight">Free while we&apos;re in beta.</h2>
          <p className="mt-4 text-muted-foreground">
            Early access is free for as long as Sethly is in beta. Paid plans have not been decided yet; they will be
            announced before anyone is charged, and we won&apos;t show you made-up prices.
          </p>
          <p className="mt-8 text-6xl font-extrabold tracking-tight">
            ₹0
            <span className="ml-1 text-lg font-semibold text-muted-foreground">during beta</span>
          </p>
          <Link href="/signup" className={cn(CTA_PRIMARY, "mt-8 w-full")}>
            Get early access <ArrowRight className="size-5" aria-hidden />
          </Link>
          <p className="mt-3 text-sm text-muted-foreground">No card needed to sign up.</p>
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------- FAQ */

const FAQS = [
  {
    q: "Is it hard to learn?",
    a: "No. The jobs you do every day (new bill, add purchase, check today's sales) are big buttons on the first screen. A short guided setup gets your shop ready, and you can make your first bill the same day.",
  },
  {
    q: "Are the bills GST compliant?",
    a: "Sethly makes a tax invoice, bill of supply or cash memo depending on the GST scheme you set, with HSN codes and GST rates on each item. It splits tax into CGST + SGST or IGST from the place of supply, for both B2B and B2C bills. It does not file returns and holds no certification, so please check your setup with your CA.",
  },
  {
    q: "Does it work without internet?",
    a: "The billing counter does. If the connection drops you can keep making and printing bills; they are saved on that device and sync when you are back online. You need internet the first time you open the app on a device, and for screens like purchases, reports and settings.",
  },
  {
    q: "Which couriers can I use?",
    a: "Any. Delhivery, DTDC, Blue Dart, India Post, Ekart, Xpressbees, Shadowfax and Professional Couriers are ready to add in one tap, and you can add others. Each parcel is logged with its tracking number, a photo of the courier receipt and a tracking link. Booking pickups from inside Sethly is coming later.",
  },
  {
    q: "When do Shopify, website orders and Google reviews arrive?",
    a: "They are the next things on our list, but they are not in Sethly today, and we won't put a date on them until they are ready. Shops on the beta will get them first, at no extra cost.",
  },
  {
    q: "Who makes Sethly?",
    a: "Nine Agents, an applied AI studio from India. Sethly is our own product: the same team builds it, runs it and supports it.",
  },
  {
    q: "Can my staff have limited access?",
    a: "Yes. Each person gets their own login with a role: owner, manager, cashier or dispatch. You choose what each role can do, how much discount it can give, and whether it can see cost prices.",
  },
  {
    q: "Which printers does it support?",
    a: "58mm and 80mm thermal receipt printers and normal A4 printers. Printing goes through your browser's print dialog, so the printer has to be installed on that device. You can also download any bill as an A4 PDF.",
  },
  {
    q: "Is my data safe?",
    a: "Your data is stored in India (Mumbai region). Each business's data is kept separate by access rules in the database itself, and private files such as purchase bill photos open only through links that expire. We have not had a third-party security audit yet, and we would rather tell you that.",
  },
  {
    q: "What about e-invoicing and e-way bills?",
    a: "Not yet. Sethly does not create e-invoices (IRN) or e-way bills today. If your business must issue e-invoices, keep your current method for those.",
  },
];

function Faq() {
  return (
    <section id="faq" aria-labelledby="faq-title" className="scroll-mt-20 bg-white py-16 lg:py-24">
      <div className={cn(CONTAINER, "max-w-3xl")}>
        <div className="text-center">
          <Eyebrow>Questions</Eyebrow>
          <SectionTitle id="faq-title">Seedhe sawaal, seedhe jawaab.</SectionTitle>
          <p className="mt-4 text-muted-foreground">Straight answers, including what Sethly doesn&apos;t do yet.</p>
        </div>
        <div className="mt-10 grid gap-3">
          {FAQS.map((faq) => (
            <details key={faq.q} className="group rounded-2xl border bg-white open:bg-canvas">
              <summary
                className={cn(
                  "flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 rounded-2xl px-5 py-4 text-left text-[15px] font-bold sm:text-base [&::-webkit-details-marker]:hidden",
                  FOCUS,
                )}
              >
                {faq.q}
                <ChevronDown
                  className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none"
                  aria-hidden
                />
              </summary>
              <p className="px-5 pb-5 leading-relaxed text-muted-foreground">{faq.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------- Final CTA */

function FinalCta() {
  return (
    <section aria-labelledby="cta-title" className="bg-white pb-16 lg:pb-24">
      <div className={CONTAINER}>
        <div className="relative overflow-hidden rounded-[2rem] bg-navy px-6 py-12 text-center text-white sm:px-12 lg:py-16">
          <div aria-hidden className="pointer-events-none absolute -right-8 -bottom-8 grid grid-cols-3 gap-2 opacity-90">
            {["bg-saffron", "bg-saffron", "bg-saffron", "bg-saffron", "bg-white/10", "bg-mint", "bg-white/10", "bg-white/10", "bg-white/10"].map((c, i) => (
              <span key={i} className={cn("size-10 rounded-xl sm:size-14", c)} />
            ))}
          </div>
          <h2 id="cta-title" className="relative text-4xl leading-[1.05] font-extrabold tracking-tight text-balance sm:text-5xl">
            Business, made <span className="text-saffron">simple.</span>
          </h2>
          <p className="relative mx-auto mt-5 max-w-xl text-lg text-white/75">
            Set up your shop and make your first GST bill in minutes. Free while Sethly is in beta.
          </p>
          <div className="relative mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Link href="/signup" className={CTA_PRIMARY}>
              Start free <ArrowRight className="size-5" aria-hidden />
            </Link>
            <Link
              href="/login"
              className={cn(
                "inline-flex h-13 items-center justify-center rounded-2xl border-2 border-white/25 px-7 text-base font-bold transition-colors hover:bg-white/10",
                FOCUS,
              )}
            >
              Sign in
            </Link>
          </div>
          <p className="relative mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm text-white/60">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="size-4" aria-hidden /> Data stored in India
            </span>
            <NineAgentsCredit className="text-white/70" />
          </p>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------- Page */

const organizationLd = {
  "@context": "https://schema.org",
  "@type": "Organization",
  "@id": absoluteUrl("/#organization"),
  name: SITE_NAME,
  url: env.appUrl,
  logo: absoluteUrl("/icons/icon-512.png"),
  slogan: TAGLINE,
  parentOrganization: { "@type": "Organization", name: NINE_AGENTS.name, url: NINE_AGENTS.url },
};

const softwareLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: SITE_NAME,
  url: env.appUrl,
  description: SITE_DESCRIPTION,
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  inLanguage: "en-IN",
  publisher: { "@id": absoluteUrl("/#organization") },
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "INR",
    description: "Free early access while Sethly is in beta. Paid plans have not been announced.",
  },
  // Only what is in the product today.
  featureList: [
    "GST billing and POS",
    "Thermal and A4 invoice printing",
    "Inventory and stock ledger",
    "Purchase bills with attachments",
    "Staff roles and permissions",
    "Courier partners and dispatch log",
    "Bills by WhatsApp and email",
    "Owner dashboard and CSV reports",
  ],
};

export default function HomePage() {
  return (
    <>
      <JsonLd data={organizationLd} />
      <JsonLd data={softwareLd} />
      <Hero />
      <TrustStrip />
      <Jugaad />
      <OnePanel />
      <DayStory />
      <Devices />
      <WhatsNext />
      <MadeBy />
      <StartAndPricing />
      <Faq />
      <FinalCta />
    </>
  );
}
