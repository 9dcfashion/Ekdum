import { Boxes, Home, LayoutGrid, PackagePlus, ReceiptText, ScanBarcode, ShoppingBag, Truck, UserPlus, BarChart3 } from "lucide-react";
import { Logo } from "@/components/brand";
import { cn } from "@/lib/utils";

/*
 * The Sethly Home screen inside a phone frame, built with HTML so it stays
 * sharp and matches the real app. Everything in it is sample data.
 */

const TILES = [
  { label: "New bill", icon: ScanBarcode, primary: true },
  { label: "Add purchase", icon: ShoppingBag, tint: "bg-saffron/15 text-[#b85f00]" },
  { label: "Add product", icon: PackagePlus, tint: "bg-mint/15 text-[#0b7f76]" },
  { label: "Add customer", icon: UserPlus, tint: "bg-sky-100 text-sky-700" },
  { label: "Shipment", icon: Truck, tint: "bg-violet-100 text-violet-700" },
  { label: "Reports", icon: BarChart3, tint: "bg-navy/10 text-navy" },
];

/**
 * A phone, drawn in HTML: navy bezel, notch and status bar. The whole phone is
 * one labelled image for assistive tech, so describe what is on the screen.
 */
export function PhoneFrame({
  label,
  time = "9:41",
  className,
  children,
}: {
  label: string;
  time?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      role="img"
      aria-label={label}
      className={cn("relative w-[272px] rounded-[2.6rem] bg-navy p-2.5 shadow-2xl shadow-navy/30 select-none sm:w-[300px]", className)}
    >
      <div className="relative overflow-hidden rounded-[2.1rem] bg-canvas text-navy">
        {/* status bar */}
        <div className="flex items-center justify-between bg-white px-6 pt-3 pb-1 text-[10px] font-semibold">
          <span>{time}</span>
          <span aria-hidden className="absolute top-2 left-1/2 h-5 w-20 -translate-x-1/2 rounded-full bg-navy" />
          <span className="flex items-center gap-1">
            <span className="h-2 w-3 rounded-sm bg-navy/80" />
            <span className="h-2 w-4 rounded-sm border border-navy/80" />
          </span>
        </div>
        {children}
      </div>
    </div>
  );
}

export function PhoneMock({ className }: { className?: string }) {
  return (
    <PhoneFrame
      className={className}
      label="The Sethly app on a phone, with sample data: today's sales of 18,450 rupees from 42 bills, shortcut buttons for New bill, Add purchase and Add product, and a low-stock alert."
    >
      {/* app bar */}
      <div className="flex items-center justify-between border-b bg-white px-4 py-2.5">
        <Logo href={null} className="h-[18px]" />
        <span className="flex size-7 items-center justify-center rounded-full bg-saffron/20 text-[10px] font-bold">RS</span>
      </div>

      <div className="space-y-3 px-3.5 pt-3 pb-3">
        <div>
          <p className="text-[15px] leading-tight font-bold">Good morning, Ramesh</p>
          <p className="text-[10px] text-muted-foreground">Sharma General Store</p>
        </div>

        <div className="relative overflow-hidden rounded-2xl bg-navy p-3.5 text-white">
          <div aria-hidden className="absolute -top-3 -right-3 grid grid-cols-3 gap-1">
            {["bg-saffron", "bg-saffron", "bg-saffron", "bg-saffron", "bg-white/10", "bg-mint", "bg-white/10", "bg-white/10", "bg-white/10"].map((c, i) => (
              <span key={i} className={cn("size-4 rounded-[5px]", c)} />
            ))}
          </div>
          <p className="text-[10px] text-white/70">Today&apos;s sales</p>
          <p className="tabular text-2xl font-extrabold tracking-tight">₹18,450</p>
          <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-white/15 pt-2 text-[9px]">
            <div>
              <p className="text-white/60">Bills</p>
              <p className="tabular text-[11px] font-bold">42</p>
            </div>
            <div>
              <p className="text-white/60">Avg. bill</p>
              <p className="tabular text-[11px] font-bold">₹439</p>
            </div>
            <div>
              <p className="text-white/60">Tax</p>
              <p className="tabular text-[11px] font-bold">₹1,210</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {TILES.map((t) => (
            <div
              key={t.label}
              className={cn(
                "flex flex-col items-center gap-1 rounded-xl border p-2 text-center text-[9px] leading-tight font-semibold",
                t.primary ? "border-saffron bg-saffron" : "bg-white",
              )}
            >
              <span className={cn("flex size-6 items-center justify-center rounded-lg", t.primary ? "bg-white/30" : t.tint)}>
                <t.icon className="size-3.5" aria-hidden />
              </span>
              {t.label}
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2 rounded-xl border bg-white p-2.5">
          <span className="flex size-7 items-center justify-center rounded-lg bg-saffron/15 text-[#b85f00]">
            <Boxes className="size-3.5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[10px] font-semibold">Tea 500g is running low</p>
            <p className="text-[9px] text-muted-foreground">3 left · reorder level 10</p>
          </div>
        </div>
      </div>

      {/* bottom bar */}
      <div className="grid grid-cols-5 items-end border-t bg-white px-1 pt-1.5 pb-3 text-[8px] font-semibold text-muted-foreground">
        {[
          { label: "Home", icon: Home, active: true },
          { label: "Sales", icon: ReceiptText },
        ].map((t) => (
          <span key={t.label} className={cn("flex flex-col items-center gap-0.5", t.active && "text-navy")}>
            <span className={cn("flex h-4 w-7 items-center justify-center rounded-full", t.active && "bg-navy text-white")}>
              <t.icon className="size-3" aria-hidden />
            </span>
            {t.label}
          </span>
        ))}
        <span className="-mt-4 flex flex-col items-center gap-0.5 text-navy">
          <span className="flex size-8 items-center justify-center rounded-xl bg-saffron ring-2 ring-white">
            <ScanBarcode className="size-4" aria-hidden />
          </span>
          New bill
        </span>
        {[
          { label: "Stock", icon: Boxes },
          { label: "More", icon: LayoutGrid },
        ].map((t) => (
          <span key={t.label} className="flex flex-col items-center gap-0.5">
            <span className="flex h-4 w-7 items-center justify-center">
              <t.icon className="size-3" aria-hidden />
            </span>
            {t.label}
          </span>
        ))}
      </div>
    </PhoneFrame>
  );
}
