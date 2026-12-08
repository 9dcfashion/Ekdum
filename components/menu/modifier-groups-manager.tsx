"use client";

import { useState } from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useFieldArray, useForm, type FieldPath } from "react-hook-form";
import { ArrowDown, ArrowUp, Layers, Pencil, Plus, Trash2, X } from "lucide-react";
import { VegMark } from "@/components/restaurant/veg-mark";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { Field, MoneyInput, NativeSelect } from "@/components/shared/field";
import { StatusBadge } from "@/components/shared/status-badge";
import { SubmitButton } from "@/components/shared/submit-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { deleteModifierGroupAction, saveModifierGroupAction } from "@/lib/menu/actions";
import { addOnPrice, dishCount, rupeesInput, selectionRule } from "@/lib/menu/format";
import { moveLimits } from "@/lib/menu/sort";
import type { FoodType } from "@/lib/restaurant/types";
import { useAction } from "@/lib/use-action";
import { useAppRouter as useRouter } from "@/lib/use-app-router";
import { cn } from "@/lib/utils";
import { MAX_MODIFIERS_PER_GROUP, modifierGroupSchema, type ModifierGroupInput } from "@/lib/validation/menu";
import { MoveButtons } from "./move-buttons";

export interface GroupItem {
  id: string;
  name: string;
  min_select: number;
  max_select: number | null;
  sort_order: number;
  is_active: boolean;
  modifiers: Array<{ id: string; name: string; price_paise: number; is_active: boolean }>;
  dishes: Array<{ id: string; name: string; food_type: FoodType | null; is_active: boolean }>;
  dish_count: number;
}

interface Preset {
  label: string;
  values: ModifierGroupInput;
}

const preset = (name: string, min: number, max: number | null, modifiers: Array<[string, number]>): Preset => ({
  label: name,
  values: {
    id: null,
    name,
    min_select: String(min),
    max_select: max === null ? "" : String(max),
    is_active: true,
    modifiers: modifiers.map(([n, rupees]) => ({ id: null, name: n, price: rupees > 0 ? String(rupees) : "", is_active: true })),
  },
});

/** Starting points for common café add-ons; the owner edits names and prices before saving. */
const PRESETS: Preset[] = [
  preset("Milk", 0, 1, [
    ["Oat milk", 40],
    ["Almond milk", 50],
    ["Soy milk", 40],
  ]),
  preset("Extras", 0, null, [
    ["Extra shot", 40],
    ["Whipped cream", 30],
    ["Extra cheese", 30],
  ]),
  preset("Spice level", 1, 1, [
    ["Mild", 0],
    ["Medium", 0],
    ["Spicy", 0],
  ]),
  preset("Sugar", 0, 1, [
    ["No sugar", 0],
    ["Less sugar", 0],
  ]),
];

const COUNT_OPTIONS = Array.from({ length: 11 }, (_, i) => i);

type Editing = { group: GroupItem | null; values?: ModifierGroupInput } | null;

export function ModifierGroupsManager({ groups, canManage }: { groups: GroupItem[]; canManage: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Editing>(null);
  const { run } = useAction();
  const rows = groups.map((g) => ({ id: g.id, name: g.name, sort: g.sort_order }));
  const taken = new Set(groups.map((g) => g.name.toLowerCase()));
  const presets = PRESETS.filter((p) => !taken.has(p.values.name.toLowerCase()));

  function remove(group: GroupItem) {
    return new Promise<boolean>((resolve) => {
      run(() => deleteModifierGroupAction({ id: group.id }), {
        success: `${group.name} deleted`,
        onSuccess: () => {
          resolve(true);
          router.refresh();
        },
        onError: () => resolve(false),
      });
    });
  }

  const newButton = canManage ? (
    <Button variant="brand" onClick={() => setEditing({ group: null })}>
      <Plus aria-hidden /> New add-on group
    </Button>
  ) : null;

  return (
    <>
      {groups.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="No add-ons yet"
          description={
            canManage
              ? "Add-ons are extras guests choose with a dish, like oat milk, an extra shot or spice level. Start from a ready-made group below or make your own."
              : "Add-ons made by the owner or manager will show up here."
          }
          action={newButton ?? undefined}
        />
      ) : (
        <>
          {canManage ? <div className="mb-4">{newButton}</div> : null}
          <ul className="grid gap-3">
            {groups.map((g) => {
              const limits = moveLimits(rows, g.id);
              return (
                <li key={g.id} className="rounded-xl border bg-card p-4">
                  <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 font-semibold">
                        {g.name}
                        {g.is_active ? null : <StatusBadge tone="gray" label="Switched off" />}
                      </p>
                      <p className="text-sm text-muted-foreground">{selectionRule(g.min_select, g.max_select)}</p>
                    </div>
                    {canManage ? (
                      <div className="flex items-center gap-1">
                        <MoveButtons kind="group" id={g.id} name={g.name} canUp={limits.up} canDown={limits.down} />
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-11 sm:size-9"
                          aria-label={`Edit ${g.name}`}
                          onClick={() => setEditing({ group: g })}
                        >
                          <Pencil />
                        </Button>
                        <ConfirmDialog
                          trigger={
                            <Button variant="ghost" size="icon" className="size-11 sm:size-9" aria-label={`Delete ${g.name}`}>
                              <Trash2 />
                            </Button>
                          }
                          title={`Delete ${g.name}?`}
                          description={
                            g.dish_count > 0
                              ? `${dishCount(g.dish_count)} lose these add-ons. Past orders keep the add-ons they had. To pause the group instead, switch it off.`
                              : "No dishes use it. Past orders keep the add-ons they had."
                          }
                          confirmLabel="Delete group"
                          destructive
                          onConfirm={() => remove(g)}
                        />
                      </div>
                    ) : null}
                  </div>
                  <ul className="mt-3 flex flex-wrap gap-1.5" aria-label={`Add-ons in ${g.name}`}>
                    {g.modifiers.map((m) => (
                      <li
                        key={m.id}
                        className={cn("rounded-md border bg-muted/40 px-2 py-1 text-xs", !m.is_active && "text-muted-foreground line-through")}
                      >
                        {m.name} <span className="tabular font-semibold">{addOnPrice(m.price_paise)}</span>
                        {m.is_active ? null : <span className="sr-only"> (switched off)</span>}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-3 border-t pt-3 text-sm">
                    {g.dish_count === 0 ? (
                      <p className="text-muted-foreground">Not on any dish yet. Open a dish and tick this group under Add-ons.</p>
                    ) : g.dishes.length === 0 ? (
                      <p className="text-muted-foreground">On {dishCount(g.dish_count).toLowerCase()}.</p>
                    ) : (
                      <p className="flex flex-wrap items-center gap-x-1 gap-y-1">
                        <span className="text-muted-foreground">On:</span>
                        {g.dishes.slice(0, 8).map((d, i) => (
                          <span key={d.id} className="inline-flex items-center gap-1">
                            <VegMark type={d.food_type} />
                            <Link
                              href={`/app/menu/${d.id}`}
                              className={cn("underline-offset-2 hover:underline", !d.is_active && "text-muted-foreground")}
                            >
                              {d.name}
                            </Link>
                            {i < Math.min(g.dishes.length, 8) - 1 ? <span aria-hidden>,</span> : null}
                          </span>
                        ))}
                        {g.dishes.length > 8 ? <span className="text-muted-foreground">and {g.dishes.length - 8} more</span> : null}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {canManage && presets.length > 0 ? (
        <div className="mt-5">
          <p className="text-sm font-medium">Start from a ready-made group</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {presets.map((p) => (
              <Button
                key={p.label}
                variant="outline"
                size="sm"
                className="h-11 sm:h-9"
                onClick={() => setEditing({ group: null, values: p.values })}
              >
                <Plus aria-hidden /> {p.label}
              </Button>
            ))}
          </div>
        </div>
      ) : null}

      {canManage && editing ? (
        <GroupDialog
          key={editing.group?.id ?? `new-${editing.values?.name ?? ""}`}
          group={editing.group}
          initial={editing.values}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      ) : null}
    </>
  );
}

function GroupDialog({
  group,
  initial,
  onClose,
  onSaved,
}: {
  group: GroupItem | null;
  initial?: ModifierGroupInput;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { run, pending } = useAction();
  const form = useForm<ModifierGroupInput>({
    resolver: zodResolver(modifierGroupSchema, undefined, { raw: true }),
    defaultValues: group
      ? {
          id: group.id,
          name: group.name,
          min_select: String(group.min_select),
          max_select: group.max_select === null ? "" : String(group.max_select),
          is_active: group.is_active,
          modifiers: group.modifiers.map((m) => ({
            id: m.id,
            name: m.name,
            price: m.price_paise > 0 ? rupeesInput(m.price_paise) : "",
            is_active: m.is_active,
          })),
        }
      : (initial ?? {
          id: null,
          name: "",
          min_select: "0",
          max_select: "",
          is_active: true,
          modifiers: [
            { id: null, name: "", price: "", is_active: true },
            { id: null, name: "", price: "", is_active: true },
          ],
        }),
  });
  const { errors } = form.formState;
  const modifiers = useFieldArray({ control: form.control, name: "modifiers" });
  const listError = errors.modifiers?.root?.message ?? errors.modifiers?.message;

  function save(values: ModifierGroupInput) {
    run(() => saveModifierGroupAction({ ...values, id: group?.id ?? null }), {
      success: group ? "Add-on group saved" : "Add-on group added",
      onSuccess: onSaved,
      onError: (_error, fieldErrors) => {
        for (const [name, messages] of Object.entries(fieldErrors ?? {})) {
          if (name === "_form" || name === "modifiers" || !messages[0]) continue;
          form.setError(name as FieldPath<ModifierGroupInput>, { message: messages[0] });
        }
      },
    });
  }

  return (
    <Dialog open onOpenChange={(next) => !next && !pending && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <form noValidate onSubmit={form.handleSubmit(save)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{group ? `Edit ${group.name}` : "New add-on group"}</DialogTitle>
            <DialogDescription>
              Choices guests make with a dish. Prices are added to the dish and charged with its GST.
            </DialogDescription>
          </DialogHeader>

          <Field label="Group name" htmlFor="group-name" required error={errors.name?.message} hint="Guests see it as the question, like Milk or Spice level.">
            <Input id="group-name" maxLength={60} placeholder="e.g. Milk" aria-invalid={!!errors.name} {...form.register("name")} />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Guests must pick" htmlFor="group-min" error={errors.min_select?.message}>
              <NativeSelect id="group-min" {...form.register("min_select")}>
                {COUNT_OPTIONS.map((n) => (
                  <option key={n} value={String(n)}>
                    {n === 0 ? "None (optional)" : `At least ${n}`}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Guests can pick" htmlFor="group-max" error={errors.max_select?.message}>
              <NativeSelect id="group-max" {...form.register("max_select")}>
                <option value="">Any number</option>
                {COUNT_OPTIONS.filter((n) => n > 0).map((n) => (
                  <option key={n} value={String(n)}>
                    Up to {n}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>

          <div className="grid gap-2">
            <p className="text-sm font-medium">Add-ons</p>
            <ul className="grid gap-2">
              {modifiers.fields.map((field, i) => {
                const nameError = errors.modifiers?.[i]?.name?.message;
                const priceError = errors.modifiers?.[i]?.price?.message;
                const last = modifiers.fields.length - 1;
                return (
                  // Phones: name on its own line, price and buttons below. Wider screens: one row.
                  <li key={field.id} className="flex flex-wrap items-start gap-2 rounded-lg border p-2 sm:flex-nowrap sm:border-0 sm:p-0">
                    <Field error={nameError} className="min-w-0 basis-full sm:basis-auto sm:flex-1">
                      <Input
                        aria-label={`Add-on ${i + 1} name`}
                        maxLength={60}
                        placeholder="e.g. Oat milk"
                        aria-invalid={!!nameError}
                        {...form.register(`modifiers.${i}.name`)}
                      />
                    </Field>
                    <Field error={priceError} className="w-28 shrink-0">
                      <MoneyInput aria-label={`Add-on ${i + 1} price`} placeholder="Free" aria-invalid={!!priceError} {...form.register(`modifiers.${i}.price`)} />
                    </Field>
                    <label className="flex h-10 shrink-0 items-center gap-1.5 px-1 text-xs" title="Switched on">
                      <input type="checkbox" className="size-4 accent-[var(--primary)]" {...form.register(`modifiers.${i}.is_active`)} />
                      <span>On</span>
                    </label>
                    <div className="ml-auto flex shrink-0 items-center sm:ml-0">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-10"
                        disabled={i === 0}
                        aria-label={`Move add-on ${i + 1} up`}
                        onClick={() => modifiers.move(i, i - 1)}
                      >
                        <ArrowUp />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-10"
                        disabled={i === last}
                        aria-label={`Move add-on ${i + 1} down`}
                        onClick={() => modifiers.move(i, i + 1)}
                      >
                        <ArrowDown />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-10"
                        aria-label={`Remove add-on ${i + 1}`}
                        onClick={() => modifiers.remove(i)}
                      >
                        <X />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
            {listError ? (
              <p className="text-xs text-destructive" role="alert">
                {listError}
              </p>
            ) : null}
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-11 sm:h-9"
                disabled={modifiers.fields.length >= MAX_MODIFIERS_PER_GROUP}
                onClick={() => modifiers.append({ id: null, name: "", price: "", is_active: true })}
              >
                <Plus aria-hidden /> Add an add-on
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Leave the price blank for a free choice. Untick On to hide an add-on for now. Guests see them in this order.
            </p>
          </div>

          <Controller
            control={form.control}
            name="is_active"
            render={({ field }) => (
              <div className="flex min-h-11 items-start justify-between gap-3">
                <label htmlFor="group-active" className="text-sm font-medium">
                  Switched on
                  <span className="block text-xs font-normal text-muted-foreground">Off: guests and staff are not asked this question.</span>
                </label>
                <Switch id="group-active" checked={!!field.value} onCheckedChange={field.onChange} className="mt-0.5" />
              </div>
            )}
          />

          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
              Cancel
            </Button>
            <SubmitButton pending={pending} pendingText="Saving…">
              {group ? "Save" : "Add group"}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
