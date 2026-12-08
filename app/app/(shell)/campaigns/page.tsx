import Link from "next/link";
import { Megaphone, Plus } from "lucide-react";
import { CampaignList } from "@/components/campaigns/campaign-list";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/list-controls";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { requirePage } from "@/lib/auth/context";
import { loadCampaignList } from "@/lib/campaigns/queries";
import { PAGE_SIZE, pageParam, type SearchParams } from "@/lib/list";

export const metadata = { title: "WhatsApp offers" };

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePage("guests.message");
  const sp = await searchParams;
  const page = pageParam(sp);
  const list = await loadCampaignList(ctx, { page, pageSize: PAGE_SIZE });
  const leftToday = Math.max(0, list.daily_limit - list.sent_today);

  const newOffer = (
    <Button variant="brand" asChild className="h-11">
      <Link href="/app/campaigns/new">
        <Plus aria-hidden /> New offer
      </Link>
    </Button>
  );

  return (
    <>
      <PageHeader
        title="WhatsApp offers"
        description="Send an offer to a group of guests. Only guests who said yes to offers get it, and every message has a link to stop."
        actions={newOffer}
      />

      {list.total === 0 ? (
        <EmptyState
          icon={Megaphone}
          title="No offers sent yet"
          description="Pick a group of guests, choose one of 8 ready messages (or write your own) and send it on WhatsApp. Offers reach only the guests who said yes to offers, so ask guests when they pay."
          action={newOffer}
        />
      ) : list.rows.length === 0 ? (
        <EmptyState
          icon={Megaphone}
          title="No more offers"
          description="There are no offers on this page."
          action={
            <Button variant="outline" asChild>
              <Link href="/app/campaigns">Back to the first page</Link>
            </Button>
          }
        />
      ) : (
        <>
          <p className="mb-3 text-sm text-muted-foreground">
            {leftToday > 0
              ? `You can send ${leftToday} more ${leftToday === 1 ? "offer" : "offers"} today (${list.daily_limit} a day at most).`
              : `You have sent ${list.daily_limit} offers today. You can send more tomorrow.`}{" "}
            &ldquo;Came back&rdquo; counts guests with a bill in the 14 days after an offer.
          </p>
          <CampaignList rows={list.rows} outletCount={ctx.outlets.length} />
          <Pagination page={page} pageSize={PAGE_SIZE} total={list.total} />
        </>
      )}
    </>
  );
}
