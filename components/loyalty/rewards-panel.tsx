"use client";

import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Gift, RotateCw, Search } from "lucide-react";
import { toast } from "sonner";
import { VegMark } from "@/components/restaurant/veg-mark";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { attachGuestAction, loadRewardsPanelAction, redeemRewardAction } from "@/lib/loyalty/actions";
import { dishLabel, formatPoints, pointsLabel, rewardLine } from "@/lib/loyalty/format";
import type { RewardsPanelData } from "@/lib/loyalty/types";
import { newClientUuid } from "@/lib/pos/uuid";
import { useAction } from "@/lib/use-action";
import { useAppRouter as useRouter } from "@/lib/use-app-router";

/**
 * Reward points on the settle (or order) screen: the guest's points and the
 * rewards they can have now, each with a "Give free" button that puts the dish
 * on the bill at ₹0 and takes the points. Loads its own data, so it can be
 * dropped into any order screen. Shows nothing while reward points are off or
 * once the order is closed.
 *
 * `paidBills`: how many bills of the order are paid. A bill paid on this
 * screen earns points, so the balance is read again when it changes.
 */
export function RewardsPanel({
  orderId,
  customerId,
  paidBills = 0,
}: {
  orderId: string;
  customerId: string | null;
  paidBills?: number;
}) {
  const query = useQuery({
    queryKey: ["loyalty-panel", orderId, customerId, paidBills],
    queryFn: async () => {
      const result = await loadRewardsPanelAction({ order_id: orderId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    staleTime: 15_000,
  });

  // Nothing while loading: most businesses have points off, and the panel must not flash for them.
  if (query.isPending) return null;
  if (query.isError) {
    return (
      <Card>
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">Could not load reward points.</p>
          <Button type="button" variant="outline" className="h-11" onClick={() => query.refetch()}>
            <RotateCw aria-hidden /> Try again
          </Button>
        </div>
      </Card>
    );
  }

  const data = query.data;
  if (!data.enabled || !data.orderOpen) return null;
  return <PanelBody orderId={orderId} data={data} onChanged={() => query.refetch()} />;
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-4" aria-label="Reward points">
      {children}
    </section>
  );
}

function Heading({ guestName }: { guestName?: string }) {
  return (
    <h2 className="flex items-center gap-1.5 text-sm font-semibold">
      <Gift className="size-4 text-saffron" aria-hidden /> Reward points
      {guestName ? <span className="truncate font-normal text-muted-foreground">· {guestName}</span> : null}
    </h2>
  );
}

function PanelBody({ orderId, data, onChanged }: { orderId: string; data: RewardsPanelData; onChanged: () => void }) {
  const router = useRouter();

  if (!data.guest) {
    return (
      <Card>
        <Heading />
        <p className="mt-1 text-sm text-muted-foreground">
          {data.unknownPhone
            ? "The phone number on this order has no points yet. The guest earns points on this bill."
            : "Add the guest's phone to use points."}
        </p>
        {data.canRedeem ? (
          <FindGuest
            orderId={orderId}
            onFound={() => {
              router.refresh();
              onChanged();
            }}
          />
        ) : null}
      </Card>
    );
  }

  const balance = data.balance;
  if (!balance) {
    return (
      <Card>
        <Heading guestName={data.guest.name} />
        <p className="mt-1 text-sm text-muted-foreground">You can&apos;t see this guest&apos;s points.</p>
      </Card>
    );
  }

  const affordable = balance.available_rewards.filter((r) => r.can_afford && r.available);
  const line = rewardLine(balance.points, balance.available_rewards);

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Heading guestName={data.guest.name} />
          <p className="tabular mt-1 text-2xl leading-tight font-bold">
            {formatPoints(balance.points)}
            <span className="ml-1 text-sm font-medium text-muted-foreground">{Math.abs(balance.points) === 1 ? "point" : "points"}</span>
          </p>
        </div>
      </div>
      {balance.expired_points > 0 ? (
        <p className="mt-1 text-xs text-amber-700">
          {formatPoints(balance.expired_points)} points lapsed: no visit for {balance.expiry_months} months.
        </p>
      ) : null}

      {affordable.length > 0 ? (
        <ul className="mt-3 grid gap-2">
          {affordable.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <VegMark type={r.food_type} />
                  <span className="truncate">{r.name}</span>
                </p>
                <p className="tabular text-xs text-muted-foreground">{pointsLabel(r.points)}</p>
              </div>
              {data.canRedeem ? (
                <GiveFree
                  orderId={orderId}
                  rewardId={r.id}
                  dish={dishLabel(r.name)}
                  points={r.points}
                  guestName={data.guest?.name ?? "the guest"}
                  onDone={() => {
                    router.refresh();
                    onChanged();
                  }}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">
          {line ? `${line}.` : "No rewards yet. The owner can add them in Rewards."}
        </p>
      )}
      {affordable.length > 0 && !data.canRedeem ? (
        <p className="mt-2 text-xs text-muted-foreground">Ask someone who takes orders to give the reward.</p>
      ) : null}
    </Card>
  );
}

function GiveFree({
  orderId,
  rewardId,
  dish,
  points,
  guestName,
  onDone,
}: {
  orderId: string;
  rewardId: string;
  dish: string;
  points: number;
  guestName: string;
  onDone: () => void;
}) {
  // One request id per reward given: tapping again after a lost answer returns
  // the reward already given instead of taking the points twice.
  const requestId = useRef<string | null>(null);

  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="brand" className="h-11 shrink-0">
          Give free
        </Button>
      }
      title={`Give a free ${dish}?`}
      description={`${pointsLabel(points)} come off ${guestName}'s points. The ${dish} goes on the bill at ₹0 and to the kitchen with the order.`}
      confirmLabel="Give free"
      onConfirm={async () => {
        requestId.current ??= newClientUuid();
        let result: Awaited<ReturnType<typeof redeemRewardAction>>;
        try {
          result = await redeemRewardAction({ order_id: orderId, reward_id: rewardId, client_uuid: requestId.current });
        } catch {
          toast.error("Could not reach the server. Check your connection and try again.");
          return false;
        }
        if (!result.ok) {
          toast.error(result.error);
          return false;
        }
        requestId.current = null;
        toast.success(
          result.data.duplicate
            ? `The free ${dish} was already added. ${pointsLabel(result.data.balance)} left.`
            : `Free ${dish} added. ${pointsLabel(result.data.balance)} left.`,
        );
        onDone();
      }}
    />
  );
}

function FindGuest({ orderId, onFound }: { orderId: string; onFound: () => void }) {
  const { run, pending } = useAction();
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState<string | null>(null);

  return (
    <form
      className="mt-3 grid gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        setNote(null);
        run(() => attachGuestAction({ order_id: orderId, phone }), {
          onSuccess: (found) => {
            if (found.found) {
              toast.success(`${found.name ?? "Guest"} added to this order`);
              onFound();
            } else {
              setNote("No guest has this number yet. They start earning points on this bill.");
            }
          },
        });
      }}
    >
      <label htmlFor={`rewards-phone-${orderId}`} className="text-sm font-medium">
        Guest&apos;s mobile number
      </label>
      <div className="flex gap-2">
        <Input
          id={`rewards-phone-${orderId}`}
          type="tel"
          inputMode="numeric"
          autoComplete="off"
          maxLength={14}
          placeholder="98765 43210"
          className="tabular h-11 min-w-0 flex-1"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <Button type="submit" variant="outline" className="h-11 shrink-0" disabled={pending || phone.trim().length < 10}>
          <Search aria-hidden /> Find
        </Button>
      </div>
      {note ? (
        <p className="text-sm text-muted-foreground" role="status">
          {note}
        </p>
      ) : null}
    </form>
  );
}
