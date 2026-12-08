import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";
import { GuestBills } from "@/components/guests/guest-bills";
import { GuestConsentCard } from "@/components/guests/guest-consent-card";
import { GuestDetailsForm } from "@/components/guests/guest-details-form";
import { GuestProfileCard } from "@/components/guests/guest-profile";
import { GuestPoints } from "@/components/loyalty/guest-points";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { requirePage } from "@/lib/auth/context";
import { maskPhone } from "@/lib/guests/format";
import { loadGuestStats, loadRecentBills } from "@/lib/guests/queries";
import { uuid } from "@/lib/validation/common";

export const metadata = { title: "Guest" };

interface GuestRow {
  id: string;
  name: string;
  phone: string | null;
  city: string | null;
  notes: string | null;
  birthday: string | null;
  anniversary: string | null;
  whatsapp_opt_in: boolean;
  whatsapp_opt_in_at: string | null;
  marketing_opt_in: boolean;
  marketing_opt_in_at: string | null;
}

const COLUMNS =
  "id, name, phone, city, notes, birthday, anniversary, whatsapp_opt_in, whatsapp_opt_in_at, marketing_opt_in, marketing_opt_in_at";

export default async function GuestPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePage("customers.view");
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();

  const { data: row } = await ctx.supabase
    .from("customers")
    .select(COLUMNS)
    .eq("id", id)
    .eq("business_id", ctx.business.id)
    .maybeSingle();
  if (!row) notFound();
  const guest = row as unknown as GuestRow;

  const [stats, bills] = await Promise.all([loadGuestStats(ctx, guest.id), loadRecentBills(ctx, guest.id)]);
  if (!stats) notFound();

  const canManage = ctx.can("customers.manage");
  const editContactHref = `/app/customers/${guest.id}?tab=details`;
  const multiOutlet = ctx.outlets.length > 1;
  const outletNames = multiOutlet ? Object.fromEntries(ctx.outlets.map((o) => [o.id, o.name])) : null;
  const subtitle = [maskPhone(guest.phone), guest.city].filter(Boolean).join(" · ");

  return (
    <>
      <PageHeader
        title={guest.name}
        description={subtitle || undefined}
        backHref="/app/guests"
        actions={
          canManage ? (
            <Button variant="outline" asChild>
              <Link href={editContactHref}>
                <Pencil aria-hidden /> Edit contact
              </Link>
            </Button>
          ) : null
        }
      />

      {/*
        Phones: one column in this order (profile, rewards, WhatsApp, about, bills).
        Large screens: the profile, rewards and bills on the left; WhatsApp and about on the right.
        The column wrappers are `display: contents` on phones so `order-*` can interleave them.
      */}
      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:items-start">
        <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-5">
          <div className="order-1">
            <GuestProfileCard customer={guest} stats={stats} showOutlets={multiOutlet} />
          </div>

          {/* rewards slot */}
          <div className="order-2 flex flex-col gap-3 empty:hidden" data-slot="guest-rewards">
            <GuestPoints ctx={ctx} customerId={guest.id} guestName={guest.name} />
          </div>

          {bills ? (
            <div className="order-5">
              <GuestBills bills={bills} outletNames={outletNames} allBillsHref={`/app/customers/${guest.id}`} />
            </div>
          ) : null}
        </div>

        <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-5">
          <div className="order-3">
            <GuestConsentCard
              key={`${guest.whatsapp_opt_in_at ?? "off"}|${guest.marketing_opt_in_at ?? "off"}`}
              customerId={guest.id}
              consent={{
                whatsapp_opt_in: guest.whatsapp_opt_in,
                whatsapp_opt_in_at: guest.whatsapp_opt_in_at,
                marketing_opt_in: guest.marketing_opt_in,
                marketing_opt_in_at: guest.marketing_opt_in_at,
              }}
              hasPhone={!!guest.phone}
              canManage={canManage}
              editContactHref={editContactHref}
            />
          </div>
          <div className="order-4">
            <GuestDetailsForm
              key={`${guest.birthday ?? ""}|${guest.anniversary ?? ""}|${guest.notes ?? ""}`}
              customerId={guest.id}
              birthday={guest.birthday}
              anniversary={guest.anniversary}
              notes={guest.notes}
              canManage={canManage}
            />
          </div>
        </div>
      </div>
    </>
  );
}
