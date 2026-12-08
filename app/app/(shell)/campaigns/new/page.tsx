import { CampaignComposer } from "@/components/campaigns/campaign-composer";
import { PageHeader } from "@/components/shared/page-header";
import { requirePage } from "@/lib/auth/context";
import { loadAudience } from "@/lib/campaigns/queries";
import { parseFeePaise } from "@/lib/campaigns/text";
import { absoluteUrl } from "@/lib/env";
import { isGuestSegment, parseSegment } from "@/lib/guests/segments";
import { param, type SearchParams } from "@/lib/list";

export const metadata = { title: "New WhatsApp offer" };

export default async function NewCampaignPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePage("guests.message");
  const sp = await searchParams;
  const segmentParam = param(sp, "segment");
  const outletParam = param(sp, "outlet");
  // Only an outlet this user can open; anything else means "all my outlets".
  const outletId = ctx.outlets.some((o) => o.id === outletParam) ? outletParam : null;

  const audience = await loadAudience(ctx, outletId);
  const businessName = ctx.business.trade_name?.trim() || ctx.business.legal_name;
  // What WhatsApp charges per marketing message, in paise (set by whoever runs Sethly).
  const feePaise = parseFeePaise(process.env.WHATSAPP_MARKETING_FEE_PAISE);

  return (
    <>
      <PageHeader
        title="New WhatsApp offer"
        description="Pick a group, pick a message, check it and send. Only guests who said yes to offers get it."
        backHref="/app/campaigns"
      />
      <CampaignComposer
        audience={audience}
        outlets={ctx.outlets.map((o) => ({ id: o.id, name: o.name }))}
        outletId={outletId}
        initialSegment={parseSegment(segmentParam)}
        groupFromLink={isGuestSegment(segmentParam)}
        businessName={businessName}
        stopUrlSample={absoluteUrl("/u/8f3a2c…")}
        feePaise={feePaise}
      />
    </>
  );
}
