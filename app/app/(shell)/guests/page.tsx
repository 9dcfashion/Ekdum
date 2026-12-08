import Link from "next/link";
import { Contact, MessageCircle, Plus, SearchX } from "lucide-react";
import { GuestList } from "@/components/guests/guest-list";
import { SegmentChips } from "@/components/guests/segment-chips";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterSelect, Pagination, SearchInput } from "@/components/shared/list-controls";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { requirePage } from "@/lib/auth/context";
import { istDateString } from "@/lib/dates";
import { loadGuestList, loadSegmentCounts } from "@/lib/guests/queries";
import { GUEST_SEGMENTS, SEGMENT_INFO, offerHref, parseSegment, type GuestSegment } from "@/lib/guests/segments";
import { PAGE_SIZE, pageParam, param, type SearchParams } from "@/lib/list";

export const metadata = { title: "Guests" };

export default async function GuestsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePage("customers.view");
  const sp = await searchParams;
  const segment = parseSegment(param(sp, "segment"));
  const q = param(sp, "q").slice(0, 100);
  const outletParam = param(sp, "outlet");
  // Only an outlet this user can open; anything else means "all my outlets".
  const outletId = ctx.outlets.some((o) => o.id === outletParam) ? outletParam : null;
  const page = pageParam(sp);
  const today = istDateString();

  const [counts, list] = await Promise.all([
    loadSegmentCounts(ctx, outletId),
    loadGuestList(ctx, { segment, outletId, search: q, page, pageSize: PAGE_SIZE }),
  ]);

  // Links keep the search: the search box keeps its text across these links
  // (it only follows the URL as you type), so dropping `q` would leave the box
  // saying one thing and the list showing another.
  const hrefFor = (target: GuestSegment) => {
    const params = new URLSearchParams();
    if (target !== "all") params.set("segment", target);
    if (outletId) params.set("outlet", outletId);
    if (q) params.set("q", q);
    const query = params.toString();
    return query ? `/app/guests?${query}` : "/app/guests";
  };
  const hrefs = Object.fromEntries(GUEST_SEGMENTS.map((s) => [s, hrefFor(s)])) as Record<GuestSegment, string>;

  const info = SEGMENT_INFO[segment];
  const groupSize = counts[segment];
  const offerButton =
    ctx.can("guests.message") && groupSize > 0 ? (
      <Button variant="brand" asChild className="h-11 w-full sm:w-auto">
        <Link href={offerHref(segment, outletId)}>
          <MessageCircle aria-hidden /> Send a WhatsApp offer to this group
        </Link>
      </Button>
    ) : null;
  const addGuest = ctx.can("customers.manage") ? (
    <Button variant="outline" asChild>
      <Link href="/app/customers/new">
        <Plus aria-hidden /> Add a guest
      </Link>
    </Button>
  ) : null;

  return (
    <>
      <PageHeader
        title="Guests"
        description="Built from your bills: who comes, how often, what they spend and when they stopped coming."
        actions={addGuest}
      />

      <SegmentChips active={segment} counts={counts} hrefs={hrefs} />

      <section
        aria-live="polite"
        className="mb-4 flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
      >
        <div className="min-w-0">
          <h2 className="font-semibold">
            {info.label}
            <span className="tabular ml-1.5 font-normal text-muted-foreground">
              · {groupSize.toLocaleString("en-IN")} {groupSize === 1 ? "guest" : "guests"}
            </span>
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{info.description}</p>
          {offerButton ? (
            <p className="mt-1 text-xs text-muted-foreground">Offers reach only the guests who said yes to offers.</p>
          ) : null}
        </div>
        {offerButton}
      </section>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput placeholder="Search name or phone" />
        {ctx.outlets.length > 1 ? (
          <FilterSelect
            param="outlet"
            label="Outlet"
            options={[{ value: "", label: "All outlets" }, ...ctx.outlets.map((o) => ({ value: o.id, label: o.name }))]}
          />
        ) : null}
      </div>

      {list.rows.length === 0 ? (
        q ? (
          <EmptyState
            icon={SearchX}
            title="No guests match"
            description={
              segment === "all"
                ? "Try another name or phone number, or clear the search box."
                : `Nobody in "${info.label}" matches. Try all guests, or clear the search box.`
            }
            action={
              segment !== "all" ? (
                <Button variant="outline" asChild>
                  <Link href={hrefFor("all")}>Search all guests</Link>
                </Button>
              ) : (
                addGuest
              )
            }
          />
        ) : page > 1 && list.total > 0 ? (
          <EmptyState
            icon={Contact}
            title="No more guests"
            description="There are no guests on this page."
            action={
              <Button variant="outline" asChild>
                <Link href={hrefFor(segment)}>Back to the first page</Link>
              </Button>
            }
          />
        ) : segment === "all" ? (
          <EmptyState icon={Contact} title={info.emptyTitle} description={info.emptyDescription} action={addGuest} />
        ) : (
          <EmptyState
            icon={Contact}
            title={info.emptyTitle}
            description={info.emptyDescription}
            action={
              <Button variant="outline" asChild>
                <Link href={hrefFor("all")}>See all guests</Link>
              </Button>
            }
          />
        )
      ) : (
        <>
          <GuestList rows={list.rows} segment={segment} today={today} />
          <Pagination page={page} pageSize={PAGE_SIZE} total={list.total} />
        </>
      )}
    </>
  );
}
