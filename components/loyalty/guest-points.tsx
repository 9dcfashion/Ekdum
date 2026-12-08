import Link from "next/link";
import { Gift } from "lucide-react";
import { StatusBadge } from "@/components/shared/status-badge";
import type { AppContext } from "@/lib/auth/context";
import { formatDate, formatDateTime } from "@/lib/dates";
import { KIND_INFO, deltaLabel, expiryRule, formatPoints, rewardLine } from "@/lib/loyalty/format";
import { loadGuestPoints } from "@/lib/loyalty/queries";
import { cn } from "@/lib/utils";
import { AdjustPointsDialog } from "./adjust-points-dialog";

/**
 * A guest's reward points on their profile: the balance, what it gets them,
 * when the points lapse, the last few changes, and (for owners) a button to
 * change the points by hand. Renders nothing when points are off and the guest
 * never had any, or when the viewer may not see them.
 */
export async function GuestPoints({
  ctx,
  customerId,
  guestName,
}: {
  ctx: Pick<AppContext, "supabase" | "business" | "can">;
  customerId: string;
  guestName: string;
}) {
  const data = await loadGuestPoints(ctx, customerId);
  if (!data) return null;
  const { balance, history } = data;
  if (!balance.enabled && history.length === 0) return null;

  const canManage = ctx.can("loyalty.manage");
  const line = rewardLine(balance.points, balance.available_rewards);
  const rows: Array<{ label: string; value: React.ReactNode }> = [];
  if (balance.last_activity) rows.push({ label: "Last points", value: <span className="tabular">{formatDate(balance.last_activity)}</span> });
  if (balance.expires_on) {
    rows.push({
      label: "Expire on",
      value: (
        <span className={cn("tabular", balance.expiring_soon && "font-semibold text-amber-700")}>
          {formatDate(balance.expires_on)}
          {balance.expiring_soon ? " · soon" : ""}
        </span>
      ),
    });
  }
  if (balance.earned_total > 0 || balance.redeemed_total > 0) {
    rows.push({
      label: "So far",
      value: (
        <span className="tabular">
          {formatPoints(balance.earned_total)} earned · {formatPoints(balance.redeemed_total)} spent
        </span>
      ),
    });
  }

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="guest-points-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="guest-points-heading" className="flex items-center gap-1.5 text-sm font-semibold">
            <Gift className="size-4 text-saffron" aria-hidden /> Reward points
          </h2>
          <p className="tabular mt-1 text-3xl leading-none font-bold">
            {formatPoints(balance.points)}
            <span className="ml-1.5 text-sm font-medium text-muted-foreground">{Math.abs(balance.points) === 1 ? "point" : "points"}</span>
          </p>
          {line ? <p className="mt-1.5 text-sm">{line}.</p> : null}
        </div>
        {canManage ? <AdjustPointsDialog customerId={customerId} guestName={guestName} points={balance.points} /> : null}
      </div>

      {!balance.enabled ? (
        <p className="mt-3 rounded-lg bg-muted/60 px-3 py-2 text-sm text-muted-foreground">
          Reward points are off, so bills earn nothing now.
          {canManage ? (
            <>
              {" "}
              <Link href="/app/loyalty" className="font-medium text-foreground underline underline-offset-2">
                Switch them on
              </Link>
            </>
          ) : null}
        </p>
      ) : null}
      {balance.expired_points > 0 ? (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {formatPoints(balance.expired_points)} points lapsed: no visit for {balance.expiry_months} months.
        </p>
      ) : null}

      {rows.length > 0 ? (
        <dl className="mt-4 grid gap-2 text-sm">
          {rows.map((r) => (
            <div key={r.label} className="flex items-baseline justify-between gap-3">
              <dt className="text-muted-foreground">{r.label}</dt>
              <dd className="text-right">{r.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {history.length > 0 ? (
        <ul className="mt-4 divide-y border-t" aria-label="Latest points changes">
          {history.map((h) => (
            <li key={h.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <div className="min-w-0">
                <StatusBadge label={KIND_INFO[h.kind].label} tone={KIND_INFO[h.kind].tone} />
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {[h.note, formatDateTime(h.created_at)].filter(Boolean).join(" · ")}
                </p>
              </div>
              <span className={cn("tabular shrink-0 font-semibold", h.delta < 0 && "text-muted-foreground")}>{deltaLabel(h.delta)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">
          No points yet. Bills with this guest&apos;s phone number earn {formatPoints(balance.points_per_100)} points for every ₹100.{" "}
          {expiryRule(balance.expiry_months)}
        </p>
      )}
    </section>
  );
}
