import Link from "next/link";
import { History, Trophy } from "lucide-react";
import { ProgrammeForm } from "@/components/loyalty/programme-form";
import { RewardsManager } from "@/components/loyalty/rewards-manager";
import { StatCard } from "@/components/parties/stat-card";
import { EmptyState } from "@/components/shared/empty-state";
import { MobileList, MobileListItem } from "@/components/shared/mobile-list";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePage } from "@/lib/auth/context";
import { formatDate, formatDateTime } from "@/lib/dates";
import { maskPhone } from "@/lib/guests/format";
import { KIND_INFO, deltaLabel, formatPoints, pointsForBill } from "@/lib/loyalty/format";
import { loadOverview, loadProgramme, loadRewardDishes, loadRewards } from "@/lib/loyalty/queries";
import type { LoyaltyOverview } from "@/lib/loyalty/types";

export const metadata = { title: "Rewards" };

/** Reward points: the programme, the rewards, who holds points and what happened lately. */
export default async function LoyaltyPage() {
  const ctx = await requirePage("loyalty.manage");
  const [programme, rewards, dishes, overview] = await Promise.all([
    loadProgramme(ctx),
    loadRewards(ctx),
    loadRewardDishes(ctx),
    loadOverview(ctx),
  ]);
  const guestHref = ctx.can("customers.view") ? (id: string) => `/app/guests/${id}` : null;

  return (
    <>
      <PageHeader
        title="Rewards"
        description="Guests earn points on every bill and spend them on free dishes. Their balance comes on WhatsApp."
      />

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatCard label="Guests with points" value={formatPoints(overview.members)} />
        <StatCard
          label="Points not used yet"
          value={formatPoints(overview.points_out)}
          hint={programme.points_per_100 > 0 ? `About ${pointsForBill(100_00, programme.points_per_100)} points per ₹100 spent` : undefined}
        />
        <StatCard
          label="Rewards given"
          value={formatPoints(overview.last_30_days.rewards_given)}
          hint={`Last 30 days · ${formatPoints(overview.last_30_days.redeemed)} points used`}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        <div className="grid min-w-0 gap-5">
          <ProgrammeForm programme={programme} />
          <RewardsManager rewards={rewards} dishes={dishes} pointsPer100={programme.points_per_100} />
        </div>
        <div className="grid min-w-0 gap-5">
          {guestHref ? (
            <>
              <TopGuests overview={overview} guestHref={guestHref} enabled={programme.enabled} />
              <RecentActivity overview={overview} guestHref={guestHref} />
            </>
          ) : (
            <p className="rounded-xl border border-dashed px-4 py-3 text-sm text-muted-foreground">
              Who holds points shows here for people who can see guests.
            </p>
          )}
        </div>
      </div>
    </>
  );
}

function TopGuests({
  overview,
  guestHref,
  enabled,
}: {
  overview: LoyaltyOverview;
  guestHref: (id: string) => string;
  enabled: boolean;
}) {
  const guests = overview.top_guests;
  return (
    <section aria-labelledby="top-guests-heading">
      <h2 id="top-guests-heading" className="mb-2 text-sm font-semibold">
        Most points
      </h2>
      {guests.length === 0 ? (
        <EmptyState
          icon={Trophy}
          title="No points yet"
          description={
            enabled
              ? "Guests earn points when you take payment with their phone number on the bill."
              : "Switch reward points on, then guests earn points on every bill with their phone number."
          }
        />
      ) : (
        <>
          <MobileList label="Guests with the most points">
            {guests.map((g) => (
              <MobileListItem
                key={g.customer_id}
                href={guestHref(g.customer_id)}
                title={g.name}
                subtitle={[maskPhone(g.phone), g.last_activity ? `Last points ${formatDate(g.last_activity)}` : null]
                  .filter(Boolean)
                  .join(" · ")}
                value={formatPoints(g.points)}
                valueHint="points"
              />
            ))}
          </MobileList>
          <div className="hidden overflow-x-auto rounded-xl border bg-card md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Guest</TableHead>
                  <TableHead>Last points</TableHead>
                  <TableHead className="text-right">Points</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {guests.map((g) => (
                  <TableRow key={g.customer_id}>
                    <TableCell className="font-medium">
                      <Link href={guestHref(g.customer_id)} className="hover:underline">
                        {g.name}
                      </Link>
                      {g.phone ? <span className="block text-xs font-normal text-muted-foreground">{maskPhone(g.phone)}</span> : null}
                    </TableCell>
                    <TableCell className="tabular text-muted-foreground">{formatDate(g.last_activity)}</TableCell>
                    <TableCell className="tabular text-right font-semibold">{formatPoints(g.points)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </section>
  );
}

function RecentActivity({ overview, guestHref }: { overview: LoyaltyOverview; guestHref: (id: string) => string }) {
  const rows = overview.recent;
  return (
    <section aria-labelledby="points-activity-heading">
      <h2 id="points-activity-heading" className="mb-2 text-sm font-semibold">
        Latest points activity
      </h2>
      {rows.length === 0 ? (
        <EmptyState icon={History} title="Nothing yet" description="Points earned, rewards given and changes show up here." />
      ) : (
        <>
          <MobileList label="Latest points activity">
            {rows.map((r) => (
              <MobileListItem
                key={r.id}
                href={guestHref(r.customer_id)}
                title={r.name}
                subtitle={[r.note, formatDateTime(r.created_at)].filter(Boolean).join(" · ")}
                value={deltaLabel(r.delta)}
                badges={<StatusBadge label={KIND_INFO[r.kind].label} tone={KIND_INFO[r.kind].tone} />}
              />
            ))}
          </MobileList>
          <div className="hidden overflow-x-auto rounded-xl border bg-card md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Guest</TableHead>
                  <TableHead>What</TableHead>
                  <TableHead className="text-right">Points</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">
                      <Link href={guestHref(r.customer_id)} className="hover:underline">
                        {r.name}
                      </Link>
                      <span className="tabular block text-xs font-normal text-muted-foreground">{formatDateTime(r.created_at)}</span>
                    </TableCell>
                    <TableCell>
                      <StatusBadge label={KIND_INFO[r.kind].label} tone={KIND_INFO[r.kind].tone} />
                      {r.note ? <span className="mt-0.5 block max-w-56 truncate text-xs text-muted-foreground">{r.note}</span> : null}
                    </TableCell>
                    <TableCell className="tabular text-right font-semibold">{deltaLabel(r.delta)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </section>
  );
}
