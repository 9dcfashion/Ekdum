"use client";

import { useState } from "react";
import { Search, Trash2, X } from "lucide-react";
import { Field, NativeSelect } from "@/components/shared/field";
import { SubmitButton } from "@/components/shared/submit-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatQty } from "@/lib/money";
import { logWastageAction } from "@/lib/recipes/actions";
import type { WastageItemOption } from "@/lib/recipes/types";
import { recipeUnitsFor, unitShort } from "@/lib/recipes/units";
import { WASTAGE_REASON_LABELS, WASTAGE_REASONS, type WastageReason } from "@/lib/recipes/wastage";
import { useAction } from "@/lib/use-action";
import { useAppRouter as useRouter } from "@/lib/use-app-router";
import { cn } from "@/lib/utils";

interface Props {
  outlets: Array<{ id: string; name: string }>;
  defaultOutletId: string;
  items: WastageItemOption[];
}

/** "Log wastage": what was thrown away, how much and why. */
export function WastageDialog(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="brand">
          <Trash2 aria-hidden /> Log wastage
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Log wastage</DialogTitle>
          <DialogDescription>It comes out of stock straight away and is recorded with your name.</DialogDescription>
        </DialogHeader>
        {open ? <WastageForm {...props} onDone={() => setOpen(false)} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function WastageForm({ outlets, defaultOutletId, items, onDone }: Props & { onDone: () => void }) {
  const router = useRouter();
  const { run, pending } = useAction();
  const [item, setItem] = useState<WastageItemOption | null>(null);
  const [query, setQuery] = useState("");
  const [outletId, setOutletId] = useState(defaultOutletId);
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("");
  const [reason, setReason] = useState<WastageReason | "">("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const term = query.trim().toLowerCase();
  const matches = term ? items.filter((i) => i.name.toLowerCase().includes(term)).slice(0, 8) : items.slice(0, 8);
  const units = item ? [item.unit_code, ...recipeUnitsFor(item.unit_code).filter((u) => u !== item.unit_code)] : [];

  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const local: Record<string, string> = {};
        if (!item) local.product_id = "Choose an item";
        if (!quantity.trim()) local.quantity = "Enter how much";
        if (!reason) local.reason = "Pick a reason";
        if (reason === "other" && !note.trim()) local.note = "Add a note saying what happened";
        setErrors(local);
        if (Object.keys(local).length || !item) return;
        run(
          () =>
            logWastageAction({
              outlet_id: outletId,
              product_id: item.id,
              quantity: quantity.trim(),
              unit_code: unit || item.unit_code,
              reason,
              note,
            }),
          {
            success: (data) => `Logged: ${formatQty(data.quantity)} ${unitShort(data.unit_code)} of ${item.name}`,
            onSuccess: () => {
              onDone();
              router.refresh();
            },
            onError: (_error, fieldErrors) =>
              setErrors(Object.fromEntries(Object.entries(fieldErrors ?? {}).map(([k, v]) => [k, v[0] ?? ""]))),
          },
        );
      }}
    >
      {item ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-1.5 text-sm">
          <span className="min-w-0 truncate font-medium">{item.name}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Choose a different item"
            onClick={() => {
              setItem(null);
              setUnit("");
            }}
          >
            <X aria-hidden />
          </Button>
        </div>
      ) : (
        <Field label="Item" htmlFor="waste-item" required error={errors.product_id}>
          <div className="grid gap-1">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                id="waste-item"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search milk, bread, paneer…"
                className="h-11 pl-9"
                autoComplete="off"
              />
            </div>
            <ul className="max-h-56 overflow-y-auto rounded-lg border" aria-label="Stock items">
              {matches.map((i) => (
                <li key={i.id}>
                  <button
                    type="button"
                    className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted"
                    onClick={() => {
                      setItem(i);
                      setUnit(i.unit_code);
                      setErrors((e) => ({ ...e, product_id: "" }));
                    }}
                  >
                    <span className="min-w-0 truncate">{i.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{unitShort(i.unit_code)}</span>
                  </button>
                </li>
              ))}
              {matches.length === 0 ? (
                <li className="px-3 py-4 text-center text-sm text-muted-foreground">
                  {items.length === 0 ? "No stock items yet. Turn on stock tracking for a product first." : "No item with that name."}
                </li>
              ) : null}
            </ul>
          </div>
        </Field>
      )}

      {outlets.length > 1 ? (
        <Field label="Outlet" htmlFor="waste-outlet" required error={errors.outlet_id}>
          <NativeSelect id="waste-outlet" value={outletId} onChange={(e) => setOutletId(e.target.value)} className="h-11">
            {outlets.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      ) : null}

      <Field label="How much" htmlFor="waste-qty" required error={errors.quantity}>
        <div className="grid grid-cols-[1fr_7rem] gap-2">
          <Input
            id="waste-qty"
            inputMode="decimal"
            autoComplete="off"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            aria-invalid={!!errors.quantity}
            className="tabular h-11"
          />
          <NativeSelect
            aria-label="Unit"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            disabled={units.length <= 1}
            className="h-11"
          >
            {units.length === 0 ? <option value="">Unit</option> : null}
            {units.map((u) => (
              <option key={u} value={u}>
                {unitShort(u)}
              </option>
            ))}
          </NativeSelect>
        </div>
      </Field>

      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">
          Why <span className="text-destructive">*</span>
        </legend>
        <div className="flex flex-wrap gap-2">
          {WASTAGE_REASONS.map((r) => (
            <label
              key={r}
              className={cn(
                "inline-flex h-11 cursor-pointer items-center rounded-full border px-4 text-sm font-medium transition-colors",
                "has-checked:border-navy has-checked:bg-navy has-checked:text-white has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
              )}
            >
              <input
                type="radio"
                name="waste-reason"
                value={r}
                checked={reason === r}
                onChange={() => setReason(r)}
                className="sr-only"
              />
              {WASTAGE_REASON_LABELS[r]}
            </label>
          ))}
        </div>
        {errors.reason ? <p className="mt-1.5 text-xs text-destructive">{errors.reason}</p> : null}
      </fieldset>

      <Field label="Note" htmlFor="waste-note" required={reason === "other"} error={errors.note} hint="Optional unless the reason is Other.">
        <Textarea id="waste-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} rows={2} />
      </Field>

      <SubmitButton size="lg" pending={pending} pendingText="Saving…">
        Log wastage
      </SubmitButton>
    </form>
  );
}
