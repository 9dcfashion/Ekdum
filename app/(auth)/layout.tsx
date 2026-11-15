import { CheckCircle2 } from "lucide-react";
import { Logo, PoweredBy, TAGLINE } from "@/components/brand";

const POINTS = [
  "GST bills in seconds, on any phone, tablet or PC",
  "Stock, purchases and staff in one simple app",
  "Keeps billing even when the internet doesn't",
];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-navy p-10 text-white lg:flex xl:p-14">
        {/* the logo's tiles, large and quiet */}
        <div aria-hidden className="pointer-events-none absolute -right-16 -bottom-16 grid grid-cols-3 gap-4 opacity-90">
          {["bg-saffron", "bg-saffron", "bg-saffron", "bg-saffron", "bg-white/10", "bg-mint", "bg-white/10", "bg-white/10", "bg-white/10"].map((c, i) => (
            <span key={i} className={`size-24 rounded-3xl ${c}`} />
          ))}
        </div>
        <Logo tone="light" className="relative h-9" />
        <div className="relative max-w-md">
          <p className="text-sm font-bold tracking-wide text-saffron">Har seth ka smart saathi</p>
          <p className="mt-3 text-4xl leading-tight font-extrabold tracking-tight">{TAGLINE}</p>
          <ul className="mt-8 space-y-4 text-[15px] text-white/90">
            {POINTS.map((point) => (
              <li key={point} className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-mint" aria-hidden /> {point}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-white/60">A Nine Agents product</p>
      </aside>
      <main className="flex flex-col items-center bg-canvas px-4 py-8 sm:justify-center sm:py-12 lg:bg-white">
        <div className="w-full max-w-md">
          <div className="mb-6 flex justify-center lg:hidden">
            <Logo className="h-9" />
          </div>
          <div className="rounded-3xl border bg-white p-6 shadow-sm sm:p-8 lg:border-0 lg:p-0 lg:shadow-none">{children}</div>
          <PoweredBy className="mt-8 text-center" />
        </div>
      </main>
    </div>
  );
}
