import { Store } from "lucide-react";
import { CloseDayForm } from "@/components/day-close/close-day-form";
import { CloseHistory } from "@/components/day-close/close-history";
import { ClosedDayCard } from "@/components/day-close/closed-card";
import { DayPicker } from "@/components/day-close/day-picker";
import { CashBreakdown, DayDetails, DayHero, RunningOrdersAlert } from "@/components/day-close/summary-view";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { requirePage } from "@/lib/auth/context";
import { istDateString } from "@/lib/dates";
import { loadDayClose, loadDaySummary, loadRecentCloses } from "@/lib/day-close/queries";
import { changesSinceClose, formatDayLabel, reportRecipients, resolveCloseDate } from "@/lib/day-close/summary";
import { formatMobile } from "@/lib/gst/validators";
import { param, type SearchParams } from "@/lib/list";

export const metadata = { title: "Day close" };

/** "owner@… by email and 98765 43210 on WhatsApp", or null when the report has nowhere to go. */
function recipientsText(r: { email: string | null; whatsapp: string | null }): string | null {
  const parts: string[] = [];
  if (r.email) parts.push(`${r.email} by email`);
  if (r.whatsapp) parts.push(`${formatMobile(r.whatsapp)} on WhatsApp`);
  return parts.length > 0 ? parts.join(" and ") : null;
}

export default async function DayClosePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePage("day.close");
  const sp = await searchParams;
  const today = istDateString();
  const date = resolveCloseDate(param(sp, "date"), today);
  const outlet = ctx.outlet;

  if (!outlet) {
    return (
      <>
        <PageHeader title="Day close" />
        <EmptyState
          icon={Store}
          title="No outlet to close"
          description="You do not have access to any outlet yet. Ask the owner to give you access to the outlet you work at."
        />
      </>
    );
  }

  const ref = { id: outlet.id, name: outlet.name };
  const [close, history, live] = await Promise.all([
    loadDayClose(ctx, ref, date),
    loadRecentCloses(ctx, outlet.id),
    loadDaySummary(ctx, ref, date),
  ]);
  // A closed day shows what was saved when it was closed (plus anything that changed since);
  // an open day shows the numbers right now.
  const summary = close ? close.summary : live;
  const changes = close ? changesSinceClose(close.summary, live) : [];
  const recipients = recipientsText(reportRecipients(ctx.business));
  const isToday = date === today;
  const dateLabel = formatDayLabel(date);
  const breakdown = <CashBreakdown summary={summary} />;

  return (
    <>
      <PageHeader
        title="Day close"
        description={`${outlet.name}: check the day, count the cash and send the night report.`}
        actions={<DayPicker date={date} today={today} />}
      />

      {close ? null : <RunningOrdersAlert summary={summary} canOpenOrders={ctx.can("orders.take")} />}

      <DayHero summary={summary} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(320px,380px)] lg:items-start">
        {/* Phones: the cash count comes right after the headline. Desktop: a column on the right. */}
        <div className="lg:sticky lg:top-20 lg:order-2">
          {close ? (
            <ClosedDayCard close={close} recipients={recipients} changes={changes}>
              {breakdown}
            </ClosedDayCard>
          ) : (
            <CloseDayForm
              outletId={outlet.id}
              outletName={outlet.name}
              date={date}
              dateLabel={dateLabel}
              isToday={isToday}
              expectedPaise={summary.cash.expected_paise}
              runningOrders={summary.orders.running.count}
              recipients={recipients}
            >
              {breakdown}
            </CloseDayForm>
          )}
        </div>
        <div className="min-w-0 lg:order-1">
          <DayDetails summary={summary} />
        </div>
      </div>

      <div className="mt-4">
        <CloseHistory
          closes={history}
          selectedDate={date}
          emptyAction={
            close ? undefined : (
              <Button asChild variant="outline">
                <a href="#cash-counted">Count the cash</a>
              </Button>
            )
          }
        />
      </div>
    </>
  );
}
