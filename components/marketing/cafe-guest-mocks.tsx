import { ArrowRightLeft, Bell, Check, Gift, MessageCircle, Star, Trash2 } from "lucide-react";
import { LogoMark } from "@/components/brand";
import { cn } from "@/lib/utils";
import { FoodMark } from "./cafe-mocks";
import { Chip, Mock } from "./mocks";

/*
 * Illustrations for the café / QSR page: the night report, guests, offers,
 * feedback and kitchen stock. Each is one labelled image for assistive tech.
 * Every name and number in them is sample data.
 */

/** WhatsApp's chat wallpaper and header colours, so the bubbles read as WhatsApp. */
const CHAT_BG = "bg-[#EDE8E1]";
const CHAT_HEADER = "bg-[#0b7f76]";

function ChatHeader({ title, subtitle, sethly }: { title: string; subtitle: string; sethly?: boolean }) {
  return (
    <div className={cn("flex items-center gap-2.5 px-4 py-2.5 text-white", CHAT_HEADER)}>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white">
        {sethly ? <LogoMark className="size-5" /> : <span className="text-[11px] font-bold text-[#0b7f76]">B&amp;B</span>}
      </span>
      <div className="min-w-0">
        <p className="truncate text-[13px] font-semibold">{title}</p>
        <p className="truncate text-[10px] text-white/75">{subtitle}</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ Night report */

const REPORT: Array<{ label: string; value: string; note?: string; good?: boolean }> = [
  { label: "Sales", value: "₹48,200", note: "126 bills" },
  { label: "Cash", value: "₹18,450", note: "counted, matches", good: true },
  { label: "UPI · Card", value: "₹21,920 · ₹7,830" },
  { label: "Cancelled after KOT", value: "3 items · ₹540", note: "Aman 2, Ravi 1" },
  { label: "Free dishes", value: "2 · ₹380", note: "birthday guest, late order" },
  { label: "Discounts", value: "11 bills · ₹1,860" },
];

/** The day-close summary that reaches the owner's WhatsApp. */
export function NightReportMock({ className }: { className?: string }) {
  return (
    <Mock
      className={cn("overflow-hidden p-0 sm:p-0", className)}
      label="Illustration of the night report on the owner's WhatsApp, with sample data: Brew and Bun closed the day at 11:40 PM with sales of 48,200 rupees from 126 bills; cash of 18,450 rupees counted and matching; 21,920 by UPI and 7,830 by card; 3 items cancelled after the KOT worth 540 rupees, by Aman and Ravi; 2 free dishes worth 380 rupees with their reasons; and discounts on 11 bills."
    >
      <ChatHeader sethly title="Sethly" subtitle="Night report · Brew & Bun" />
      <div className={cn("p-3 sm:p-4", CHAT_BG)}>
        <div className="max-w-[92%] rounded-xl rounded-tl-none bg-white p-3 text-xs shadow-xs">
          <p className="font-bold">Brew &amp; Bun · Friday</p>
          <p className="text-[11px] text-muted-foreground">Day closed at 11:40 PM by Kiran</p>
          <dl className="mt-2.5 space-y-1.5">
            {REPORT.map((row) => (
              <div key={row.label} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3">
                <dt className="text-muted-foreground">{row.label}</dt>
                <dd className="tabular text-right font-semibold">{row.value}</dd>
                {row.note ? (
                  <dd className={cn("col-span-2 flex items-center gap-1 text-[11px]", row.good ? "text-success" : "text-muted-foreground")}>
                    {row.good ? <Check className="size-3" strokeWidth={3} aria-hidden /> : null}
                    {row.note}
                  </dd>
                ) : null}
              </div>
            ))}
          </dl>
          <p className="mt-2 text-right text-[10px] text-muted-foreground">11:41 PM</p>
        </div>
      </div>
    </Mock>
  );
}

/* --------------------------------------------------------------- Guests */

const PROFILE = [
  { label: "Favourites", value: "Cold coffee, paneer wrap" },
  { label: "Usually", value: "Fri & Sat evening" },
  { label: "Last visit", value: "32 days ago" },
];

const GROUPS = [
  { name: "Slipping away", hint: "no visit in 30 days", count: 310 },
  { name: "New this month", count: 212 },
  { name: "Regulars", hint: "4+ visits in 60 days", count: 186 },
  { name: "Big spenders", hint: "₹2,000+ in 30 days", count: 41 },
  { name: "Birthdays this week", count: 23 },
];
const MAX_GROUP = Math.max(...GROUPS.map((g) => g.count));

/** A guest's profile, built from their bills, and the groups Sethly makes. */
export function GuestMock({ className }: { className?: string }) {
  return (
    <Mock
      className={className}
      label="Illustration of a guest profile with sample data: Rohan Sharma has visited 14 times and spent 6,820 rupees, an average bill of 487 rupees. His favourites are cold coffee and the paneer wrap, he usually comes on Friday and Saturday evenings, his last visit was 32 days ago, he has 1,000 reward points and he said yes to offers. Below, guest groups: 310 slipping away, 212 new this month, 186 regulars, 41 big spenders and 23 birthdays this week."
    >
      <div className="flex items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-saffron/20 text-sm font-bold">RS</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">Rohan Sharma</p>
          <p className="truncate text-xs text-muted-foreground">98290 ••••• · Udaipur</p>
        </div>
        <Chip className="shrink-0 bg-mint/15 text-[#0b7f76]">
          <Check className="size-3" strokeWidth={3} aria-hidden /> Said yes to offers
        </Chip>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {[
          { label: "Visits", value: "14" },
          { label: "Spent", value: "₹6,820" },
          { label: "Avg. bill", value: "₹487" },
        ].map((s) => (
          <div key={s.label} className="rounded-lg bg-muted px-2.5 py-2">
            <p className="text-[11px] text-muted-foreground">{s.label}</p>
            <p className="tabular text-sm font-bold">{s.value}</p>
          </div>
        ))}
      </div>

      <dl className="mt-3 space-y-1 text-xs">
        {PROFILE.map((row) => (
          <div key={row.label} className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="truncate text-right font-medium">{row.value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 flex items-center gap-2 rounded-xl bg-saffron/15 px-3 py-2 text-xs">
        <Gift className="size-4 shrink-0 text-[#b85f00]" aria-hidden />
        <span className="min-w-0 flex-1 truncate">
          <span className="tabular font-semibold">1,000 points</span> · a free brownie is ready
        </span>
      </div>

      <p className="mt-4 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Groups Sethly makes for you</p>
      <ul className="mt-2 space-y-2">
        {GROUPS.map((g) => (
          <li key={g.name} className="grid grid-cols-[minmax(0,1fr)_2.25rem] items-center gap-x-2 text-xs">
            <span className="truncate">
              <span className="font-medium">{g.name}</span>
              {g.hint ? <span className="text-muted-foreground"> · {g.hint}</span> : null}
            </span>
            <span className="tabular text-right font-semibold">{g.count}</span>
            <span className="col-span-2 mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
              <span className="block h-full rounded-full bg-navy" style={{ width: `${(g.count / MAX_GROUP) * 100}%` }} />
            </span>
          </li>
        ))}
      </ul>
    </Mock>
  );
}

/* --------------------------------------------------------- WhatsApp offer */

/** An offer as the guest sees it on WhatsApp, with the way to stop offers. */
export function OfferMessageMock({ className }: { className?: string }) {
  return (
    <Mock
      className={cn("overflow-hidden p-0 sm:p-0", className)}
      label="Illustration of a WhatsApp offer from Brew and Bun to a guest who said yes to offers: Hi Rohan, it's been a while! Your cold coffee is on us this Saturday or Sunday. Just show this message at the counter. The message ends with a link to stop offers."
    >
      <ChatHeader title="Brew & Bun" subtitle="Business account" />
      <div className={cn("p-3 sm:p-4", CHAT_BG)}>
        <div className="max-w-[92%] rounded-xl rounded-tl-none bg-white p-3 text-xs leading-relaxed shadow-xs">
          <p>
            Hi Rohan, it&apos;s been a while! Your cold coffee is on us this Saturday or Sunday. Just show this message at the
            counter.
          </p>
          <p className="mt-1.5 text-muted-foreground">Brew &amp; Bun, Fatehpura</p>
          <p className="mt-2 border-t pt-2 text-[11px] text-sky-700 underline underline-offset-2">Don&apos;t want offers? Stop them here</p>
          <p className="mt-1 text-right text-[10px] text-muted-foreground">1:02 PM</p>
        </div>
      </div>
    </Mock>
  );
}

/* ------------------------------------------------------- Feedback + review */

/** The guest rates the visit, sees the Google review link whatever they rate, and a low rating alerts the manager. */
export function FeedbackMock({ className }: { className?: string }) {
  return (
    <div
      role="img"
      aria-label="Illustration with sample data. A guest is asked how the visit to Brew and Bun was and gives 4 stars, then sees a button to review the café on Google, shown to every guest whatever they rate. Separately, the manager gets an alert: another guest rated 2 out of 5 and said the food was cold."
      className={cn("space-y-3 select-none", className)}
    >
      <div className="rounded-2xl border bg-card p-4 text-sm shadow-sm sm:p-5">
        <p className="font-semibold">How was your visit to Brew &amp; Bun?</p>
        <div className="mt-2 flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <Star key={n} className={cn("size-6", n <= 4 ? "fill-saffron text-saffron" : "text-muted-foreground/40")} aria-hidden />
          ))}
        </div>
        <p className="mt-2 rounded-lg bg-muted px-3 py-2 text-xs">Loved the cold coffee. Music was a bit loud.</p>
        <p className="mt-3 text-xs text-muted-foreground">Thank you! Would you share it on Google too?</p>
        <span className="mt-2 flex items-center justify-center gap-1.5 rounded-lg border-2 border-navy/15 py-2 text-xs font-bold">
          <Star className="size-3.5 fill-saffron text-saffron" aria-hidden /> Review us on Google
        </span>
      </div>
      <div className="flex items-start gap-3 rounded-2xl bg-navy p-4 text-white shadow-lg shadow-navy/20">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-saffron text-navy">
          <Bell className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 text-xs">
          <p className="font-semibold">Low rating · 2 of 5</p>
          <p className="mt-0.5 text-white/75">&ldquo;Food was cold.&rdquo; Neha, 98290 •••••</p>
          <p className="mt-1 flex items-center gap-1 text-[10px] text-white/55">
            <MessageCircle className="size-3" aria-hidden /> Sent to the manager · 8:57 PM
          </p>
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------- Kitchen stock */

const RECIPE = [
  { item: "Milk", qty: "200 ml", cost: "₹11.60" },
  { item: "Coffee", qty: "18 g", cost: "₹18.00" },
  { item: "Sugar syrup", qty: "15 ml", cost: "₹1.80" },
];

const USED_TODAY = [
  { item: "Milk", qty: "−24 L" },
  { item: "Coffee", qty: "−2.16 kg" },
  { item: "Sugar syrup", qty: "−1.8 L" },
];

/** A recipe card with food cost, what today's sales took out of stock, wastage and a transfer. */
export function RecipeMock({ className }: { className?: string }) {
  return (
    <Mock
      className={className}
      label="Illustration of a recipe card with sample data: a 300 ml cold coffee sells at 140 rupees and uses 200 ml milk, 18 grams of coffee and 15 ml sugar syrup, a cost of 31 rupees 40 paise per cup, so food cost is 22 percent. 120 cups sold today took 24 litres of milk, 2.16 kg of coffee and 1.8 litres of syrup out of stock. Below, 2 litres of spilt milk logged as wastage, and 5 kg of paneer received from the central kitchen."
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 font-semibold">
            <FoodMark type="veg" /> <span className="truncate">Cold coffee, 300 ml</span>
          </p>
          <p className="text-xs text-muted-foreground">Recipe · sells at ₹140</p>
        </div>
        <Chip className="shrink-0 bg-success/15 text-success">Food cost 22%</Chip>
      </div>
      <div className="mt-3 divide-y rounded-xl border text-xs">
        {RECIPE.map((r) => (
          <div key={r.item} className="grid grid-cols-[minmax(0,1fr)_4rem_4rem] gap-2 px-3 py-2">
            <span className="truncate">{r.item}</span>
            <span className="tabular text-right text-muted-foreground">{r.qty}</span>
            <span className="tabular text-right">{r.cost}</span>
          </div>
        ))}
        <div className="flex justify-between gap-2 px-3 py-2 font-semibold">
          <span>Cost per cup</span>
          <span className="tabular">₹31.40</span>
        </div>
      </div>

      <p className="mt-4 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Out of stock today · 120 cups sold</p>
      <ul className="mt-2 grid grid-cols-3 gap-2">
        {USED_TODAY.map((u) => (
          <li key={u.item} className="rounded-lg bg-muted px-2.5 py-2">
            <p className="truncate text-[11px] text-muted-foreground">{u.item}</p>
            <p className="tabular text-sm font-semibold text-destructive">{u.qty}</p>
          </li>
        ))}
      </ul>

      <div className="mt-3 flex flex-wrap gap-1.5">
        <Chip className="bg-rose-100 text-rose-700">
          <Trash2 className="size-3" aria-hidden /> Wastage: 2 L milk, spilt
        </Chip>
        <Chip className="bg-sky-100 text-sky-800">
          <ArrowRightLeft className="size-3" aria-hidden /> 5 kg paneer in from central kitchen
        </Chip>
      </div>
    </Mock>
  );
}
