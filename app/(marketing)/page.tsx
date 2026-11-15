import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Boxes,
  Check,
  ChevronDown,
  MapPin,
  MessageCircle,
  Monitor,
  Printer,
  ReceiptText,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Tablet,
  Truck,
  Users,
  WifiOff,
} from "lucide-react";
import { TAGLINE } from "@/components/brand";
import { JsonLd } from "@/components/marketing/json-ld";
import { DashboardMock, OfflineChip, StockMock } from "@/components/marketing/mocks";
import { PhoneMock } from "@/components/marketing/phone-mock";
import { Receipt } from "@/components/marketing/receipt";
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

function Eyebrow({ children, tone = "dark" }: { children: React.ReactNode; tone?: "dark" | "light" }) {
  return (
    <p className={cn("text-sm font-bold tracking-wide", tone === "light" ? "text-saffron" : "text-[#c46a00]")}>{children}</p>
  );
}

function SectionTitle({ id, children, className }: { id: string; children: React.ReactNode; className?: string }) {
  return (
    <h2 id={id} className={cn("mt-2 text-3xl leading-[1.1] font-extrabold tracking-tight text-balance sm:text-[2.75rem]", className)}>
      {children}
    </h2>
  );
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
          <h1 id="hero-title" className="mt-5 text-[2.6rem] leading-[1.04] font-extrabold tracking-tight text-balance sm:text-6xl lg:text-[4.25rem]">
            Run your shop from your <span className="text-saffron">phone.</span>
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-lg leading-relaxed text-muted-foreground lg:mx-0">
            Make GST bills, keep stock right and see today&apos;s sales in a few taps. Sethly works on the phone, tablet or
            computer you already have.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center lg:justify-start">
            <Link href="/signup" className={CTA_PRIMARY}>
              Start free <ArrowRight className="size-5" aria-hidden />
            </Link>
            <Link href="/#how-it-works" className={CTA_SECONDARY}>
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

/* --------------------------------------------------------------- Features */

const FEATURES = [
  {
    icon: ReceiptText,
    tint: "bg-saffron/15 text-[#b85f00]",
    title: "Bills in seconds",
    body: "Tap the items, take cash, UPI or card, and print or WhatsApp the bill. Sethly works out CGST, SGST or IGST for you.",
  },
  {
    icon: Boxes,
    tint: "bg-mint/15 text-[#0b7f76]",
    title: "Stock that updates itself",
    body: "Every sale and purchase changes the stock on its own. Get a warning before something runs out.",
  },
  {
    icon: ShoppingBag,
    tint: "bg-sky-100 text-sky-700",
    title: "Purchase bills, sorted",
    body: "Enter a supplier's bill once and snap a photo of the paper copy. Stock goes up when you save.",
  },
  {
    icon: BarChart3,
    tint: "bg-violet-100 text-violet-700",
    title: "Today's sales, any time",
    body: "Open your phone and see sales, bills, cash and UPI for the day. Download reports for your CA.",
  },
  {
    icon: Users,
    tint: "bg-rose-100 text-rose-700",
    title: "Staff with the right access",
    body: "Give each person their own login. Cashiers bill, managers manage, and cost prices stay private.",
  },
  {
    icon: Truck,
    tint: "bg-navy/10 text-navy",
    title: "Courier log with proof",
    body: "Note every parcel with the tracking number and a photo of the courier receipt.",
  },
];

function Features() {
  return (
    <section id="features" aria-labelledby="features-title" className="scroll-mt-20 bg-canvas py-16 lg:py-24">
      <div className={CONTAINER}>
        <div className="mx-auto max-w-2xl text-center">
          <Eyebrow>Everything in one app</Eyebrow>
          <SectionTitle id="features-title">All your shop needs. Nothing it doesn&apos;t.</SectionTitle>
          <p className="mt-4 text-lg text-muted-foreground">
            No complicated menus. Big buttons, plain words, and the jobs you do every day right on the first screen.
          </p>
        </div>
        <ul className="mt-10 grid gap-3 sm:mt-12 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <li key={f.title} className="flex gap-4 rounded-3xl border bg-white p-5 shadow-xs sm:block sm:p-6">
              <span className={cn("flex size-12 shrink-0 items-center justify-center rounded-2xl", f.tint)}>
                <f.icon className="size-6" aria-hidden />
              </span>
              <div className="min-w-0">
                <h3 className="text-lg font-bold sm:mt-5">{f.title}</h3>
                <p className="mt-1.5 leading-relaxed text-muted-foreground sm:mt-2">{f.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------ Bill in 3 taps */

const BILL_STEPS = [
  { title: "Tap the items", body: "Search, scan a barcode, or tap a quick button for loose items." },
  { title: "Take the payment", body: "Cash, UPI, card, or split between them. Give a discount if you allow it." },
  { title: "Print or send", body: "58mm or 80mm thermal print, A4 PDF, or straight to the customer's WhatsApp." },
];

function BillSteps() {
  return (
    <section aria-labelledby="billing-title" className="overflow-hidden bg-navy py-16 text-white lg:py-24">
      <div className={cn(CONTAINER, "grid items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:gap-16")}>
        <div>
          <Eyebrow tone="light">Billing</Eyebrow>
          <SectionTitle id="billing-title">A GST bill in three taps.</SectionTitle>
          <p className="mt-4 max-w-xl text-lg text-white/75">
            Tax invoice, bill of supply or cash memo, picked for your GST scheme. The tax is worked out for every line, so
            your staff only has to pick the items.
          </p>
          <ol className="mt-10 grid gap-4">
            {BILL_STEPS.map((step, index) => (
              <li key={step.title} className="flex gap-4 rounded-2xl bg-white/[0.06] p-4 ring-1 ring-white/10 sm:p-5">
                <span
                  aria-hidden
                  className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-saffron text-lg font-extrabold text-navy"
                >
                  {index + 1}
                </span>
                <div>
                  <h3 className="text-lg font-bold">
                    <span className="sr-only">Step {index + 1}: </span>
                    {step.title}
                  </h3>
                  <p className="mt-1 text-white/70">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <div className="relative mx-auto w-full max-w-sm">
          <div className="rounded-[2rem] bg-white/[0.06] px-4 pt-0 pb-10 ring-1 ring-white/10 sm:px-8">
            <div aria-hidden className="mx-auto h-4 w-[19rem] max-w-full rounded-b-2xl bg-black/40" />
            <Receipt className="mx-auto -mt-1 w-[17rem] max-w-full" />
          </div>
          <p className="mt-3 text-center text-xs text-white/50">Sample 80mm bill. Shop details are made up.</p>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------ Any device */

const DEVICES = [
  {
    icon: Smartphone,
    title: "On your phone",
    body: "Make a bill at the counter or on the go, and check the day's sales from home.",
  },
  {
    icon: Tablet,
    title: "On a tablet",
    body: "A big, simple billing screen for the counter. Tap the items, take the money, done.",
  },
  {
    icon: Monitor,
    title: "On a computer",
    body: "Barcode scanner and keyboard shortcuts for a busy counter, plus A4 invoices and reports.",
  },
];

const EXTRAS = [
  { icon: WifiOff, label: "Keeps billing when the internet drops, and syncs later" },
  { icon: Printer, label: "58mm, 80mm and A4 printing from your browser" },
  { icon: MessageCircle, label: "Send bills by WhatsApp or email, with a bill link" },
  { icon: Smartphone, label: "Add it to your home screen and it opens like an app" },
];

function Devices() {
  return (
    <section aria-labelledby="devices-title" className="bg-white py-16 lg:py-24">
      <div className={CONTAINER}>
        <div className="mx-auto max-w-2xl text-center">
          <Eyebrow>No new machine needed</Eyebrow>
          <SectionTitle id="devices-title">Works on the screen you already have.</SectionTitle>
          <p className="mt-4 text-lg text-muted-foreground">
            Sethly runs in the browser. Nothing to install, and your data is the same on every device.
          </p>
        </div>
        <ul className="mt-10 grid gap-3 md:mt-12 md:grid-cols-3 md:gap-4">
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

/* -------------------------------------------------------- Know your shop */

function KnowYourShop() {
  return (
    <section aria-labelledby="know-title" className="bg-canvas py-16 lg:py-24">
      <div className={cn(CONTAINER, "grid items-center gap-10 lg:grid-cols-2 lg:gap-16")}>
        <div>
          <Eyebrow>Stock and sales</Eyebrow>
          <SectionTitle id="know-title">Know your shop without the register.</SectionTitle>
          <p className="mt-4 text-lg text-muted-foreground">
            Every bill and purchase keeps the stock count right, with a clear trail of why it changed. At closing time the
            day is already added up.
          </p>
          <ul className="mt-6 space-y-3 text-[15px]">
            {[
              "Low-stock alerts before the shelf goes empty",
              "Cash, UPI and card split for the day",
              "Top products and sales by staff member",
              "Separate stock for each outlet if you have more than one",
            ].map((item) => (
              <li key={item} className="flex gap-3">
                <Check className="mt-0.5 size-5 shrink-0 text-success" strokeWidth={3} aria-hidden />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="grid gap-4">
          <StockMock />
          <div className="rounded-3xl bg-navy p-2">
            <DashboardMock className="ring-0" />
          </div>
        </div>
      </div>
    </section>
  );
}

/* ----------------------------------------------------------- How it works */

const STEPS = [
  { title: "Sign up free", body: "Just your name, email and a password. No card." },
  { title: "Tell us about your shop", body: "Business name, GST details and how your bill should look. A short guided setup." },
  { title: "Make your first bill", body: "Add a few products, or import your list from Excel/CSV, and start billing." },
];

function HowItWorks() {
  return (
    <section id="how-it-works" aria-labelledby="how-title" className="scroll-mt-20 bg-white py-16 lg:py-24">
      <div className={CONTAINER}>
        <div className="mx-auto max-w-2xl text-center">
          <Eyebrow>How it works</Eyebrow>
          <SectionTitle id="how-title">Start billing today.</SectionTitle>
        </div>
        <ol className="mt-10 grid gap-3 md:mt-12 md:grid-cols-3 md:gap-4">
          {STEPS.map((step, index) => (
            <li key={step.title} className="flex gap-4 rounded-3xl border p-5 md:block md:p-6">
              <span aria-hidden className="w-8 shrink-0 text-5xl leading-none font-extrabold text-saffron">
                {index + 1}
              </span>
              <div className="min-w-0">
                <h3 className="text-xl font-bold md:mt-4">
                  <span className="sr-only">Step {index + 1}: </span>
                  {step.title}
                </h3>
                <p className="mt-1 text-muted-foreground md:mt-2">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-10 text-center">
          <Link href="/signup" className={CTA_PRIMARY}>
            Set up my shop <ArrowRight className="size-5" aria-hidden />
          </Link>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- Pricing */

function Pricing() {
  return (
    <section id="pricing" aria-labelledby="pricing-title" className="scroll-mt-20 bg-canvas py-16 lg:py-24">
      <div className={CONTAINER}>
        <div className="mx-auto max-w-xl rounded-[2rem] border bg-white p-6 text-center shadow-sm sm:p-10">
          <Eyebrow>Pricing</Eyebrow>
          <SectionTitle id="pricing-title">Free while we&apos;re in beta.</SectionTitle>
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
    q: "Which printers does it support?",
    a: "58mm and 80mm thermal receipt printers and normal A4 printers. Printing goes through your browser's print dialog, so the printer has to be installed on that device. You can also download any bill as an A4 PDF.",
  },
  {
    q: "Can my staff have limited access?",
    a: "Yes. Each person gets their own login with a role: owner, manager, cashier or dispatch. You choose what each role can do, how much discount it can give, and whether it can see cost prices.",
  },
  {
    q: "Is my data safe?",
    a: "Your data is stored in India (Mumbai region). Each business's data is kept separate by access rules in the database itself, and private files such as purchase bill photos open only through links that expire. We have not had a third-party security audit yet, and we would rather tell you that.",
  },
  {
    q: "Can I move from my current billing software?",
    a: "Yes, bring your product list across with a CSV import (names, HSN codes, GST rates and prices). Old invoices are not imported, so keep your previous software's records for past periods.",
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
          <p className="relative mt-6 flex items-center justify-center gap-1.5 text-sm text-white/60">
            <ShieldCheck className="size-4" aria-hidden /> Data stored in India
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
  parentOrganization: { "@type": "Organization", name: "NineAgents" },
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
  featureList: [
    "GST billing and POS",
    "Thermal and A4 invoice printing",
    "Inventory and stock ledger",
    "Purchase bills with attachments",
    "Staff roles and permissions",
    "Courier dispatch log",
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
      <Features />
      <BillSteps />
      <Devices />
      <KnowYourShop />
      <HowItWorks />
      <Pricing />
      <Faq />
      <FinalCta />
    </>
  );
}
