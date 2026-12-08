import { Check, CircleX } from "lucide-react";
import { VegMark } from "@/components/restaurant/veg-mark";
import { StatusBadge } from "@/components/shared/status-badge";
import { IST_TIMEZONE } from "@/lib/dates";
import { menuPrice, tableLabel } from "@/lib/public-menu/format";
import type { GuestBill } from "@/lib/public-order/bill";
import { GUEST_ITEM_STATUS, type GuestStatus } from "@/lib/public-order/status";
import type { PublicOrderView } from "@/lib/public-order/types";
import { itemDisplayName } from "@/lib/restaurant/labels";
import { cn } from "@/lib/utils";

/** Server-rendered parts of the guest's order page (`/o/{token}`). */

const timeFormat = new Intl.DateTimeFormat("en-IN", { timeZone: IST_TIMEZONE, hour: "numeric", minute: "2-digit", hour12: true });

/** "7:42 pm" in IST. */
function orderTime(at: string): string {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? "" : timeFormat.format(d).toLowerCase();
}

function quantityText(q: number): string {
  return Number.isInteger(q) ? String(q) : String(Number(q.toFixed(3)));
}

export function StatusCard({ order, status }: { order: PublicOrderView; status: GuestStatus }) {
  const cancelled = status.stage === "cancelled";
  const pickup = order.order_type !== "dine_in";
  return (
    <section
      aria-labelledby="order-status-title"
      className={cn("rounded-2xl border bg-card p-4 sm:p-5", cancelled && "border-red-200 bg-red-50")}
    >
      <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
        <span className={cn("rounded-full px-3 py-1 font-bold", pickup ? "bg-saffron text-navy" : "bg-navy text-white")}>
          {pickup ? `Token ${order.order_no}` : order.table_name ? tableLabel(order.table_name) : `Order #${order.order_no}`}
        </span>
        <span>
          {pickup ? "Takeaway" : `Order #${order.order_no}`} · {orderTime(order.created_at)}
        </span>
      </div>

      <h1 id="order-status-title" className={cn("mt-4 text-2xl leading-tight font-bold text-balance", cancelled && "text-red-800")}>
        {status.title}
      </h1>
      <p className={cn("mt-1 text-pretty text-muted-foreground", cancelled && "text-red-700")}>{status.detail}</p>

      {cancelled ? null : (
        <ol className="mt-5 grid grid-cols-5 gap-1" aria-label="Order progress">
          {status.steps.map((step, i) => (
            <li key={step.key} className="relative flex flex-col items-center text-center" aria-current={step.state === "current" ? "step" : undefined}>
              {i > 0 ? (
                <span
                  aria-hidden
                  className={cn("absolute top-3.5 right-1/2 h-0.5 w-full -translate-y-1/2", step.state === "todo" ? "bg-border" : "bg-emerald-500")}
                />
              ) : null}
              <span
                className={cn(
                  "relative z-10 flex size-7 items-center justify-center rounded-full border-2 text-xs font-bold",
                  step.state === "done" && "border-emerald-500 bg-emerald-500 text-white",
                  step.state === "current" && "border-navy bg-background text-navy ring-4 ring-navy/10",
                  step.state === "todo" && "border-border bg-background text-muted-foreground",
                )}
              >
                {step.state === "done" ? <Check className="size-4" strokeWidth={3} aria-hidden /> : i + 1}
              </span>
              <span className={cn("mt-1.5 text-[11px] leading-tight sm:text-xs", step.state === "current" ? "font-semibold text-foreground" : "text-muted-foreground")}>
                {step.label}
                <span className="sr-only">{step.state === "done" ? " (done)" : step.state === "current" ? " (now)" : ""}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function OrderItems({ order }: { order: PublicOrderView }) {
  const showStatus = order.status === "open" || order.status === "billed";
  return (
    <section aria-labelledby="order-items-title" className="rounded-2xl border bg-card">
      <h2 id="order-items-title" className="px-4 pt-4 font-semibold">
        Your order
      </h2>
      {order.items.length === 0 ? (
        <p className="px-4 pt-1 pb-4 text-sm text-muted-foreground">No dishes on this order yet.</p>
      ) : (
        <ul className="divide-y px-4">
          {order.items.map((item) => {
            const tone = GUEST_ITEM_STATUS[item.status];
            const voided = item.status === "void";
            const addOns = item.modifiers.map((m) => m.name).join(", ");
            const unit = item.unit_price_paise + item.modifiers.reduce((s, m) => s + m.price_paise, 0);
            return (
              <li key={item.id} className="flex gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className={cn("flex items-start gap-2 font-medium", voided && "text-muted-foreground line-through")}>
                    {item.food_type ? <VegMark type={item.food_type} className="mt-1" /> : null}
                    <span className="min-w-0">
                      <span className="tabular">{quantityText(item.quantity)} ×</span> {itemDisplayName(item)}
                    </span>
                  </p>
                  {addOns ? <p className="mt-0.5 text-sm text-muted-foreground">{addOns}</p> : null}
                  {showStatus || voided ? <StatusBadge label={tone.label} tone={tone.tone} className="mt-1.5" /> : null}
                </div>
                <p className={cn("tabular shrink-0 text-sm font-semibold", voided && "text-muted-foreground line-through")}>
                  {item.is_comp ? "Free" : menuPrice(unit * item.quantity)}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3", strong ? "text-base font-bold" : "text-sm")}>
      <dt className={strong ? undefined : "text-muted-foreground"}>{label}</dt>
      <dd className="tabular">{value}</dd>
    </div>
  );
}

export function OrderBill({ bill, settled }: { bill: GuestBill; settled: boolean }) {
  const partlyPaid = !settled && bill.duePaise > 0 && bill.duePaise < bill.totalPaise;
  return (
    <section aria-labelledby="order-bill-title" className="rounded-2xl border bg-card p-4">
      <h2 id="order-bill-title" className="font-semibold">
        Bill
      </h2>
      <dl className="mt-2 space-y-1.5">
        <Row label="Items" value={menuPrice(bill.itemsPaise)} />
        {bill.discountPaise > 0 ? <Row label="Discount" value={`− ${menuPrice(bill.discountPaise)}`} /> : null}
        {bill.serviceChargePaise > 0 ? (
          <Row label={`Service charge (${Number(bill.serviceChargePercent.toFixed(2))}%)`} value={menuPrice(bill.serviceChargePaise)} />
        ) : null}
        {bill.taxAddedPaise > 0 ? <Row label="GST" value={menuPrice(bill.taxAddedPaise)} /> : null}
        {bill.roundOffPaise !== 0 ? (
          <Row label="Round off" value={`${bill.roundOffPaise < 0 ? "− " : ""}${menuPrice(Math.abs(bill.roundOffPaise))}`} />
        ) : null}
        <div className="border-t pt-2">
          <Row label={settled ? "Paid" : "Total"} value={menuPrice(bill.totalPaise)} strong />
        </div>
        {partlyPaid ? <Row label="Still to pay" value={menuPrice(bill.duePaise)} strong /> : null}
      </dl>
      <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
        {bill.taxIncluded ? <li>Prices include GST where shown on the menu.</li> : null}
        {bill.compCount > 0 ? <li>{bill.compCount === 1 ? "1 dish is on the house." : `${bill.compCount} dishes are on the house.`}</li> : null}
        {bill.serviceChargePaise > 0 && !settled ? <li>The service charge is optional. Ask the staff to remove it.</li> : null}
      </ul>
    </section>
  );
}

export function CancelledNote() {
  return (
    <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
      <CircleX className="size-4" aria-hidden />
      Nothing to pay for a cancelled order.
    </p>
  );
}
