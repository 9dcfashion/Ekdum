import Link from "next/link";
import { BellRing, Star } from "lucide-react";
import { RatingSummary } from "@/components/feedback/rating-summary";
import { StarRating } from "@/components/feedback/stars";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterDate, FilterSelect, Pagination } from "@/components/shared/list-controls";
import { MobileList, MobileListItem } from "@/components/shared/mobile-list";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePage, type AppContext } from "@/lib/auth/context";
import { formatDate, formatDateTime, resolveDateRange, type DateRangePreset } from "@/lib/dates";
import { loadFeedbackList, loadFeedbackSummary, type FeedbackFilters } from "@/lib/feedback/queries";
import { calendarDate, isLowRating } from "@/lib/feedback/rules";
import type { FeedbackListRow } from "@/lib/feedback/types";
import { formatMobile } from "@/lib/gst";
import { PAGE_SIZE, pageParam, param, type SearchParams } from "@/lib/list";
import { cn } from "@/lib/utils";

export const metadata = { title: "Feedback" };

const RANGE_OPTIONS = [
  { value: "", label: "Last 30 days" },
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "Last 7 days" },
  { value: "all", label: "All time" },
  { value: "custom", label: "Custom dates" },
];

const RATING_OPTIONS = [
  { value: "", label: "All ratings" },
  { value: "low", label: "Low ratings (1–3)" },
];

function readFilters(sp: SearchParams, ctx: AppContext): FeedbackFilters & { range: string } {
  const range = param(sp, "range");
  let from: string | null = null;
  let to: string | null = null;
  if (range !== "all") {
    const preset: DateRangePreset =
      range === "today" || range === "yesterday" || range === "7d" || range === "custom" ? range : "30d";
    ({ from, to } = resolveDateRange(preset, {
      from: calendarDate(param(sp, "from")),
      to: calendarDate(param(sp, "to")),
    }));
  }
  const outlet = param(sp, "outlet");
  return {
    range,
    outletId: ctx.outlets.some((o) => o.id === outlet) ? outlet : null,
    from,
    to,
    lowOnly: param(sp, "rating") === "low",
    // A typed ?page=99999999999 must not overflow the database offset.
    page: Math.min(pageParam(sp), 10_000),
  };
}

/** "Changed from 2★" when the rating differs from the guest's first answer. */
function changedFrom(r: FeedbackListRow): string | null {
  return r.first_rating && r.first_rating !== r.rating ? `Changed from ${r.first_rating}★` : null;
}

/** The same page with one filter changed (and back to page 1). */
function hrefWith(sp: SearchParams, changes: Record<string, string | null>): string {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    const v = Array.isArray(value) ? value[0] : value;
    if (v && key !== "page") q.set(key, v);
  }
  for (const [key, value] of Object.entries(changes)) {
    if (value) q.set(key, value);
    else q.delete(key);
  }
  const s = q.toString();
  return s ? `/app/feedback?${s}` : "/app/feedback";
}

function guestLine(r: FeedbackListRow): string {
  const phone = r.guest_phone ? (r.guest_phone.startsWith("+") ? formatMobile(r.guest_phone) : r.guest_phone) : null;
  return [r.guest_name, phone].filter(Boolean).join(" · ") || "Walk-in";
}

function BillRef({ r, canOpen }: { r: FeedbackListRow; canOpen: boolean }) {
  const label = (
    <>
      {r.place ? `${r.place} · ` : ""}
      <span className="tabular">{r.invoice_number}</span>
    </>
  );
  return canOpen ? (
    <Link href={`/app/sales/${r.invoice_id}`} className="text-primary underline-offset-4 hover:underline">
      {label}
    </Link>
  ) : (
    <span>{label}</span>
  );
}

function Note({ text, className }: { text: string | null; className?: string }) {
  return text ? (
    <p className={cn("break-words whitespace-pre-line", className)}>“{text}”</p>
  ) : (
    <p className={cn("text-muted-foreground", className)}>No note</p>
  );
}

export default async function FeedbackPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePage("feedback.view");
  const sp = await searchParams;
  const filters = readFilters(sp, ctx);
  const [summary, list] = await Promise.all([loadFeedbackSummary(ctx, filters), loadFeedbackList(ctx, filters)]);

  // "All time" is the widest view, not a narrowing filter.
  const narrowed =
    ["rating", "outlet"].some((key) => param(sp, key) !== "") || (filters.range !== "" && filters.range !== "all");
  const showOutlet = ctx.outlets.length > 1;
  const canOpenBill = ctx.can("sales.view_all");
  const missingReviewLink =
    ctx.outlet?.kind === "restaurant" && !ctx.outlet.google_review_url && ctx.can("settings.manage");

  return (
    <>
      <PageHeader
        title="Feedback"
        description="How guests rated their visit. Every guest who rates is shown your Google review link."
      />

      <div className="mb-4 grid gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <FilterSelect param="range" label="Dates" options={RANGE_OPTIONS} />
          {filters.range === "custom" ? (
            <>
              <FilterDate param="from" label="From date" />
              <FilterDate param="to" label="To date" />
            </>
          ) : null}
          <FilterSelect param="rating" label="Rating" options={RATING_OPTIONS} />
          {showOutlet ? (
            <FilterSelect
              param="outlet"
              label="Outlet"
              options={[{ value: "", label: "All outlets" }, ...ctx.outlets.map((o) => ({ value: o.id, label: o.name }))]}
            />
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">
          {filters.from && filters.to
            ? filters.from === filters.to
              ? `Showing ${formatDate(filters.from)}.`
              : `Showing ${formatDate(filters.from)} to ${formatDate(filters.to)}.`
            : "Showing all dates."}
        </p>
      </div>

      {missingReviewLink ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-saffron/40 bg-saffron/10 px-4 py-3 text-sm">
          <p>Add your Google review link so guests can share their rating on Google.</p>
          <Button asChild size="sm" variant="outline">
            <Link href="/app/settings/restaurant">Add the link</Link>
          </Button>
        </div>
      ) : null}

      {summary.count > 0 ? <RatingSummary summary={summary} lowHref={hrefWith(sp, { rating: "low" })} /> : null}

      {list.rows.length === 0 ? (
        narrowed ? (
          <EmptyState
            icon={Star}
            title="No ratings match these filters"
            description="Try other dates, or show every rating."
            action={
              <Button asChild variant="outline">
                <Link href="/app/feedback?range=all">See all ratings</Link>
              </Button>
            }
          />
        ) : filters.range === "" ? (
          <EmptyState
            icon={Star}
            title="No ratings in the last 30 days"
            description="Guests rate their visit on the bill link they get on WhatsApp or by email."
            action={
              <Button asChild variant="outline">
                <Link href="/app/feedback?range=all">See older ratings</Link>
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={Star}
            title="No ratings yet"
            description="Guests rate their visit on the bill link they get on WhatsApp or by email. Their ratings show up here."
            action={
              ctx.can("settings.manage") ? (
                <Button asChild variant="outline">
                  <Link href="/app/settings/restaurant">Check restaurant settings</Link>
                </Button>
              ) : undefined
            }
          />
        )
      ) : (
        <>
          <h2 className="mb-2 text-sm font-semibold">
            {filters.lowOnly ? "Low ratings" : "All ratings"} <span className="tabular text-muted-foreground">({list.total})</span>
          </h2>
          <MobileList label="Ratings">
            {list.rows.map((r) => (
              <MobileListItem
                key={r.id}
                title={<StarRating rating={r.rating} size="md" />}
                subtitle={[formatDateTime(r.created_at), changedFrom(r)].filter(Boolean).join(" · ")}
                value={<span className={cn(isLowRating(r.rating) && "text-amber-700")}>{r.rating}/5</span>}
                valueHint={isLowRating(r.rating) ? "Low" : undefined}
                badges={
                  <>
                    <Note text={r.comment} className="w-full text-sm" />
                    {r.invoice_status === "cancelled" ? <StatusBadge status="cancelled" label="Bill cancelled" /> : null}
                  </>
                }
                details={[
                  { label: "Guest", value: guestLine(r) },
                  { label: "Bill", value: <BillRef r={r} canOpen={canOpenBill} /> },
                  ...(showOutlet ? [{ label: "Outlet", value: r.outlet_name }] : []),
                ]}
              />
            ))}
          </MobileList>
          <div className="hidden overflow-x-auto rounded-xl border bg-card md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Rating</TableHead>
                  <TableHead>Note</TableHead>
                  <TableHead>Guest</TableHead>
                  <TableHead>Bill</TableHead>
                  {showOutlet ? <TableHead>Outlet</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="tabular align-top whitespace-nowrap">{formatDateTime(r.created_at)}</TableCell>
                    <TableCell className="align-top whitespace-nowrap">
                      <StarRating rating={r.rating} />
                      {isLowRating(r.rating) ? <p className="mt-0.5 text-xs font-medium text-amber-700">Low</p> : null}
                      {changedFrom(r) ? <p className="mt-0.5 text-xs text-muted-foreground">{changedFrom(r)}</p> : null}
                    </TableCell>
                    <TableCell className="max-w-md min-w-56 align-top whitespace-normal">
                      <Note text={r.comment} />
                    </TableCell>
                    <TableCell className="max-w-56 align-top">
                      <p className="truncate">{r.guest_name ?? "Walk-in"}</p>
                      {r.guest_phone ? (
                        <p className="tabular truncate text-xs text-muted-foreground">
                          {r.guest_phone.startsWith("+") ? formatMobile(r.guest_phone) : r.guest_phone}
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell className="align-top whitespace-nowrap">
                      <BillRef r={r} canOpen={canOpenBill} />
                      {r.invoice_status === "cancelled" ? (
                        <StatusBadge status="cancelled" label="Bill cancelled" className="ml-2" />
                      ) : null}
                    </TableCell>
                    {showOutlet ? <TableCell className="align-top whitespace-nowrap">{r.outlet_name}</TableCell> : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pagination page={filters.page} pageSize={PAGE_SIZE} total={list.total} />
        </>
      )}

      {summary.count > 0 ? (
        <p className="mt-6 flex items-start gap-2 text-xs text-muted-foreground">
          <BellRing className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Low ratings (1–3 stars) are sent to the outlet phone on WhatsApp and to the business email, once per bill.
        </p>
      ) : null}
    </>
  );
}
