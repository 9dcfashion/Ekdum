"use client";

import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Gift, Pencil, Plus, Trash2 } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { applyFieldErrors } from "@/components/parties/form-utils";
import { VegMark } from "@/components/restaurant/veg-mark";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { Field, NativeSelect } from "@/components/shared/field";
import { StatusBadge } from "@/components/shared/status-badge";
import { SubmitButton } from "@/components/shared/submit-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { deleteRewardAction, saveRewardAction, setRewardActiveAction } from "@/lib/loyalty/actions";
import { formatPoints, pointsLabel, rupeesLabel, spendForPoints } from "@/lib/loyalty/format";
import { REWARD_NAME_MAX, REWARD_POINTS_MAX, rewardSchema, type RewardData, type RewardInput } from "@/lib/loyalty/schema";
import type { DishOption, RewardRow } from "@/lib/loyalty/types";
import { useAction } from "@/lib/use-action";
import { useAppRouter as useRouter } from "@/lib/use-app-router";

/**
 * The rewards guests can spend points on: real dishes the owner picks. Each
 * shows roughly what a guest spends to earn it, the menu price and (for
 * people who may see costs) what the dish costs the restaurant.
 */
export function RewardsManager({
  rewards,
  dishes,
  pointsPer100,
}: {
  rewards: RewardRow[];
  dishes: DishOption[];
  pointsPer100: number;
}) {
  const [editing, setEditing] = useState<RewardRow | "new" | null>(null);
  const addButton = (
    <Button type="button" variant="brand" className="h-11" onClick={() => setEditing("new")} disabled={dishes.length === 0}>
      <Plus aria-hidden /> Add reward
    </Button>
  );

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="rewards-heading">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="rewards-heading" className="text-sm font-semibold">
            Rewards
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">Dishes guests get free with their points.</p>
        </div>
        {rewards.length > 0 ? addButton : null}
      </div>

      {rewards.length === 0 ? (
        <EmptyState
          icon={Gift}
          title="No rewards yet"
          description={
            dishes.length === 0
              ? "Add dishes to your menu first, then pick the ones guests can get free with points."
              : "Pick dishes guests can get free with points, like a brownie or a cold coffee."
          }
          action={dishes.length > 0 ? addButton : null}
        />
      ) : (
        <ul className="grid gap-2">
          {rewards.map((r) => (
            <RewardItem key={r.id} reward={r} pointsPer100={pointsPer100} onEdit={() => setEditing(r)} />
          ))}
        </ul>
      )}

      <RewardDialog
        key={editing === "new" ? "new" : (editing?.id ?? "closed")}
        open={editing !== null}
        reward={editing === "new" ? null : editing}
        dishes={dishes}
        pointsPer100={pointsPer100}
        onClose={() => setEditing(null)}
      />
    </section>
  );
}

function RewardItem({ reward, pointsPer100, onEdit }: { reward: RewardRow; pointsPer100: number; onEdit: () => void }) {
  const router = useRouter();
  const { run, pending } = useAction();
  const facts = [
    `Earned after spending about ${rupeesLabel(spendForPoints(reward.points, pointsPer100))}`,
    reward.price_paise > 0 ? `Menu price ${rupeesLabel(reward.price_paise)}` : null,
    reward.cost_paise !== null ? `Costs you about ${rupeesLabel(reward.cost_paise)}` : null,
  ].filter(Boolean);

  return (
    <li className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="min-w-0">
        <p className="flex items-center gap-2 font-medium">
          <VegMark type={reward.food_type} />
          <span className="truncate">{reward.name}</span>
          <span className="tabular shrink-0 rounded-md bg-saffron/15 px-1.5 py-0.5 text-xs font-semibold text-[#b85f00]">
            {pointsLabel(reward.points)}
          </span>
        </p>
        {reward.dish !== reward.name ? <p className="truncate text-xs text-muted-foreground">Dish: {reward.dish}</p> : null}
        <p className="text-xs text-muted-foreground">{facts.join(" · ")}</p>
        <div className="mt-1 flex flex-wrap gap-1.5 empty:hidden">
          {!reward.is_active ? <StatusBadge label="Off" tone="gray" /> : null}
          {!reward.dish_on_menu ? <StatusBadge label="Dish not on the menu" tone="amber" /> : null}
        </div>
      </div>
      <div className="flex items-center gap-1 sm:justify-end">
        <label className="mr-1 flex h-11 cursor-pointer items-center gap-2 px-1 text-sm">
          <Switch
            checked={reward.is_active}
            disabled={pending}
            onCheckedChange={(on) =>
              run(() => setRewardActiveAction({ id: reward.id, is_active: on }), {
                success: on ? "Guests can get this reward again" : "Reward switched off",
                onSuccess: () => router.refresh(),
              })
            }
            aria-label={`Offer ${reward.name}`}
          />
          <span className="text-muted-foreground">{reward.is_active ? "On" : "Off"}</span>
        </label>
        <Button type="button" variant="ghost" size="icon" className="size-11" onClick={onEdit} aria-label={`Change ${reward.name}`}>
          <Pencil aria-hidden />
        </Button>
        <ConfirmDialog
          trigger={
            <Button type="button" variant="ghost" size="icon" className="size-11 text-destructive" aria-label={`Delete ${reward.name}`}>
              <Trash2 aria-hidden />
            </Button>
          }
          title={`Delete "${reward.name}"?`}
          description="Guests can no longer pick it. A reward guests have already had cannot be deleted; switch it off instead."
          confirmLabel="Delete"
          destructive
          onConfirm={async () => {
            const result = await deleteRewardAction({ id: reward.id });
            if (!result.ok) {
              toast.error(result.error);
              return false;
            }
            toast.success("Reward deleted");
            router.refresh();
          }}
        />
      </div>
    </li>
  );
}

function RewardDialog({
  open,
  reward,
  dishes,
  pointsPer100,
  onClose,
}: {
  open: boolean;
  reward: RewardRow | null;
  dishes: DishOption[];
  pointsPer100: number;
  onClose: () => void;
}) {
  const router = useRouter();
  const { run, pending } = useAction();
  const form = useForm<RewardInput, unknown, RewardData>({
    resolver: zodResolver(rewardSchema),
    defaultValues: {
      id: reward?.id ?? null,
      product_id: reward?.product_id ?? "",
      name: reward?.name ?? "",
      points: reward ? String(reward.points) : "",
      is_active: reward?.is_active ?? true,
    },
  });
  const { errors } = form.formState;
  const typed = useWatch({ control: form.control, name: "points" });
  const points = Number(String(typed ?? "").replace(/,/g, ""));
  const spend = Number.isInteger(points) && points > 0 ? spendForPoints(points, pointsPer100) : 0;
  // A reward on a dish that left the menu stays pickable while it is being edited.
  const options =
    reward && !dishes.some((d) => d.id === reward.product_id)
      ? [{ id: reward.product_id, label: reward.dish, price_paise: reward.price_paise, food_type: reward.food_type }, ...dishes]
      : dishes;

  const onSubmit = form.handleSubmit((values) =>
    run(() => saveRewardAction(values), {
      success: reward ? "Reward saved" : "Reward added",
      onSuccess: () => {
        onClose();
        router.refresh();
      },
      onError: (_e, fieldErrors) => applyFieldErrors(form.setError, fieldErrors),
    }),
  );

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !pending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{reward ? "Change reward" : "Add a reward"}</DialogTitle>
          <DialogDescription>Guests get this dish free when they have enough points.</DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={onSubmit} className="grid gap-4">
          <Field label="Dish" htmlFor="reward-dish" required error={errors.product_id?.message}>
            <NativeSelect
              id="reward-dish"
              className="h-11"
              aria-invalid={!!errors.product_id}
              {...form.register("product_id", {
                onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                  const dish = options.find((d) => d.id === e.target.value);
                  if (dish && !form.getFieldState("name").isDirty) form.setValue("name", dish.label.slice(0, REWARD_NAME_MAX));
                },
              })}
            >
              <option value="">Pick a dish…</option>
              {options.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label} · {rupeesLabel(d.price_paise)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field
            label="Reward name"
            htmlFor="reward-name"
            required
            error={errors.name?.message}
            hint="Guests read it as “a free …”, so write just the dish, like Brownie."
          >
            <Input id="reward-name" maxLength={REWARD_NAME_MAX} className="h-11" aria-invalid={!!errors.name} {...form.register("name")} />
          </Field>
          <Field
            label="Points needed"
            htmlFor="reward-points"
            required
            error={errors.points?.message}
            hint={spend > 0 ? `A guest earns this after spending about ${rupeesLabel(spend)}.` : `Up to ${formatPoints(REWARD_POINTS_MAX)}.`}
          >
            <Input
              id="reward-points"
              type="number"
              inputMode="numeric"
              min={1}
              max={REWARD_POINTS_MAX}
              className="tabular h-11 max-w-40"
              aria-invalid={!!errors.points}
              {...form.register("points")}
            />
          </Field>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-[var(--primary)]" {...form.register("is_active")} />
            Guests can get this reward now
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" className="h-11" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <SubmitButton pending={pending} pendingText="Saving…" className="h-11">
              {reward ? "Save" : "Add reward"}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
