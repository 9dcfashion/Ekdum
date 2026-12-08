import { Bell, Check, ChefHat, Clock, Minus, Plus, QrCode, ShoppingBag, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { Chip, Mock } from "./mocks";
import { PhoneFrame } from "./phone-mock";
import { MockQr, PAPER, TornEdge } from "./receipt";

/*
 * Illustrations for the café / QSR page: the floor, the kitchen and the bill.
 * Each one is a single labelled image for assistive tech. Every café, guest,
 * dish and number in them is sample data ("Brew & Bun, Udaipur").
 */

type FoodType = "veg" | "non_veg" | "egg";

const FOOD_TONE: Record<FoodType, string> = {
  veg: "border-[#1a8f3a] text-[#1a8f3a]",
  non_veg: "border-[#8b3a1a] text-[#8b3a1a]",
  egg: "border-[#c99700] text-[#c99700]",
};

/** The Indian food mark: green dot for veg, brown triangle for non-veg, yellow dot for egg. */
export function FoodMark({ type, className }: { type: FoodType; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-flex size-3 shrink-0 items-center justify-center rounded-[2px] border-[1.5px] bg-white", FOOD_TONE[type], className)}
    >
      {type === "non_veg" ? (
        <span className="size-[7px] bg-current [clip-path:polygon(50%_0,100%_100%,0_100%)]" />
      ) : (
        <span className="size-1.5 rounded-full bg-current" />
      )}
    </span>
  );
}

/* ------------------------------------------------------------ KOT ticket */

type KotItem = { qty: number; name: string; note?: string; addOn?: string };

const KOT_GROUPS: Array<{ station: string; items: KotItem[] }> = [
  {
    station: "Coffee bar",
    items: [
      { qty: 2, name: "Cold coffee", note: "less sugar" },
      { qty: 1, name: "Cappuccino (Large)", addOn: "+ Extra shot" },
    ],
  },
  { station: "Grill", items: [{ qty: 1, name: "Paneer wrap" }] },
];

function SlipRule() {
  return <div className="my-2 border-t border-dashed border-neutral-400" />;
}

/** A printed kitchen order ticket (KOT), split by station. */
export function KotTicketMock({ className }: { className?: string }) {
  return (
    <div
      role="img"
      aria-label="Sample kitchen order ticket: KOT 42 for table 7, three guests, taken by captain Aman. Coffee bar: two cold coffees with less sugar and a large cappuccino with an extra shot. Grill: one paneer wrap."
      className={cn("w-56 drop-shadow-xl select-none", className)}
    >
      <div className="px-4 pt-4 pb-3 font-mono text-[11px] leading-[1.55] text-neutral-800" style={{ backgroundColor: PAPER }}>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[15px] font-bold">KOT #42</span>
          <span>8:14 PM</span>
        </div>
        <p className="font-bold">TABLE 7 · DINE-IN · 3 GUESTS</p>
        <p>Captain: Aman</p>
        {KOT_GROUPS.map((group) => (
          <div key={group.station}>
            <SlipRule />
            <p className="text-[10px] font-bold tracking-[0.12em] uppercase">{group.station}</p>
            <ul>
              {group.items.map((item) => (
                <li key={item.name} className="grid grid-cols-[1.4rem_minmax(0,1fr)]">
                  <span className="font-bold">{item.qty}</span>
                  <span>
                    <span className="font-bold">{item.name}</span>
                    {item.note ? <span className="block">· {item.note}</span> : null}
                    {item.addOn ? <span className="block">{item.addOn}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <SlipRule />
        <p className="text-center">4 items · Brew &amp; Bun</p>
      </div>
      <TornEdge />
    </div>
  );
}

/* --------------------------------------------------------- Kitchen screen */

type Ticket = {
  kot: string;
  where: string;
  wait: string;
  late?: boolean;
  items: Array<{ qty: number; name: string; food: FoodType; note?: string; ready?: boolean }>;
};

const TICKETS: Ticket[] = [
  {
    kot: "KOT 39",
    where: "Table 3",
    wait: "12:40",
    late: true,
    items: [
      { qty: 2, name: "Veg burger", food: "veg" },
      { qty: 1, name: "Chicken tikka sandwich", food: "non_veg", ready: true },
    ],
  },
  {
    kot: "KOT 42",
    where: "Table 7",
    wait: "0:42",
    items: [{ qty: 1, name: "Paneer wrap", food: "veg" }],
  },
  {
    kot: "KOT 43",
    where: "Token 58",
    wait: "3:05",
    items: [{ qty: 1, name: "Egg bhurji bun", food: "egg", note: "extra butter" }],
  },
];

const STATIONS = ["All", "Coffee bar", "Grill"];

/** The kitchen display: one station's tickets, oldest first, late ones in orange. */
export function KitchenScreenMock({ className }: { className?: string }) {
  return (
    <div
      role="img"
      aria-label="Illustration of the kitchen screen for the grill station, with sample data. Three tickets: table 3 has waited 12 minutes and is shown in orange as late, with two veg burgers and a chicken tikka sandwich that is already ready; table 7 has a paneer wrap; takeaway token 58 has an egg bhurji bun with extra butter."
      className={cn("rounded-[1.6rem] bg-[#0f1230] p-2 shadow-2xl shadow-navy/30 select-none", className)}
    >
      <div className="rounded-[1.2rem] bg-navy p-3 text-white sm:p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="flex min-w-0 items-center gap-2 text-sm font-bold">
            <ChefHat className="size-4 shrink-0 text-saffron" aria-hidden />
            <span className="truncate">Kitchen · Grill</span>
          </p>
          <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-white/70">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-mint opacity-60 motion-reduce:animate-none" />
              <span className="relative inline-flex size-2 rounded-full bg-mint" />
            </span>
            Live
          </span>
        </div>
        <div className="mt-3 flex gap-1.5">
          {STATIONS.map((s) => (
            <span
              key={s}
              className={cn(
                "rounded-full px-2.5 py-1 text-[11px] font-semibold",
                s === "Grill" ? "bg-white text-navy" : "bg-white/10 text-white/70",
              )}
            >
              {s}
            </span>
          ))}
        </div>
        <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {TICKETS.map((t, index) => (
            <li
              key={t.kot}
              className={cn(
                "flex flex-col overflow-hidden rounded-xl bg-white text-navy",
                t.late && "ring-2 ring-saffron",
                index === 2 && "hidden sm:flex",
              )}
            >
              <div className={cn("flex items-center justify-between gap-1 px-2.5 py-1.5 text-[11px] font-bold", t.late ? "bg-saffron" : "bg-navy/[0.06]")}>
                <span className="truncate">{t.where}</span>
                <span className="tabular flex shrink-0 items-center gap-0.5">
                  <Clock className="size-3" aria-hidden /> {t.wait}
                </span>
              </div>
              <p className="px-2.5 pt-1.5 font-mono text-[10px] text-muted-foreground">{t.kot}</p>
              <ul className="flex-1 space-y-1 px-2.5 py-1.5">
                {t.items.map((item) => (
                  <li key={item.name} className={cn("flex items-start gap-1.5 text-[11px] leading-snug", item.ready && "text-muted-foreground line-through")}>
                    <FoodMark type={item.food} className="mt-0.5" />
                    <span className="min-w-0">
                      <span className="font-bold">{item.qty} ×</span> {item.name}
                      {item.note ? <span className="block text-[10px] text-[#b85f00]">{item.note}</span> : null}
                    </span>
                  </li>
                ))}
              </ul>
              <span className="m-2 mt-auto rounded-lg bg-mint/20 py-1.5 text-center text-[11px] font-bold text-[#0b7f76]">Mark ready</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 flex items-center gap-1.5 text-[11px] text-white/60">
          <span aria-hidden className="size-2.5 rounded-[3px] bg-saffron" /> Waiting over 10 minutes. You choose the limit.
        </p>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------- Table floor */

type TableTile = { name: string; state: "free" | "eating" | "check"; seats?: number; mins?: number; total?: string; qr?: boolean };

const TABLES: TableTile[] = [
  { name: "T1", state: "free", seats: 2 },
  { name: "T2", state: "eating", mins: 32, total: "₹1,240" },
  { name: "T3", state: "eating", mins: 48, total: "₹980" },
  { name: "T4", state: "check", total: "₹1,560" },
  { name: "T5", state: "free", seats: 4 },
  { name: "T6", state: "eating", mins: 12, total: "₹420" },
  { name: "T7", state: "eating", mins: 26, total: "₹412", qr: true },
  { name: "T8", state: "free", seats: 6 },
];

/** The floor: tables by area with timers and running totals, plus a QR order waiting to be accepted. */
export function TableGridMock({ className }: { className?: string }) {
  return (
    <Mock
      className={className}
      label="Illustration of the tables screen with sample data: eight tables inside, three free, four with guests showing minutes seated and the running total, and table 4 with its check printed. A new order from the QR code on table 9 waits to be accepted or rejected."
    >
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold">Tables</p>
        <p className="text-xs text-muted-foreground">Friday, 8:40 PM</p>
      </div>
      <div className="mt-3 flex gap-1.5">
        <Chip className="bg-navy text-white">Inside · 8</Chip>
        <Chip className="bg-muted text-muted-foreground">Terrace · 4</Chip>
        <Chip className="bg-muted text-muted-foreground">Counter · 3</Chip>
      </div>

      <div className="mt-3 flex items-center gap-2 rounded-xl bg-saffron/15 px-3 py-2.5">
        <Bell className="size-4 shrink-0 text-[#b85f00]" aria-hidden />
        <p className="min-w-0 flex-1 text-xs">
          <span className="font-semibold">Table 9</span> ordered from the QR · 3 items
        </p>
        <span className="hidden shrink-0 rounded-md border px-2 py-1 text-[11px] font-semibold sm:inline">Reject</span>
        <span className="shrink-0 rounded-md bg-navy px-2 py-1 text-[11px] font-semibold text-white">Accept</span>
      </div>

      <ul className="mt-3 grid grid-cols-4 gap-2">
        {TABLES.map((t) => (
          <li
            key={t.name}
            className={cn(
              "relative flex min-h-[4.75rem] flex-col justify-between gap-1 rounded-xl p-2 text-[11px] leading-tight",
              t.state === "free" && "border-2 border-dashed border-navy/15 text-muted-foreground",
              t.state === "eating" && "bg-navy text-white",
              t.state === "check" && "bg-saffron text-navy",
            )}
          >
            <span className="flex items-center justify-between text-sm font-bold">
              {t.name}
              {t.qr ? <QrCode className="size-3.5 text-mint" aria-hidden /> : null}
            </span>
            {t.state === "free" ? (
              <span className="flex items-center gap-1">
                <Users className="size-3" aria-hidden /> {t.seats}
              </span>
            ) : (
              <span>
                <span className="block opacity-75">{t.state === "check" ? "Check" : `${t.mins} min`}</span>
                <span className="tabular block font-bold">{t.total}</span>
              </span>
            )}
          </li>
        ))}
      </ul>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px] border-2 border-dashed border-navy/25" /> Free
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px] bg-navy" /> Eating
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px] bg-saffron" /> Check printed
        </span>
        <span className="flex items-center gap-1.5">
          <QrCode className="size-3 text-[#0b7f76]" aria-hidden /> Ordered by QR
        </span>
      </div>
    </Mock>
  );
}

/* ------------------------------------------------------------ QR menu */

const MENU: Array<{ name: string; food: FoodType; price: string; hint?: string; qty?: number; soldOut?: boolean }> = [
  { name: "Cold coffee", food: "veg", price: "₹140", hint: "Less sugar", qty: 2 },
  { name: "Cappuccino", food: "veg", price: "₹120", hint: "Regular or Large · add-ons" },
  { name: "Blueberry cheesecake", food: "veg", price: "₹190", soldOut: true },
  { name: "Chicken tikka sandwich", food: "non_veg", price: "₹180" },
];

/** A guest's phone after scanning the table QR: the live menu, in the browser. */
export function QrMenuPhoneMock({ className }: { className?: string }) {
  return (
    <PhoneFrame
      className={className}
      time="8:14"
      label="A guest's phone showing the Brew and Bun menu for table 4 in the browser, with sample data: today's special of masala chai with bun maska for 79 rupees, two cold coffees added, a cappuccino with sizes and add-ons, the blueberry cheesecake marked sold out for today, and a button to place the order."
    >
      <div className="border-b bg-white px-4 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-[14px] leading-tight font-extrabold">Brew &amp; Bun</p>
            <p className="truncate text-[9px] text-muted-foreground">Fatehpura, Udaipur</p>
          </div>
          <span className="shrink-0 rounded-full bg-navy px-2 py-0.5 text-[9px] font-bold text-white">Table 4</span>
        </div>
        <div className="mt-2 flex gap-1">
          {["All", "Coffee", "Food", "Desserts"].map((c, i) => (
            <span
              key={c}
              className={cn("rounded-full px-2 py-0.5 text-[9px] font-semibold", i === 0 ? "bg-saffron text-navy" : "bg-muted text-muted-foreground")}
            >
              {c}
            </span>
          ))}
        </div>
      </div>

      <div className="space-y-2 px-3 pt-2.5 pb-3">
        <div className="rounded-xl border border-saffron/40 bg-saffron/10 p-2.5">
          <p className="text-[8px] font-bold tracking-[0.12em] text-[#b85f00] uppercase">Today&apos;s special</p>
          <div className="mt-1 flex items-center justify-between gap-2">
            <p className="flex min-w-0 items-center gap-1.5 text-[11px] font-bold">
              <FoodMark type="veg" />
              <span className="truncate">Masala chai + bun maska</span>
            </p>
            <span className="tabular shrink-0 text-[11px] font-bold">₹79</span>
          </div>
        </div>

        <ul className="divide-y overflow-hidden rounded-xl border bg-white">
          {MENU.map((dish) => (
            <li key={dish.name} className={cn("flex items-center gap-2 px-2.5 py-2", dish.soldOut && "bg-muted/60")}>
              <FoodMark type={dish.food} />
              <div className="min-w-0 flex-1">
                <p className={cn("truncate text-[11px] font-semibold", dish.soldOut && "text-muted-foreground")}>{dish.name}</p>
                <p className={cn("tabular truncate text-[9px] text-muted-foreground", dish.soldOut && "line-through")}>
                  {dish.price}
                  {dish.hint ? ` · ${dish.hint}` : ""}
                </p>
              </div>
              {dish.soldOut ? (
                <span className="shrink-0 rounded-md bg-white px-1.5 py-0.5 text-[8px] font-bold text-muted-foreground ring-1 ring-border">
                  Sold out today
                </span>
              ) : dish.qty ? (
                <span className="flex shrink-0 items-center gap-1.5 rounded-md bg-navy px-1.5 py-0.5 text-[10px] font-bold text-white">
                  <Minus className="size-2.5" aria-hidden /> {dish.qty} <Plus className="size-2.5" aria-hidden />
                </span>
              ) : (
                <span className="shrink-0 rounded-md border border-navy/20 px-2 py-0.5 text-[9px] font-bold">Add</span>
              )}
            </li>
          ))}
        </ul>
      </div>

      <div className="flex items-center justify-between gap-2 bg-navy px-3.5 pt-2.5 pb-4 text-white">
        <span className="text-[10px]">
          2 items · <span className="tabular font-bold">₹280</span>
        </span>
        <span className="rounded-lg bg-saffron px-2.5 py-1 text-[10px] font-bold text-navy">Place order</span>
      </div>
    </PhoneFrame>
  );
}

/* ----------------------------------------------------------- Pickup screen */

/** The TV by the counter: tokens being made, and tokens ready to collect. */
export function PickupScreenMock({ className }: { className?: string }) {
  return (
    <div
      role="img"
      aria-label="Illustration of the pickup screen on a TV with sample data: tokens 58, 61 and 62 are being prepared, and tokens 55, 57 and 60 are ready to collect at the counter."
      className={cn("select-none", className)}
    >
      <div className="rounded-2xl bg-neutral-900 p-2 shadow-2xl shadow-navy/30">
        <div className="overflow-hidden rounded-lg bg-white text-navy">
          <div className="flex items-center justify-between bg-navy px-4 py-2 text-white">
            <span className="text-xs font-bold">Brew &amp; Bun · Pickup</span>
            <span className="tabular text-[11px] text-white/70">8:41 PM</span>
          </div>
          <div className="grid grid-cols-2">
            <div className="p-3 sm:p-4">
              <p className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">Preparing</p>
              <ul className="mt-2 grid grid-cols-3 gap-1.5">
                {["58", "61", "62"].map((n) => (
                  <li key={n} className="tabular rounded-lg bg-muted py-1.5 text-center text-lg font-bold text-navy/60 sm:text-xl">
                    {n}
                  </li>
                ))}
              </ul>
            </div>
            <div className="bg-mint/15 p-3 sm:p-4">
              <p className="text-[11px] font-bold tracking-wider text-[#0b7f76] uppercase">Ready, please collect</p>
              <ul className="mt-2 grid grid-cols-3 gap-1.5">
                {["55", "57", "60"].map((n) => (
                  <li key={n} className="tabular rounded-lg bg-white py-1.5 text-center text-lg font-extrabold text-[#0b7f76] shadow-xs sm:text-xl">
                    {n}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
      <div aria-hidden className="mx-auto h-3 w-10 bg-neutral-800" />
      <div aria-hidden className="mx-auto h-1.5 w-28 rounded-full bg-neutral-800" />
    </div>
  );
}

/* ------------------------------------------------------- Check and payment */

const CHECK_LINES = [
  { qty: 2, name: "Cold coffee", amount: "₹280.00" },
  { qty: 1, name: "Paneer wrap", amount: "₹132.00" },
];

const PAY_MODES = ["UPI link", "Cash", "Card", "On tab"];

/** A table's check split into two bills, paid by a UPI link that staff confirm. */
export function CheckMock({ className }: { className?: string }) {
  return (
    <Mock
      className={className}
      label="Illustration of the bill for table 7 split into two bills, with sample data. Bill 1 has two cold coffees and a paneer wrap for 412 rupees including 5 percent GST; service charge is off. The guest was sent a UPI payment link, tapped I have paid, and the cashier is about to confirm the payment."
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold">Table 7 · 3 guests</p>
          <p className="text-[11px] text-muted-foreground">Captain Aman · seated 8:12 PM</p>
        </div>
        <Chip className="shrink-0 bg-navy/10 text-navy">Split into 2 bills</Chip>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-1.5 text-xs">
        <span className="rounded-lg bg-navy px-3 py-2 font-semibold text-white">
          Bill 1 · <span className="tabular">₹412</span>
        </span>
        <span className="rounded-lg bg-muted px-3 py-2 font-semibold text-muted-foreground">
          Bill 2 · <span className="tabular">₹270</span>
        </span>
      </div>

      <dl className="mt-3 space-y-1.5 text-sm">
        {CHECK_LINES.map((line) => (
          <div key={line.name} className="flex justify-between gap-2">
            <dt>
              {line.qty} × {line.name}
            </dt>
            <dd className="tabular">{line.amount}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-2 text-xs text-muted-foreground">
          <dt>Includes CGST 2.5% + SGST 2.5%</dt>
          <dd className="tabular">₹19.62</dd>
        </div>
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <dt>Service charge (optional)</dt>
          <dd>
            <span className="rounded-full border px-2 py-0.5 text-[10px] font-semibold">Off</span>
          </dd>
        </div>
        <div className="flex justify-between gap-2 border-t pt-2 text-base font-bold">
          <dt>Total</dt>
          <dd className="tabular">₹412.00</dd>
        </div>
      </dl>

      <div className="mt-3 grid grid-cols-4 gap-1.5">
        {PAY_MODES.map((mode, i) => (
          <span
            key={mode}
            className={cn("rounded-lg px-1 py-1.5 text-center text-[11px] font-semibold", i === 0 ? "bg-saffron text-navy" : "bg-muted text-muted-foreground")}
          >
            {mode}
          </span>
        ))}
      </div>

      <div className="mt-3 flex items-center gap-3 rounded-xl border p-3">
        <MockQr className="size-12 text-navy" background="#ffffff" />
        <div className="min-w-0 flex-1 text-xs">
          <p className="font-semibold">Rohan tapped &ldquo;I have paid&rdquo;</p>
          <p className="text-muted-foreground">8:52 PM · ₹412 by UPI</p>
        </div>
        <span className="shrink-0 rounded-md bg-navy px-2 py-1.5 text-[11px] font-semibold text-white">Confirm</span>
      </div>
    </Mock>
  );
}

/* --------------------------------------------------------- Counter token */

/** A quick-service counter: a takeaway order with its token number. */
export function TokenOrderMock({ className }: { className?: string }) {
  return (
    <Mock
      className={className}
      label="Illustration of a counter order with sample data: takeaway token 58 for Neha, one egg bhurji bun and one cold coffee, 250 rupees paid by UPI and sent to the kitchen."
    >
      <div className="flex items-center gap-3">
        <span className="flex size-14 shrink-0 flex-col items-center justify-center rounded-2xl bg-saffron text-navy">
          <span className="text-[9px] leading-none font-bold uppercase">Token</span>
          <span className="tabular text-2xl leading-none font-extrabold">58</span>
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 font-semibold">
            <ShoppingBag className="size-4 shrink-0" aria-hidden /> Takeaway · Neha
          </p>
          <p className="text-xs text-muted-foreground">Counter · 8:38 PM</p>
        </div>
      </div>
      <ul className="mt-3 divide-y rounded-xl border text-xs">
        <li className="flex items-center gap-2 px-3 py-2">
          <FoodMark type="egg" />
          <span className="min-w-0 flex-1 truncate">1 × Egg bhurji bun</span>
          <span className="tabular">₹110</span>
        </li>
        <li className="flex items-center gap-2 px-3 py-2">
          <FoodMark type="veg" />
          <span className="min-w-0 flex-1 truncate">1 × Cold coffee</span>
          <span className="tabular">₹140</span>
        </li>
      </ul>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <Chip className="bg-success/15 text-success">
          <Check className="size-3" strokeWidth={3} aria-hidden /> Paid ₹250 by UPI
        </Chip>
        <Chip className="bg-navy/10 text-navy">
          <ChefHat className="size-3" aria-hidden /> Sent to kitchen
        </Chip>
      </div>
    </Mock>
  );
}
