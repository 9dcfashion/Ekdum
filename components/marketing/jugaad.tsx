import { AlertTriangle, FileSpreadsheet } from "lucide-react";
import { cn } from "@/lib/utils";

/*
 * Chapter 1 illustration: the six places a shop owner checks today, scattered
 * across the counter and tied together by one tangled thread.
 *
 * Every size is in container-query units (cqw), so the whole collage scales
 * like an image from a 320px phone to a desktop column.
 */

const CHATS = ["Bhaiya, parcel kab aayega?", "Rate list bhejo please", "GST wala bill chahiye"];

const SHEET = [
  { item: "Basmati 5kg", qty: "27", when: "Mon", bad: false },
  { item: "Tea 500g", qty: "??", when: "—", bad: true },
  { item: "Sugar 1kg", qty: "12?", when: "Sat", bad: true },
  { item: "Ghee 1L", qty: "8", when: "Thu", bad: false },
];

const SHADOW = "shadow-[0_1.4cqw_3cqw_-0.8cqw_rgba(25,29,61,0.35)]";

export function JugaadIllustration({ className }: { className?: string }) {
  return (
    <div
      role="img"
      aria-label="Illustration of a crowded shop counter: a red bahi-khata ledger, a calculator, a phone full of customer messages, a sticky note with a courier tracking number, a stock spreadsheet full of question marks, and an online store tab whose stock does not match the shop."
      className={cn("@container relative mx-auto aspect-[5/4] w-full max-w-[36rem] select-none", className)}
    >
      {/* The thread that "connects" it all today: by hand. */}
      <svg viewBox="0 0 500 400" className="absolute inset-0 size-full" aria-hidden>
        <path
          d="M95 120 C 180 50, 230 220, 262 168 S 360 52, 410 140 S 478 300, 382 322 S 262 262, 232 336 S 118 384, 92 300 S 54 206, 128 214"
          fill="none"
          stroke="#F9900F"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray="1 7"
        />
      </svg>

      {/* Bahi-khata */}
      <div className="absolute top-[4%] left-[3%] w-[30%] -rotate-[7deg]">
        <div className={cn("relative aspect-[3/4] rounded-[1.4cqw] bg-[#A51C1C] p-[1.6cqw]", SHADOW)}>
          <div className="flex h-full flex-col items-center justify-center rounded-[0.8cqw] border-[0.35cqw] border-dashed border-[#F5C542]/80 text-center">
            <span className="text-[4cqw] leading-none font-bold text-[#F5C542]">शुभ लाभ</span>
            <span className="mt-[1.4cqw] text-[1.7cqw] font-semibold tracking-[0.08em] text-[#F5C542]/80 uppercase">Bahi-khata</span>
            <span className="text-[1.7cqw] font-semibold text-[#F5C542]/60">2026</span>
          </div>
          <span className="absolute top-1/2 -right-[2.4cqw] h-[0.6cqw] w-[5cqw] rounded-full bg-[#F5C542]" />
        </div>
      </div>

      {/* Phone full of customer messages */}
      <div className="absolute top-[1%] right-[4%] w-[31%] rotate-[5deg]">
        <div className={cn("rounded-[3.2cqw] bg-navy p-[0.9cqw]", SHADOW)}>
          <div className="overflow-hidden rounded-[2.5cqw] bg-[#EDE8E1]">
            <div className="flex items-center justify-between bg-[#0b7f76] px-[2cqw] py-[1.4cqw] text-white">
              <span className="text-[1.9cqw] font-semibold">Customers</span>
              <span className="rounded-full bg-white px-[1cqw] text-[1.6cqw] font-bold text-[#0b7f76]">38</span>
            </div>
            <div className="space-y-[1.1cqw] p-[1.6cqw]">
              {CHATS.map((c) => (
                <p key={c} className="w-fit max-w-[92%] rounded-[1.2cqw] rounded-tl-none bg-white px-[1.4cqw] py-[0.9cqw] text-[1.75cqw] leading-snug text-navy">
                  {c}
                </p>
              ))}
              <p className="ml-auto w-fit rounded-[1.2cqw] rounded-tr-none bg-[#D9F7C9] px-[1.4cqw] py-[0.9cqw] text-[1.75cqw] text-navy">
                Ek minute…
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Sticky note with a tracking number */}
      <div className={cn("absolute top-[33%] left-[36%] w-[25%] -rotate-[4deg] bg-[#FDE68A] px-[1.8cqw] pt-[2.4cqw] pb-[1.8cqw]", SHADOW)}>
        <span className="absolute -top-[1cqw] left-1/2 size-[2.2cqw] -translate-x-1/2 rounded-full bg-[#DC2626] shadow" />
        <p className="text-[2cqw] leading-snug font-bold text-[#5b4300]">Delhivery</p>
        <p className="font-mono text-[1.7cqw] leading-snug text-[#5b4300]">AWB 7741 2290 18</p>
        <p className="mt-[0.6cqw] text-[1.7cqw] leading-snug text-[#5b4300]">Anita, Udaipur. Paid??</p>
      </div>

      {/* Calculator */}
      <div className="absolute bottom-[5%] left-[5%] w-[21%] rotate-[6deg]">
        <div className={cn("rounded-[1.6cqw] bg-navy-soft p-[1.4cqw]", SHADOW)}>
          <p className="tabular rounded-[0.6cqw] bg-[#C9D3B6] px-[1cqw] py-[0.7cqw] text-right font-mono text-[2.6cqw] font-semibold text-navy">
            18,450.
          </p>
          <div className="mt-[1.2cqw] grid grid-cols-4 gap-[0.8cqw]">
            {Array.from({ length: 16 }, (_, i) => (
              <span key={i} className={cn("aspect-square rounded-[0.5cqw]", i === 15 ? "bg-saffron" : "bg-white/20")} />
            ))}
          </div>
        </div>
      </div>

      {/* Online store tab that disagrees with the shop */}
      <div className={cn("absolute bottom-[3%] left-[29%] z-10 w-[33%] rotate-[3deg] overflow-hidden rounded-[1.4cqw] bg-white", SHADOW)}>
        <div className="flex items-center gap-[0.7cqw] border-b bg-muted px-[1.4cqw] py-[1cqw]">
          <span className="size-[1.1cqw] rounded-full bg-[#F87171]" />
          <span className="size-[1.1cqw] rounded-full bg-[#FBBF24]" />
          <span className="size-[1.1cqw] rounded-full bg-[#34D399]" />
          <span className="ml-[0.8cqw] truncate rounded-full bg-white px-[1.2cqw] text-[1.5cqw] text-muted-foreground">online store · admin</span>
        </div>
        <div className="p-[1.6cqw]">
          <p className="text-[2.1cqw] font-bold text-navy">3 new orders</p>
          <p className="mt-[0.8cqw] flex items-center gap-[0.8cqw] rounded-[0.8cqw] bg-[#FEF2F2] px-[1.2cqw] py-[0.8cqw] text-[1.6cqw] text-[#B91C1C]">
            <AlertTriangle className="size-[1.9cqw] shrink-0" aria-hidden />
            Online 27, shelf 24
          </p>
        </div>
      </div>

      {/* Stock spreadsheet nobody trusts */}
      <div className={cn("absolute right-[2%] bottom-[4%] w-[37%] -rotate-[3deg] overflow-hidden rounded-[1.2cqw] bg-white", SHADOW)}>
        <div className="flex items-center gap-[0.8cqw] border-b px-[1.4cqw] py-[1cqw]">
          <FileSpreadsheet className="size-[2.2cqw] shrink-0 text-success" aria-hidden />
          <span className="truncate font-mono text-[1.6cqw] text-navy">stock_final_v3 (2).xlsx</span>
        </div>
        <div className="divide-y font-mono text-[1.6cqw]">
          {SHEET.map((r) => (
            <div key={r.item} className="grid grid-cols-[minmax(0,1fr)_3.5cqw_3.5cqw] gap-[1cqw] px-[1.4cqw] py-[0.7cqw] text-navy">
              <span className="truncate">{r.item}</span>
              <span className={cn("text-right font-semibold", r.bad && "text-[#DC2626]")}>{r.qty}</span>
              <span className="text-right text-muted-foreground">{r.when}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
