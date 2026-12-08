import Link from "next/link";
import { redirect } from "next/navigation";
import { BellRing, ChefHat, ChevronRight, ReceiptText } from "lucide-react";
import { DashCard, MiniStat } from "@/components/dashboard/cards";
import { GettingStarted, type ChecklistItem } from "@/components/dashboard/getting-started";
import { RestaurantDatePicker, RestaurantLiveRefresh } from "@/components/dashboard/restaurant-controls";
import { RestaurantHero, RestaurantQuickActions } from "@/components/dashboard/restaurant-hero";
import { RestaurantHourlyChart } from "@/components/dashboard/restaurant-hourly-chart";
import {
  GuestsSplit,
  KitchenSpeed,
  LossesPanel,
  OrdersMix,
  PaymentMix,
  RunningNow,
  TopDishesList,
} from "@/components/dashboard/restaurant-panels";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import type { AppContext } from "@/lib/auth/context";
import { addDays, formatDate, istDateString } from "@/lib/dates";
import { param, type SearchParams } from "@/lib/list";
import { formatINR } from "@/lib/money";
import {
  chartHours,
  compareWithLastWeek,
  parseDashboardDate,
  plural,
  weekdayName,
  type RestaurantDashboard,
} from "@/lib/reports/restaurant-dashboard";

/** IST hour of day (0–23) and a greeting by the café's clock, not the server's. */
function istHour(): number {
  return Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(new Date()));
}

function greeting(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/**
 * The owner's home screen for a restaurant outlet (cafés and quick-service
 * restaurants): the day's sales against last week, what is running and cooking
 * right now, top dishes, kitchen speed, and what was cancelled or given free.
 * One round trip: `restaurant_dashboard` (migration 20261208001300).
 */
/** Head/count query that never throws: RLS or an error simply counts as zero. */
async function countRows(query: PromiseLike<{ count: number | null; error: unknown }>): Promise<number> {
  try {
    const { count, error } = await query;
    return error ? 0 : (count ?? 0);
  } catch {
    return 0;
  }
}

/** "Set up your café" checklist for a new restaurant outlet. Finished items tick themselves. */
async function loadCafeChecklist(ctx: AppContext, outletId: string, serviceMode: string): Promise<ChecklistItem[]> {
  const head = { count: "exact", head: true } as const;
  const biz = ctx.business.id;
  const [dishes, tables, orders, members, invitations] = await Promise.all([
    countRows(ctx.supabase.from("products").select("id", head).eq("business_id", biz).eq("is_menu_item", true)),
    countRows(ctx.supabase.from("dining_tables").select("id", head).eq("outlet_id", outletId).eq("is_active", true)),
    countRows(ctx.supabase.from("orders").select("id", head).eq("outlet_id", outletId)),
    countRows(ctx.supabase.from("business_members").select("id", head).eq("business_id", biz)),
    countRows(ctx.supabase.from("invitations").select("id", head).eq("business_id", biz)),
  ]);
  const items: ChecklistItem[] = [
    { key: "menu", label: "Add your menu", hint: "Dishes, sizes and add-ons, with veg marks.", href: "/app/menu", done: dishes >= 1 },
  ];
  if (serviceMode !== "counter") {
    items.push({ key: "tables", label: "Add your tables", hint: "Then print a QR code for each table.", href: "/app/tables", done: tables >= 1 });
  }
  items.push(
    { key: "order", label: "Take the first order", hint: "Send it to the kitchen screen and take payment.", href: "/app/orders", done: orders >= 1 },
    { key: "staff", label: "Invite your team", hint: "Captains, cashiers and the kitchen get their own login.", href: "/app/staff", done: members >= 2 || invitations >= 1 },
    { key: "printer", label: "Set up the printer", hint: "Pick thermal or A4 and print a test bill.", href: "/app/settings/invoice", done: false, manual: true },
  );
  return items;
}

export async function RestaurantHome({ ctx, sp }: { ctx: AppContext; sp: SearchParams }) {
  const outlet = ctx.outlet;
  if (!outlet) redirect("/app/no-access");
  const today = istDateString();
  const date = parseDashboardDate(param(sp, "date"), today);

  // Today is sent as null so the database's own clock decides it: just after
  // midnight the app server and the database can disagree on "today" for a
  // moment, and sending the server's date would be refused as a future day.
  const { data, error } = await ctx.supabase.rpc("restaurant_dashboard", {
    p_outlet_id: outlet.id,
    p_date: date === today ? null : date,
  });
  if (error) {
    if (error.code === "42501") redirect("/app/no-access");
    // A picked day the database sees as still to come: show today instead.
    if (error.hint === "invalid_date") redirect("/app/dashboard");
    throw new Error(`Could not load the home screen: ${error.message}`);
  }
  const d = data as RestaurantDashboard;
  const checklist = ctx.can("settings.manage") ? await loadCafeChecklist(ctx, outlet.id, outlet.service_mode) : [];

  const hour = istHour();
  const firstName = (ctx.profile.full_name ?? "").trim().split(/\s+/)[0] ?? "";
  const isToday = d.is_today;
  const dayLabel = isToday ? "Today" : `${weekdayName(d.date)} ${formatDate(d.date)}`;
  const lastWeekLabel = `Last ${weekdayName(d.last_week.date)}`;
  const comparison = compareWithLastWeek(d);
  const hours = chartHours(d.by_hour, { nowHour: isToday ? hour : null });
  const tablesTotal = Number(d.running.tables_total);
  const pending = Number(d.running.pending);
  const lateNow = Number(d.kitchen.late_now);
  const lastWeekBills = isToday && d.last_week.same_time_bill_count !== null ? d.last_week.same_time_bill_count : d.last_week.bill_count;
  const canOrders = ctx.can("orders.take");

  const newOrder = canOrders ? (
    <Button asChild variant="brand">
      <Link href="/app/orders/new">New order</Link>
    </Button>
  ) : undefined;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <h1 className="text-[22px] leading-tight font-bold tracking-tight sm:text-2xl">
            {greeting(hour)}
            {firstName ? `, ${firstName}` : ""}
          </h1>
          <p className="mt-1 truncate text-sm text-muted-foreground">
            {outlet.name} · {isToday ? `Today, ${formatDate(d.date)}` : dayLabel}
          </p>
        </div>
        {isToday ? <RestaurantLiveRefresh outletId={outlet.id} /> : null}
      </div>

      {checklist.length > 0 ? <GettingStarted businessId={ctx.business.id} items={checklist} title="Set up your café" /> : null}

      <div className="mb-4">
        <RestaurantDatePicker date={d.date} today={today} yesterday={addDays(today, -1)} />
      </div>

      <RestaurantHero
        label={isToday ? "Today's sales" : `Sales · ${dayLabel}`}
        total={formatINR(d.sales.total_paise)}
        comparison={comparison}
        stats={[
          {
            label: Number(d.sales.bill_count) === 1 ? "Bill" : "Bills",
            value: String(d.sales.bill_count),
            hint: `${lastWeekBills ?? 0} last week`,
          },
          { label: "Avg. bill", value: formatINR(d.sales.average_paise) },
          tablesTotal > 0
            ? { label: "Tables busy", value: `${d.running.tables_busy}/${tablesTotal}`, hint: "right now" }
            : { label: "Running orders", value: String(d.running.orders), hint: "right now" },
        ]}
      />

      <RestaurantQuickActions permissions={[...ctx.permissions]} />

      {(pending > 0 && canOrders) || (lateNow > 0 && ctx.can("kitchen.use")) ? (
        <div className="mb-4 grid gap-2 sm:grid-cols-2">
          {pending > 0 && canOrders ? (
            <Link
              href="/app/orders"
              className="flex min-h-12 items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm font-medium text-amber-900 hover:bg-amber-100"
            >
              <BellRing className="size-4 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1">
                {pending === 1 ? "1 QR order is" : `${pending} QR orders are`} waiting to be accepted
              </span>
              <ChevronRight className="size-4 shrink-0" aria-hidden />
            </Link>
          ) : null}
          {lateNow > 0 && ctx.can("kitchen.use") ? (
            <Link
              href="/app/kitchen"
              className="flex min-h-12 items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm font-medium text-amber-900 hover:bg-amber-100"
            >
              <ChefHat className="size-4 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1">
                {lateNow === 1 ? "1 ticket is" : `${lateNow} tickets are`} late in the kitchen (over {d.kitchen.alert_minutes} min)
              </span>
              <ChevronRight className="size-4 shrink-0" aria-hidden />
            </Link>
          ) : null}
        </div>
      ) : null}

      <dl className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        <MiniStat label="Orders" value={String(d.orders.count)} />
        <MiniStat label="Guests dined in" value={String(d.orders.covers)} />
        <MiniStat label="Discount given" value={formatINR(d.sales.discount_paise)} />
        <MiniStat label="Cancelled bills" value={String(d.sales.cancelled_count)} />
      </dl>

      <div className="mt-4 grid gap-3 sm:gap-4 md:grid-cols-2 xl:grid-cols-3">
        <DashCard title="Sales by hour" description={`${dayLabel} against last ${weekdayName(d.last_week.date)}`} className="md:col-span-2">
          {hours.length === 0 ? (
            <EmptyState
              icon={ReceiptText}
              title={isToday ? "No sales yet today" : "No sales on this day"}
              description="Bills you settle show up here, hour by hour, next to the same day last week."
              action={isToday ? newOrder : undefined}
              className="h-64 border-0 py-6"
            />
          ) : (
            <RestaurantHourlyChart data={hours} dayLabel={isToday ? "Today" : formatDate(d.date)} lastWeekLabel={lastWeekLabel} />
          )}
        </DashCard>

        <DashCard title="Payment mix" description="Payments on this day, by mode">
          <PaymentMix modes={d.payment_modes} />
        </DashCard>

        <DashCard
          title="Top dishes"
          description="By quantity ordered"
          href={ctx.can(["menu.manage", "products.view"]) ? "/app/menu" : undefined}
          linkLabel="Menu"
        >
          <TopDishesList dishes={d.top_dishes} />
        </DashCard>

        <DashCard title="Kitchen speed" description="Sent to ready" href={ctx.can("kitchen.use") ? "/app/kitchen" : undefined} linkLabel="Kitchen">
          <KitchenSpeed kitchen={d.kitchen} isToday={isToday} />
        </DashCard>

        <DashCard title="Running now" description="Open tables and orders" href={canOrders ? "/app/orders" : undefined} linkLabel="Orders">
          <RunningNow running={d.running} />
        </DashCard>

        <DashCard
          title="Cancelled and free"
          description="After the KOT, with reasons"
          href={ctx.can("day.close") ? `/app/day-close${isToday ? "" : `?date=${d.date}`}` : undefined}
          linkLabel="Day close"
        >
          <LossesPanel cancellations={d.cancellations} freeDishes={d.free_dishes} />
        </DashCard>

        <DashCard title="Orders" description={plural(Number(d.orders.count), "order") + " on this day"}>
          <OrdersMix orders={d.orders} />
        </DashCard>

        <DashCard title="Guests" description="From bills with a guest" href={ctx.can("customers.view") ? "/app/guests" : undefined} linkLabel="Guests">
          <GuestsSplit guests={d.guests} />
        </DashCard>
      </div>
    </>
  );
}
