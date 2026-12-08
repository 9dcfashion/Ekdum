"use client";

import { useState } from "react";
import { Check, Loader2, Minus, Plus } from "lucide-react";
import { VegMark } from "@/components/restaurant/veg-mark";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  defaultSelection,
  dishGroups,
  groupFull,
  groupRule,
  isSingleChoice,
  orderedSelection,
  selectionPrice,
  toggleModifier,
  validateSelection,
} from "@/lib/orders/modifiers";
import { formatPrice } from "@/lib/orders/picker";
import { newClientUuid } from "@/lib/pos/uuid";
import type { MenuDish, MenuModifierGroup } from "@/lib/restaurant/types";
import { cn } from "@/lib/utils";

export interface DishEntry {
  /** The size's product id for a dish with sizes, else the dish. */
  product_id: string;
  /** "Cappuccino (Large)", for the toast. */
  label: string;
  quantity: string;
  modifier_ids: string[];
  note: string | null;
  client_uuid: string;
}

/**
 * Size, add-ons, note and quantity for one dish. The Add button stays off until
 * the choice is one the database accepts (a size, and every group's minimum).
 */
export function DishDialog({
  dish,
  groups,
  onOpenChange,
  onAdd,
}: {
  dish: MenuDish | null;
  /** Every add-on group of the menu (the dialog picks the dish's own). */
  groups: MenuModifierGroup[];
  onOpenChange: (open: boolean) => void;
  /** Resolves true when the dish was added (the dialog then closes). */
  onAdd: (entry: DishEntry) => Promise<boolean>;
}) {
  return (
    <Dialog open={dish !== null} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
        {dish ? <DishForm key={dish.id} dish={dish} groups={dishGroups(dish, groups)} onAdd={onAdd} onDone={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function DishForm({
  dish,
  groups,
  onAdd,
  onDone,
}: {
  dish: MenuDish;
  groups: MenuModifierGroup[];
  onAdd: (entry: DishEntry) => Promise<boolean>;
  onDone: () => void;
}) {
  const firstSize = dish.variants.find((v) => !v.sold_out) ?? null;
  const [sizeId, setSizeId] = useState<string | null>(firstSize?.id ?? null);
  const [selected, setSelected] = useState<string[]>(() => defaultSelection(groups));
  const [note, setNote] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [adding, setAdding] = useState(false);
  // One request id per dialog: a retry after a lost reply does not add the dish twice.
  const [requestId, setRequestId] = useState<string | null>(null);

  const size = dish.has_variants ? (dish.variants.find((v) => v.id === sizeId) ?? null) : null;
  const unitPrice = (size ? size.sale_price_paise : dish.sale_price_paise) + selectionPrice(groups, selected);
  const check = validateSelection(groups, selected);
  const problem = dish.has_variants && !size ? "Choose a size" : check.first;

  async function submit() {
    if (problem || adding) return;
    const id = requestId ?? newClientUuid();
    setRequestId(id);
    setAdding(true);
    const ok = await onAdd({
      product_id: size ? size.id : dish.id,
      label: size ? `${dish.name} (${size.variant_label})` : dish.name,
      quantity: String(quantity),
      modifier_ids: orderedSelection(groups, selected),
      note: note.trim() || null,
      client_uuid: id,
    });
    setAdding(false);
    if (ok) onDone();
  }

  return (
    <form
      noValidate
      className="flex min-h-0 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <DialogHeader className="shrink-0 border-b p-4 pr-12">
        <DialogTitle className="flex items-start gap-2 text-lg leading-snug">
          <VegMark type={dish.food_type} size="md" className="mt-1" />
          {dish.name}
        </DialogTitle>
        <DialogDescription className={cn(!dish.description && "sr-only")}>
          {dish.description || "Choose the size and add-ons."}
        </DialogDescription>
      </DialogHeader>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-4">
        {dish.has_variants ? (
          <fieldset>
            <legend className="mb-2 flex w-full items-baseline justify-between text-sm font-semibold">
              Size <span className="text-xs font-normal text-muted-foreground">Choose 1</span>
            </legend>
            <div className="grid gap-2" role="radiogroup" aria-label="Size">
              {dish.variants.map((v) => (
                <OptionButton
                  key={v.id}
                  role="radio"
                  checked={sizeId === v.id}
                  disabled={v.sold_out}
                  onClick={() => setSizeId(v.id)}
                  label={v.variant_label}
                  detail={v.sold_out ? "Sold out" : formatPrice(v.sale_price_paise)}
                />
              ))}
            </div>
          </fieldset>
        ) : null}

        {groups.map((g) => {
          const single = isSingleChoice(g);
          const full = groupFull(g, selected);
          const error = check.errors[g.id];
          return (
            <fieldset key={g.id}>
              <legend className="mb-2 flex w-full items-baseline justify-between gap-2 text-sm font-semibold">
                {g.name}
                <span className={cn("text-xs font-normal", error ? "font-medium text-[#b85f00]" : "text-muted-foreground")}>{groupRule(g)}</span>
              </legend>
              <div className="grid gap-2" role={single ? "radiogroup" : "group"} aria-label={g.name}>
                {g.modifiers.map((m) => {
                  const checked = selected.includes(m.id);
                  return (
                    <OptionButton
                      key={m.id}
                      role={single ? "radio" : "checkbox"}
                      checked={checked}
                      disabled={!checked && full}
                      onClick={() => setSelected(toggleModifier(g, selected, m.id))}
                      label={m.name}
                      detail={m.price_paise > 0 ? `+ ${formatPrice(m.price_paise)}` : "Free"}
                    />
                  );
                })}
              </div>
            </fieldset>
          );
        })}

        <div className="grid gap-1.5">
          <label htmlFor="dish-note" className="text-sm font-semibold">
            Note for the kitchen
          </label>
          <Textarea
            id="dish-note"
            rows={2}
            maxLength={200}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Less spicy, no onion"
          />
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 border-t bg-background p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center rounded-xl border">
          <button
            type="button"
            aria-label="One less"
            disabled={quantity <= 1}
            onClick={() => setQuantity(Math.max(1, quantity - 1))}
            className="flex size-12 items-center justify-center rounded-l-xl outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-40"
          >
            <Minus className="size-5" aria-hidden />
          </button>
          <span className="tabular w-9 text-center text-lg font-semibold" aria-live="polite" aria-label={`Quantity ${quantity}`}>
            {quantity}
          </span>
          <button
            type="button"
            aria-label="One more"
            disabled={quantity >= 99}
            onClick={() => setQuantity(Math.min(99, quantity + 1))}
            className="flex size-12 items-center justify-center rounded-r-xl outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-40"
          >
            <Plus className="size-5" aria-hidden />
          </button>
        </div>
        <Button type="submit" size="lg" variant="brand" className="h-12 min-w-0 flex-1 text-base" disabled={!!problem || adding}>
          {adding ? <Loader2 className="animate-spin" aria-hidden /> : null}
          <span className="truncate">{problem ?? `Add ${quantity} · ${formatPrice(unitPrice * quantity)}`}</span>
        </Button>
      </div>
    </form>
  );
}

function OptionButton({
  role,
  checked,
  disabled,
  onClick,
  label,
  detail,
}: {
  role: "radio" | "checkbox";
  checked: boolean;
  disabled?: boolean;
  onClick: () => void;
  label: string;
  detail: string;
}) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={checked}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex min-h-12 items-center gap-3 rounded-xl border px-3 text-left outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50",
        checked ? "border-navy bg-navy/5" : "bg-background hover:bg-muted",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "flex size-5 shrink-0 items-center justify-center border-2",
          role === "radio" ? "rounded-full" : "rounded-md",
          checked ? "border-navy bg-navy text-white" : "border-muted-foreground/40",
        )}
      >
        {checked ? role === "radio" ? <span className="size-2 rounded-full bg-white" /> : <Check className="size-3.5" strokeWidth={3} /> : null}
      </span>
      <span className="min-w-0 flex-1 text-sm font-medium">{label}</span>
      <span className="tabular shrink-0 text-sm text-muted-foreground">{detail}</span>
    </button>
  );
}
