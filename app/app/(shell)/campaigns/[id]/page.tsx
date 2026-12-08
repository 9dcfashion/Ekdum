import Link from "next/link";
import { notFound } from "next/navigation";
import { Users } from "lucide-react";
import { CampaignStats } from "@/components/campaigns/campaign-stats";
import { RecipientList } from "@/components/campaigns/recipient-list";
import { RefreshButton, StopCampaignButton } from "@/components/campaigns/stop-campaign-button";
import { WhatsAppPreview } from "@/components/campaigns/whatsapp-preview";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/list-controls";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { requirePage } from "@/lib/auth/context";
import { CAMPAIGN_STATE, channelLabel } from "@/lib/campaigns/format";
import { loadCampaign, loadRecipients } from "@/lib/campaigns/queries";
import { guestsLabel } from "@/lib/campaigns/text";
import { formatDateTime } from "@/lib/dates";
import { absoluteUrl } from "@/lib/env";
import { SEGMENT_INFO } from "@/lib/guests/segments";
import { pageParam, type SearchParams } from "@/lib/list";
import { uuid } from "@/lib/validation/common";

export const metadata = { title: "WhatsApp offer" };

const RECIPIENTS_PAGE = 50;

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm break-words">{children}</dd>
    </div>
  );
}

export default async function CampaignPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const ctx = await requirePage("guests.message");
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const sp = await searchParams;
  const page = pageParam(sp);

  const [detail, recipients] = await Promise.all([
    loadCampaign(ctx, id),
    loadRecipients(ctx, id, { page, pageSize: RECIPIENTS_PAGE }).catch(() => null),
  ]);
  if (!detail || !recipients) notFound();
  const { campaign: c, figures: f } = detail;

  const state = CAMPAIGN_STATE[f.state];
  const businessName = ctx.business.trade_name?.trim() || ctx.business.legal_name;
  const group = SEGMENT_INFO[c.segment].label;
  const where = detail.outletName ?? (ctx.outlets.length > 1 ? "all outlets" : null);
  const who = (name: string | null) => name || "a team member";

  const actions = (
    <>
      {f.state === "sending" ? <RefreshButton /> : null}
      {f.state === "sending" && f.waiting > 0 ? <StopCampaignButton campaignId={c.id} waiting={f.waiting} /> : null}
    </>
  );

  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="truncate">{c.name}</span>
            <StatusBadge label={state.label} tone={state.tone} />
          </span>
        }
        description={`Sent by ${who(detail.createdByName)} on ${formatDateTime(c.created_at)} to ${guestsLabel(c.recipients_count)}`}
        backHref="/app/campaigns"
        actions={actions}
      />

      <CampaignStats figures={f} />

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_23rem] lg:items-start">
        <section className="min-w-0" aria-labelledby="offer-recipients">
          <h2 id="offer-recipients" className="mb-3 text-base font-semibold">
            Who got it
          </h2>
          {recipients.rows.length === 0 ? (
            <EmptyState
              icon={Users}
              title={page > 1 ? "No more guests" : "Nobody on this list"}
              description={page > 1 ? "There are no guests on this page." : "This offer did not go to anyone."}
              action={
                <Button variant="outline" asChild>
                  <Link href={`/app/campaigns/${c.id}`}>Back to the first page</Link>
                </Button>
              }
            />
          ) : (
            <>
              <RecipientList rows={recipients.rows} showEmail={c.channel === "whatsapp_email"} />
              <Pagination page={page} pageSize={RECIPIENTS_PAGE} total={recipients.total} />
            </>
          )}
        </section>

        <aside className="grid min-w-0 gap-4">
          <section className="rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="offer-details">
            <h2 id="offer-details" className="mb-3 text-base font-semibold">
              Details
            </h2>
            <dl className="grid grid-cols-2 gap-3">
              <Detail label="Group">{where ? `${group} · ${where}` : group}</Detail>
              <Detail label="Sent on">{channelLabel(c.channel)}</Detail>
              <Detail label="Guests">{c.recipients_count.toLocaleString("en-IN")}</Detail>
              <Detail label="Left out">
                {c.skipped_count.toLocaleString("en-IN")}
                <span className="block text-xs text-muted-foreground">no yes to offers, no phone or an offer in 24 hours</span>
              </Detail>
              {f.opted_out > 0 ? <Detail label="Stopped offers">{f.opted_out.toLocaleString("en-IN")}</Detail> : null}
              {c.channel === "whatsapp_email" ? <Detail label="Emails sent">{f.emails_sent.toLocaleString("en-IN")}</Detail> : null}
              {c.cancelled_at ? (
                <Detail label="Stopped">
                  {formatDateTime(c.cancelled_at)} by {who(detail.cancelledByName)}
                </Detail>
              ) : null}
            </dl>
          </section>
          <section aria-labelledby="offer-message">
            <h2 id="offer-message" className="mb-3 text-base font-semibold">
              The message
            </h2>
            <WhatsAppPreview
              businessName={businessName}
              senderLabel={f.sender_label || businessName}
              message={c.message}
              stopUrl={absoluteUrl("/u/8f3a2c…")}
            />
          </section>
        </aside>
      </div>
    </>
  );
}
