import { Ban, Clock, Gift, TriangleAlert } from "lucide-react";
import { BarRow, Muted } from "@/components/dashboard/cards";
import { VegMark } from "@/components/restaurant/veg-mark";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatINR, formatQty } from "@/lib/money";
import { PAYMENT_MODE_LABELS } from "@/lib/reports/definitions";
import {
  istTime,
  minutesLabel,
  plural,
  shareOf,
  type LossEntry,
  type RestaurantDashboard,
  type TopDish,
} from "@/lib/reports/restaurant-dashboard";
import { CHANNEL, ORDER_TYPE, itemDisplayName } from "@/lib/restaurant/labels";
import { cn } from "@/lib/utils";

/** A big figure with a small label, for the inside of a dashboard card. */
function Figure({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "warning" }) {
  return (
    <div className="min-w-0">
      <dt className="truncate text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("tabular mt-0.5 truncate text-2xl font-semibold tracking-tight", tone === "warning" && "text-amber-700")}>{value}</dd>
      {hint ? <dd className="tabular truncate text-xs text-muted-foreground">{hint}</dd> : null}
    </div>
  );
}

const RESTAURANT_MODE_LABELS: Readonly<Record<string, string>> = { ...PAYMENT_MODE_LABELS, credit: "Tab (to collect)" };

export function PaymentMix({ modes }: { modes: RestaurantDashboard["payment_modes"] }) {
  if (modes.length === 0) return <Muted>No payments on this day.</Muted>;
  const total = modes.reduce((sum, m) => sum + Number(m.amount_paise), 0);
  const hasTab = modes.some((m) => m.mode === "credit" && Number(m.amount_paise) > 0);
  return (
    <>
      <ul className="grid gap-2.5">
        {modes.map((m) => (
          <BarRow
            key={m.mode}
            label={RESTAURANT_MODE_LABELS[m.mode] ?? m.mode}
            value={formatINR(m.amount_paise)}
            sub={`${plural(Number(m.payment_count), "payment")} · ${Math.round(shareOf(Number(m.amount_paise), total) * 100)}%`}
            share={shareOf(Number(m.amount_paise), total)}
          />
        ))}
      </ul>
      {hasTab ? (
        <p className="mt-3 text-xs text-muted-foreground">A tab is a bill the guest will pay later. It is not money in the drawer yet.</p>
      ) : null}
    </>
  );
}

export function TopDishesList({ dishes }: { dishes: TopDish[] }) {
  if (dishes.length === 0) return <Muted>No dishes ordered on this day yet.</Muted>;
  const max = Math.max(...dishes.map((d) => Number(d.quantity)), 0);
  return (
    <ol className="grid gap-2.5">
      {dishes.map((d, i) => (
        <li key={d.product_id}>
          <div className="flex items-center gap-2 text-sm">
            <span className="tabular w-4 shrink-0 text-xs text-muted-foreground">{i + 1}</span>
            <VegMark type={d.food_type} />
            <span className="min-w-0 flex-1 truncate font-medium">{itemDisplayName(d)}</span>
            <span className="tabular shrink-0 font-semibold">× {formatQty(d.quantity)}</span>
          </div>
          <div className="mt-1 ml-6 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div
              className="h-full rounded-full bg-[var(--chart-1)]"
              style={{ width: `${Math.max(shareOf(Number(d.quantity), max) * 100, 2)}%` }}
            />
          </div>
          <p className="tabular mt-0.5 ml-6 text-xs text-muted-foreground">{formatINR(d.value_paise)} at menu price</p>
        </li>
      ))}
    </ol>
  );
}

export function KitchenSpeed({ kitchen, isToday }: { kitchen: RestaurantDashboard["kitchen"]; isToday: boolean }) {
  const alert = Number(kitchen.alert_minutes);
  const slow = kitchen.avg_minutes !== null && Number(kitchen.avg_minutes) > alert;
  const late = Number(kitchen.late_tickets);
  return (
    <>
      <dl className="grid grid-cols-2 gap-3">
        <Figure
          label="Average time to ready"
          value={minutesLabel(kitchen.avg_minutes)}
          hint={kitchen.avg_minutes === null ? "No dish marked ready yet" : `Target: under ${alert} min`}
          tone={slow ? "warning" : undefined}
        />
        <Figure
          label="Late tickets"
          value={String(late)}
          hint={`of ${plural(Number(kitchen.tickets), "ticket")}`}
          tone={late > 0 ? "warning" : undefined}
        />
      </dl>
      {kitchen.slowest_ticket_minutes !== null ? (
        <p className="mt-3 text-xs text-muted-foreground">Slowest ticket: {minutesLabel(kitchen.slowest_ticket_minutes)}.</p>
      ) : null}
      <div className="mt-3 flex items-start gap-2 rounded-xl bg-muted/60 px-3 py-2.5 text-sm">
        <Clock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <p>
          {isToday ? "Right now: " : "Now: "}
          {Number(kitchen.cooking_now) === 0 ? (
            "nothing is waiting in the kitchen."
          ) : (
            <>
              {plural(Number(kitchen.cooking_now), "ticket")} in the kitchen
              {Number(kitchen.late_now) > 0 ? (
                <span className="font-semibold text-amber-700">, {Number(kitchen.late_now)} late</span>
              ) : null}
              .
            </>
          )}
        </p>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        A ticket is late when it takes more than {alert} minutes. Change this in restaurant settings.
      </p>
    </>
  );
}

export function RunningNow({ running }: { running: RestaurantDashboard["running"] }) {
  const total = Number(running.tables_total);
  const busy = Number(running.tables_busy);
  const orders = Number(running.orders);
  return (
    <>
      <dl className="grid grid-cols-2 gap-3">
        <Figure label="Tables busy" value={total > 0 ? `${busy} / ${total}` : "–"} hint={total > 0 ? `${total - busy} free` : "No tables set up"} />
        <Figure label="Running orders" value={String(orders)} hint={orders > 0 ? `${formatINR(running.value_paise)} on them` : "All settled"} />
      </dl>
      {total > 0 ? (
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className="h-full rounded-full bg-[var(--chart-1)]" style={{ width: `${shareOf(busy, total) * 100}%` }} />
        </div>
      ) : null}
      {orders > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {Number(running.open) > 0 ? <li><StatusBadge label={`${running.open} open`} tone="blue" /></li> : null}
          {Number(running.billed) > 0 ? <li><StatusBadge label={`${running.billed} check printed`} tone="indigo" /></li> : null}
          {Number(running.pending) > 0 ? <li><StatusBadge label={`${running.pending} waiting to accept`} tone="amber" /></li> : null}
        </ul>
      ) : null}
      {running.oldest_minutes !== null && orders > 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">Oldest running order: open for {minutesLabel(running.oldest_minutes)}.</p>
      ) : null}
    </>
  );
}

export function OrdersMix({ orders }: { orders: RestaurantDashboard["orders"] }) {
  const count = Number(orders.count);
  if (count === 0) return <Muted>No orders on this day.</Muted>;
  const channels = orders.by_channel.filter((c) => Number(c.count) > 0);
  return (
    <>
      <ul className="grid gap-2.5">
        {orders.by_type.map((t) => (
          <BarRow
            key={t.key}
            label={ORDER_TYPE[t.key]?.label ?? t.key}
            value={plural(Number(t.count), "order")}
            sub={Number(t.sales_paise) > 0 ? `${formatINR(t.sales_paise)} paid` : undefined}
            share={shareOf(Number(t.count), count)}
          />
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted-foreground">Taken at</p>
      <ul className="mt-1 flex flex-wrap gap-1.5">
        {channels.map((c) => (
          <li key={c.key}>
            <StatusBadge label={`${CHANNEL[c.key]?.label ?? c.key} · ${c.count}`} tone={CHANNEL[c.key]?.tone ?? "gray"} />
          </li>
        ))}
      </ul>
      {Number(orders.covers) > 0 ? (
        <p className="mt-3 text-xs text-muted-foreground">{plural(Number(orders.covers), "guest")} dined in.</p>
      ) : null}
    </>
  );
}

export function GuestsSplit({ guests }: { guests: RestaurantDashboard["guests"] }) {
  const known = Number(guests.new) + Number(guests.returning);
  return (
    <>
      <dl className="grid grid-cols-2 gap-3">
        <Figure label="New guests" value={String(guests.new)} hint="First bill with you" />
        <Figure label="Came back" value={String(guests.returning)} hint="Had been before" />
      </dl>
      {known > 0 ? (
        <div className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className="h-full bg-[var(--chart-3)]" style={{ width: `${shareOf(Number(guests.new), known) * 100}%` }} />
          <div className="h-full bg-[var(--chart-1)]" style={{ width: `${shareOf(Number(guests.returning), known) * 100}%` }} />
        </div>
      ) : null}
      <p className="mt-2 text-xs text-muted-foreground">
        {Number(guests.walk_in_bills) > 0
          ? `${plural(Number(guests.walk_in_bills), "bill")} without a guest's name or number. Add the phone number on the bill to know who comes back.`
          : known > 0
            ? "Every bill had a guest on it."
            : "Add the guest's phone number on the bill to see who comes back."}
      </p>
    </>
  );
}

type Loss = LossEntry & { kind: "void" | "free" };

export function LossesPanel({
  cancellations,
  freeDishes,
}: {
  cancellations: RestaurantDashboard["cancellations"];
  freeDishes: RestaurantDashboard["free_dishes"];
}) {
  const entries: Loss[] = [
    ...cancellations.recent.map((e) => ({ ...e, kind: "void" as const })),
    ...freeDishes.recent.map((e) => ({ ...e, kind: "free" as const })),
  ]
    .sort((a, b) => String(b.at ?? "").localeCompare(String(a.at ?? "")))
    .slice(0, 5);
  const ordersCancelled = Number(cancellations.orders_count);

  return (
    <>
      <dl className="grid grid-cols-2 gap-3">
        <Figure
          label="Cancelled after KOT"
          value={formatINR(cancellations.value_paise)}
          hint={plural(Number(cancellations.count), "item")}
          tone={Number(cancellations.count) > 0 ? "warning" : undefined}
        />
        <Figure label="Free dishes" value={formatINR(freeDishes.value_paise)} hint={plural(Number(freeDishes.count), "dish", "dishes")} />
      </dl>
      {ordersCancelled > 0 ? (
        <p className="mt-3 flex items-start gap-1.5 text-xs text-amber-800">
          <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
          {plural(ordersCancelled, "whole order")} cancelled after the kitchen got {ordersCancelled === 1 ? "it" : "them"} (
          {formatINR(cancellations.orders_value_paise)}).
        </p>
      ) : null}
      {entries.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">Nothing cancelled after the KOT and nothing given free.</p>
      ) : (
        <ul className="mt-3 divide-y text-sm">
          {entries.map((e) => (
            <li key={`${e.kind}-${e.id}`} className="flex items-start gap-2.5 py-2">
              <span
                className={cn(
                  "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg",
                  e.kind === "void" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800",
                )}
              >
                {e.kind === "void" ? <Ban className="size-3.5" aria-label="Cancelled" /> : <Gift className="size-3.5" aria-label="Free" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-medium">
                    {itemDisplayName(e)} × {formatQty(e.quantity)}
                  </span>
                  <span className="tabular shrink-0">{formatINR(e.value_paise)}</span>
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {[e.reason ? `“${e.reason}”` : null, e.by_name, `#${e.order_no}`, istTime(e.at)].filter(Boolean).join(" · ")}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
