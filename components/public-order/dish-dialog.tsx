"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { VegMark } from "@/components/restaurant/veg-mark";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { defaultSelection, groupFull, groupRule, isSingleChoice, orderedSelection, selectionPrice, toggleModifier, validateSelection } from "@/lib/orders/modifiers";
import { addOnPrice, addsGst, menuPrice } from "@/lib/public-menu/format";
import type { PublicDish } from "@/lib/public-menu/types";
import type { CartLine } from "@/lib/public-order/cart";
import { DISH_NOTE_MAX, MAX_DISH_QUANTITY } from "@/lib/public-order/schema";
import type { MenuModifierGroup } from "@/lib/restaurant/types";
import { cn } from "@/lib/utils";
import { QuantityStepper } from "./quantity-stepper";

/**
 * Size, add-ons, a note and how many, for one dish. "Add" stays off until the choice is
 * one the restaurant accepts (a size, and every add-on group's minimum).
 */
export function DishDialog({
  dish,
  groups,
  chargesGst,
  onOpenChange,
  onAdd,
}: {
  dish: PublicDish | null;
  /** The dish's own add-on groups, in display order. */
  groups: MenuModifierGroup[];
  chargesGst: boolean;
  onOpenChange: (open: boolean) => void;
  /** True when the dish went into the cart (the dialog then closes). */
  onAdd: (line: CartLine) => boolean;
}) {
  return (
    <Dialog open={dish !== null} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
        {dish ? (
          <DishForm key={dish.id} dish={dish} groups={groups} chargesGst={chargesGst} onAdd={onAdd} onDone={() => onOpenChange(false)} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function DishForm({
  dish,
  groups,
  chargesGst,
  onAdd,
  onDone,
}: {
  dish: PublicDish;
  groups: MenuModifierGroup[];
  chargesGst: boolean;
  onAdd: (line: CartLine) => boolean;
  onDone: () => void;
}) {
  const sizes = dish.has_sizes ? dish.sizes : [];
  const [sizeId, setSizeId] = useState<string | null>(() => sizes.find((s) => !s.sold_out)?.id ?? null);
  const [selected, setSelected] = useState<string[]>(() => defaultSelection(groups));
  const [note, setNote] = useState("");
  const [quantity, setQuantity] = useState(1);

  const size = sizes.find((s) => s.id === sizeId) ?? null;
  const unitPrice = (size ? size.price_paise : dish.price_paise) + selectionPrice(groups, selected);
  const check = validateSelection(groups, selected);
  const problem = dish.has_sizes && !size ? "Choose a size" : check.first;
  const plusGst = addsGst(size ?? dish, chargesGst);

  function submit() {
    if (problem) return;
    const added = onAdd({
      product_id: size ? size.id : dish.id,
      dish_id: dish.id,
      quantity,
      modifier_ids: orderedSelection(groups, selected),
      note: note.trim() || null,
    });
    if (added) onDone();
  }

  return (
    <form
      noValidate
      className="flex min-h-0 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <DialogHeader className="shrink-0 border-b p-4 pr-12 text-left">
        <DialogTitle className="flex items-start gap-2 text-lg leading-snug">
          {dish.food_type ? <VegMark type={dish.food_type} size="md" className="mt-1" /> : null}
          {dish.name}
        </DialogTitle>
        <DialogDescription className={cn("line-clamp-3", !dish.description && "sr-only")}>
          {dish.description || "Choose the size and add-ons."}
        </DialogDescription>
      </DialogHeader>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-4">
        {sizes.length > 0 ? (
          <fieldset>
            <legend className="mb-2 flex w-full items-baseline justify-between text-sm font-semibold">
              Size <span className="text-xs font-normal text-muted-foreground">Choose 1</span>
            </legend>
            <div className="grid gap-2" role="radiogroup" aria-label="Size">
              {sizes.map((s) => (
                <OptionButton
                  key={s.id}
                  role="radio"
                  checked={sizeId === s.id}
                  disabled={s.sold_out}
                  onClick={() => setSizeId(s.id)}
                  label={s.label}
                  detail={s.sold_out ? "Sold out" : menuPrice(s.price_paise)}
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
                      detail={addOnPrice(m.price_paise)}
                    />
                  );
                })}
              </div>
            </fieldset>
          );
        })}

        <div className="grid gap-1.5">
          <label htmlFor="dish-note" className="text-sm font-semibold">
            Note for the kitchen <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <Textarea
            id="dish-note"
            rows={2}
            maxLength={DISH_NOTE_MAX}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Less spicy, no onion"
            className="text-base"
          />
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 border-t bg-background p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <QuantityStepper value={quantity} min={1} max={MAX_DISH_QUANTITY} onChange={setQuantity} label={dish.name} size="lg" />
        <Button type="submit" size="lg" variant="brand" className="h-12 min-w-0 flex-1 text-base" disabled={!!problem}>
          <span className="truncate">
            {problem ?? `Add ${quantity} · ${menuPrice(unitPrice * quantity)}${plusGst ? " + GST" : ""}`}
          </span>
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
        "flex min-h-12 items-center gap-3 rounded-xl border px-3 text-left outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 motion-reduce:transition-none",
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
