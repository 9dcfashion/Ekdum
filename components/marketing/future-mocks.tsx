import { ArrowDown, ArrowLeftRight, Camera, Check, Globe, MessageCircle, ShoppingBag, Star, Truck } from "lucide-react";
import { LogoMark } from "@/components/brand";
import { cn } from "@/lib/utils";

/*
 * Previews of planned features for the "What's next" chapter. None of this is
 * in the product yet: each preview says so to assistive tech, and the cards
 * around them carry a visible "Coming soon" label. All data is made up.
 */

function Preview({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div role="img" aria-label={`Preview of a planned feature: ${label}`} className={cn("text-sm text-navy select-none", className)}>
      {children}
    </div>
  );
}

const CHANNEL = {
  Shopify: "bg-[#EEF7E6] text-[#3B6B12]",
  Counter: "bg-navy/10 text-navy",
  Website: "bg-sky-100 text-sky-800",
} as const;

const ORDERS: Array<{ channel: keyof typeof CHANNEL; ref: string; who: string; amount: string; status: string }> = [
  { channel: "Shopify", ref: "#1042", who: "Kavya R.", amount: "₹1,280", status: "Packed" },
  { channel: "Counter", ref: "S-2211", who: "Walk-in", amount: "₹460", status: "Paid" },
  { channel: "Website", ref: "#88", who: "Arjun M.", amount: "₹2,150", status: "New" },
];

export function ShopifySyncMock({ className }: { className?: string }) {
  return (
    <Preview
      className={className}
      label="the same product shows 24 in stock in Sethly and on the Shopify store, and Shopify, counter and website orders sit in one order list."
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
        <div className="rounded-xl border bg-white p-3">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
            <LogoMark className="size-3.5" /> Sethly
          </p>
          <p className="mt-1.5 truncate text-[13px] font-semibold">Basmati Rice 5kg</p>
          <p className="tabular text-xs text-muted-foreground">24 in stock · ₹540</p>
        </div>
        <span className="flex size-8 items-center justify-center rounded-full bg-saffron text-navy">
          <ArrowLeftRight className="size-4" aria-hidden />
        </span>
        <div className="rounded-xl border bg-white p-3">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
            <ShoppingBag className="size-3.5" aria-hidden /> Shopify store
          </p>
          <p className="mt-1.5 truncate text-[13px] font-semibold">Basmati Rice 5kg</p>
          <p className="tabular text-xs text-muted-foreground">24 in stock · ₹540</p>
        </div>
      </div>
      <div className="mt-3 overflow-hidden rounded-xl border bg-white">
        <p className="border-b px-3 py-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Orders · all channels</p>
        <ul className="divide-y">
          {ORDERS.map((o) => (
            <li key={o.ref} className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-2 px-3 py-2 text-xs">
              <span className={cn("w-fit rounded-full px-2 py-0.5 text-[10px] font-semibold", CHANNEL[o.channel])}>{o.channel}</span>
              <span className="truncate">
                <span className="font-mono text-muted-foreground">{o.ref}</span> {o.who}
              </span>
              <span className="tabular text-right font-semibold">
                {o.amount} <span className="ml-1 font-normal text-muted-foreground">{o.status}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Preview>
  );
}

function Stars({ className }: { className?: string }) {
  return (
    <span className={cn("flex text-saffron", className)} aria-hidden>
      {Array.from({ length: 5 }, (_, i) => (
        <Star key={i} className="size-3.5 fill-current" />
      ))}
    </span>
  );
}

export function ReviewsMock({ className }: { className?: string }) {
  return (
    <Preview
      className={className}
      label="a Google review with five stars shown inside Sethly with a reply box, and a note that three new reviews arrived since yesterday."
    >
      <div className="flex items-center gap-3">
        <p className="text-3xl leading-none font-extrabold">4.8</p>
        <div>
          <Stars />
          <p className="mt-0.5 text-[11px] text-muted-foreground">126 Google reviews</p>
        </div>
      </div>
      <div className="mt-3 rounded-xl border bg-white p-3">
        <div className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-full bg-mint/20 text-[10px] font-bold text-[#0b7f76]">PS</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold">Priya S.</p>
            <Stars className="[&_svg]:size-3" />
          </div>
          <span className="text-[10px] text-muted-foreground">2 days ago</span>
        </div>
        <p className="mt-2 text-xs leading-relaxed">&ldquo;Quick billing, and the bill came on WhatsApp before I reached the car.&rdquo;</p>
        <div className="mt-2.5 flex items-center gap-2 rounded-lg bg-muted px-2.5 py-2 text-[11px]">
          <span className="min-w-0 flex-1 truncate text-muted-foreground">Thank you, Priya! See you soon.</span>
          <span className="shrink-0 rounded-md bg-navy px-2 py-1 font-semibold text-white">Reply</span>
        </div>
      </div>
      <p className="mt-2.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <MessageCircle className="size-3.5 text-[#0b7f76]" aria-hidden /> 3 new reviews since yesterday
      </p>
    </Preview>
  );
}

export function WebsiteMock({ className }: { className?: string }) {
  return (
    <Preview className={className} label="a product on the shop's own website showing stock from Sethly, and the website order arriving in Sethly.">
      <div className="overflow-hidden rounded-xl border bg-white">
        <div className="flex items-center gap-1.5 border-b bg-muted px-3 py-2">
          <Globe className="size-3.5 text-muted-foreground" aria-hidden />
          <span className="truncate rounded-full bg-white px-2.5 py-0.5 text-[11px] text-muted-foreground">sharmastore.in</span>
        </div>
        <div className="flex items-center gap-3 p-3">
          <span className="size-11 shrink-0 rounded-lg bg-[repeating-linear-gradient(135deg,#f1f3f8_0_6px,#e3e6ee_6px_12px)]" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold">Basmati Rice 5kg</p>
            <p className="text-[11px] text-success">In stock (24)</p>
          </div>
          <span className="shrink-0 rounded-md bg-navy px-2.5 py-1.5 text-[11px] font-semibold text-white">Add to cart</span>
        </div>
      </div>
      <ArrowDown className="mx-auto my-1.5 size-4 text-muted-foreground" aria-hidden />
      <div className="flex items-center gap-2 rounded-xl border bg-white px-3 py-2.5 text-xs">
        <LogoMark className="size-4" />
        <span className="min-w-0 flex-1 truncate">
          Website order <span className="font-mono">#88</span> · ₹2,150
        </span>
        <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold text-sky-800">New</span>
      </div>
    </Preview>
  );
}

const COURIERS = ["Delhivery", "DTDC", "Blue Dart", "Xpressbees"];

export function PickupMock({ className }: { className?: string }) {
  return (
    <Preview className={className} label="booking a courier pickup with Delhivery for tomorrow morning, and a live delivery status for a parcel.">
      <div className="rounded-xl border bg-white p-3">
        <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Book a pickup</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {COURIERS.map((c, i) => (
            <span
              key={c}
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium",
                i === 0 ? "border-navy bg-navy text-white" : "text-muted-foreground",
              )}
            >
              {i === 0 ? <Check className="size-3" strokeWidth={3} aria-hidden /> : null}
              {c}
            </span>
          ))}
        </div>
        <p className="mt-2.5 text-xs">
          Tomorrow, 11 AM to 1 PM · <span className="tabular">2 parcels, 3.4 kg</span>
        </p>
        <span className="mt-2.5 block rounded-lg bg-saffron py-1.5 text-center text-xs font-bold">Book pickup</span>
      </div>
      <div className="mt-2.5 flex items-center gap-2 rounded-xl border bg-white px-3 py-2.5 text-xs">
        <Truck className="size-4 shrink-0 text-navy" aria-hidden />
        <span className="min-w-0 flex-1 truncate">Out for delivery, Udaipur</span>
        <span className="relative flex size-2.5 shrink-0">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-mint opacity-60 motion-reduce:animate-none" />
          <span className="relative inline-flex size-2.5 rounded-full bg-mint" />
        </span>
      </div>
    </Preview>
  );
}

const SCANNED = [
  { label: "Supplier", value: "Gupta Distributors" },
  { label: "Bill no.", value: "884" },
  { label: "Items", value: "6 lines" },
  { label: "Total", value: "₹13,608" },
];

export function ScanMock({ className }: { className?: string }) {
  return (
    <Preview className={className} label="a photo of a paper supplier bill turned into filled-in purchase details: supplier, bill number, items and total.">
      <div className="flex items-center gap-3">
        <div className="relative w-16 shrink-0 -rotate-3 rounded-sm bg-white p-2 shadow-md ring-1 ring-black/5">
          <div className="h-1.5 w-8 rounded-full bg-neutral-400" />
          <div className="mt-2 space-y-1">
            <div className="h-1 rounded-full bg-neutral-300" />
            <div className="h-1 rounded-full bg-neutral-300" />
            <div className="h-1 w-3/4 rounded-full bg-neutral-300" />
            <div className="h-1 rounded-full bg-neutral-300" />
          </div>
          <span className="absolute -right-2 -bottom-2 flex size-6 items-center justify-center rounded-full bg-navy text-white">
            <Camera className="size-3.5" aria-hidden />
          </span>
        </div>
        <ul className="min-w-0 flex-1 space-y-1">
          {SCANNED.map((f) => (
            <li key={f.label} className="flex items-center gap-1.5 rounded-md bg-white px-2 py-1 text-[11px] ring-1 ring-border">
              <Check className="size-3 shrink-0 text-success" strokeWidth={3} aria-hidden />
              <span className="text-muted-foreground">{f.label}</span>
              <span className="ml-auto truncate font-semibold">{f.value}</span>
            </li>
          ))}
        </ul>
      </div>
    </Preview>
  );
}

/* --------------------------------------------------------- Order journey */

const JOURNEY: Array<{ title: string; body: string; live: string[]; soon: string[] }> = [
  {
    title: "An order comes in",
    body: "From the counter today, and in cafés from captains and the table QR. From Shopify and your website next.",
    live: ["Counter", "Café table QR"],
    soon: ["Shopify", "Website"],
  },
  {
    title: "Stock moves everywhere",
    body: "One count for the shelf and every place you sell.",
    live: ["Shop stock"],
    soon: ["Online listings"],
  },
  {
    title: "The parcel goes out",
    body: "Logged with its courier and a tracking link the customer can open.",
    live: ["Courier log", "Tracking link"],
    soon: ["Pickup booking"],
  },
  {
    title: "The customer comes back",
    body: "The bill reaches them on WhatsApp. Cafés already ask every guest for feedback; replying to Google reviews comes next.",
    live: ["WhatsApp bill", "Café feedback"],
    soon: ["Review replies"],
  },
];

export function OrderJourney({ className }: { className?: string }) {
  return (
    <ol className={cn("grid gap-3 md:grid-cols-2 lg:grid-cols-4 lg:gap-4", className)}>
      {JOURNEY.map((step, i) => (
        <li key={step.title} className="relative rounded-2xl bg-white/[0.06] p-5 ring-1 ring-white/10">
          <p className="font-mono text-sm font-semibold text-saffron">0{i + 1}</p>
          <h3 className="mt-2 text-lg leading-snug font-bold">
            <span className="sr-only">Step {i + 1}: </span>
            {step.title}
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-white/65">{step.body}</p>
          <ul className="mt-4 flex flex-wrap gap-1.5" aria-label="What works today and what is coming">
            {step.live.map((l) => (
              <li key={l} className="inline-flex items-center gap-1 rounded-full bg-mint/20 px-2.5 py-1 text-xs font-semibold text-mint">
                <Check className="size-3" strokeWidth={3} aria-hidden /> {l}
                <span className="sr-only">(works today)</span>
              </li>
            ))}
            {step.soon.map((l) => (
              <li key={l} className="inline-flex items-center gap-1 rounded-full border border-dashed border-white/30 px-2.5 py-1 text-xs font-medium text-white/75">
                {l}
                <span className="sr-only">(coming soon)</span>
              </li>
            ))}
          </ul>
          {i < JOURNEY.length - 1 ? (
            <span
              aria-hidden
              className="absolute top-1/2 -right-[22px] z-10 hidden size-7 -translate-y-1/2 items-center justify-center rounded-full bg-saffron text-navy lg:flex"
            >
              <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 8h10M9 4l4 4-4 4" />
              </svg>
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
