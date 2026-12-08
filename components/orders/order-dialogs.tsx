"use client";

import { useState } from "react";
import { ArrowRightLeft, Bike, Check, Loader2, Merge, ShoppingBag, UtensilsCrossed, type LucideIcon } from "lucide-react";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatMobile } from "@/lib/gst";
import { formatPrice } from "@/lib/orders/picker";
import type { FloorTarget, MergeTarget } from "@/lib/orders/types";
import { ORDER_TYPE, itemDisplayName } from "@/lib/restaurant/labels";
import type { OrderItemRow, OrderRow, OrderType } from "@/lib/restaurant/types";
import { updateOrderSchema, type UpdateOrderInput } from "@/lib/validation/restaurant";
import { cn } from "@/lib/utils";

// ── Kitchen note on a line ───────────────────────────────────────────────────

const NOTE_PRESETS = ["Less spicy", "Extra spicy", "No onion", "No garlic", "Jain", "Less sugar", "Extra hot", "Pack separately"];

export function NoteDialog({
  item,
  currentNote,
  onOpenChange,
  onSave,
}: {
  item: OrderItemRow | null;
  /** The note as staff last set it (may be newer than the item row). */
  currentNote: string | null;
  onOpenChange: (open: boolean) => void;
  onSave: (item: OrderItemRow, note: string | null) => void;
}) {
  return (
    <Dialog open={item !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {item ? <NoteForm key={item.id} item={item} initial={currentNote ?? ""} onCancel={() => onOpenChange(false)} onSave={onSave} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function NoteForm({
  item,
  initial,
  onCancel,
  onSave,
}: {
  item: OrderItemRow;
  initial: string;
  onCancel: () => void;
  onSave: (item: OrderItemRow, note: string | null) => void;
}) {
  const [note, setNote] = useState(initial);
  const addPreset = (p: string) => {
    const current = note.trim();
    if (current.toLowerCase().includes(p.toLowerCase())) return;
    setNote((current ? `${current}, ${p}` : p).slice(0, 200));
  };
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(item, note.trim() || null);
      }}
    >
      <DialogHeader>
        <DialogTitle>Note for the kitchen</DialogTitle>
        <DialogDescription>{itemDisplayName(item)}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Common notes">
        {NOTE_PRESETS.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => addPreset(p)}
            className="min-h-10 rounded-full border bg-background px-3 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {p}
          </button>
        ))}
      </div>
      <Textarea aria-label="Note" rows={2} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Type a note" />
      <DialogFooter>
        {initial ? (
          <Button type="button" variant="ghost" size="lg" onClick={() => onSave(item, null)}>
            Remove note
          </Button>
        ) : null}
        <Button type="button" variant="outline" size="lg" onClick={onCancel}>
          Go back
        </Button>
        <Button type="submit" size="lg">
          Save note
        </Button>
      </DialogFooter>
    </form>
  );
}

// ── Change table ─────────────────────────────────────────────────────────────

export function MoveTableDialog({
  open,
  onOpenChange,
  tables,
  currentTableId,
  isDineIn,
  pending,
  onMove,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Null while loading. */
  tables: FloorTarget[] | null;
  currentTableId: string | null;
  isDineIn: boolean;
  pending: boolean;
  onMove: (tableId: string | null) => void;
}) {
  const areas: Array<{ name: string | null; tables: FloorTarget[] }> = [];
  for (const t of tables ?? []) {
    let group = areas.find((a) => a.name === t.area);
    if (!group) {
      group = { name: t.area, tables: [] };
      areas.push(group);
    }
    group.tables.push(t);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Change table</DialogTitle>
          <DialogDescription>
            {isDineIn ? "Pick a free table. The order, its KOTs and the bill move with it." : "Only dine-in orders sit at a table. Change the order type to dine-in first."}
          </DialogDescription>
        </DialogHeader>
        {tables === null ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            Loading tables…
          </div>
        ) : !isDineIn ? null : tables.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No tables are set up for this outlet yet.</p>
        ) : (
          <div className="-mx-1 min-h-0 flex-1 space-y-4 overflow-y-auto px-1">
            {areas.map((a) => (
              <div key={a.name ?? "none"}>
                {areas.length > 1 || a.name ? <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{a.name ?? "Other tables"}</h3> : null}
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {a.tables.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      disabled={pending || t.busyWith !== null || t.current}
                      onClick={() => onMove(t.id)}
                      className={cn(
                        "flex min-h-16 flex-col items-start justify-between rounded-xl border-2 p-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed",
                        t.current ? "border-navy bg-navy/5" : t.busyWith !== null ? "border-transparent bg-muted text-muted-foreground" : "border-dashed bg-background hover:border-navy/40",
                      )}
                    >
                      <span className="font-bold [overflow-wrap:anywhere]">{t.name}</span>
                      <span className="text-[11px]">{t.current ? "This order" : t.busyWith !== null ? `Busy · #${t.busyWith}` : `${t.seats} seats · Free`}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
        <DialogFooter>
          {currentTableId ? (
            <Button type="button" variant="outline" size="lg" disabled={pending} onClick={() => onMove(null)}>
              Take off the table
            </Button>
          ) : null}
          <Button type="button" variant="ghost" size="lg" disabled={pending} onClick={() => onOpenChange(false)}>
            Go back
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Merge ────────────────────────────────────────────────────────────────────

export function MergeDialog({
  open,
  onOpenChange,
  orders,
  thisTitle,
  pending,
  onMerge,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Null while loading. */
  orders: MergeTarget[] | null;
  thisTitle: string;
  pending: boolean;
  onMerge: (target: MergeTarget) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-lg">
        {/* A fresh choice every time the dialog opens. */}
        {open ? <MergeBody orders={orders} thisTitle={thisTitle} pending={pending} onCancel={() => onOpenChange(false)} onMerge={onMerge} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function MergeBody({
  orders,
  thisTitle,
  pending,
  onCancel,
  onMerge,
}: {
  orders: MergeTarget[] | null;
  thisTitle: string;
  pending: boolean;
  onCancel: () => void;
  onMerge: (target: MergeTarget) => void;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const target = orders?.find((o) => o.id === chosen) ?? null;

  return (
    <>
      <DialogHeader>
        <DialogTitle>Merge {thisTitle} into another order</DialogTitle>
        <DialogDescription>Every dish moves to the order you pick, and this order closes. Use it when tables join up.</DialogDescription>
      </DialogHeader>
      {orders === null ? (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground" role="status">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Loading orders…
        </div>
      ) : orders.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">There is no other running order to merge into.</p>
      ) : (
        <ul className="-mx-1 grid min-h-0 flex-1 gap-2 overflow-y-auto px-1" aria-label="Running orders">
          {orders.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                aria-pressed={chosen === o.id}
                disabled={pending}
                onClick={() => setChosen(o.id)}
                className={cn(
                  "flex min-h-14 w-full items-center gap-3 rounded-xl border px-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  chosen === o.id ? "border-navy bg-navy/5" : "bg-background hover:bg-muted",
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{o.title}</span>
                  <span className="tabular block text-xs text-muted-foreground">
                    #{o.order_no} · {o.item_count} {o.item_count === 1 ? "item" : "items"}
                  </span>
                </span>
                <span className="tabular text-sm font-medium">{formatPrice(o.total_paise)}</span>
                {chosen === o.id ? <Check className="size-5 text-navy" aria-hidden /> : null}
              </button>
            </li>
          ))}
        </ul>
      )}
      <DialogFooter>
        <Button type="button" variant="ghost" size="lg" disabled={pending} onClick={onCancel}>
          Go back
        </Button>
        <Button type="button" size="lg" disabled={!target || pending} onClick={() => target && onMerge(target)}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Merge aria-hidden />}
          {target ? `Merge into ${target.title}` : "Pick an order"}
        </Button>
      </DialogFooter>
    </>
  );
}

// ── Order details ────────────────────────────────────────────────────────────

const TYPE_ICONS: Record<OrderType, LucideIcon> = { dine_in: UtensilsCrossed, takeaway: ShoppingBag, delivery: Bike };
const TYPES: OrderType[] = ["dine_in", "takeaway", "delivery"];

type DetailsPatch = Omit<UpdateOrderInput, "order_id">;

export function DetailsDialog({
  order,
  open,
  onOpenChange,
  pending,
  onSave,
}: {
  order: OrderRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pending: boolean;
  /** Only the fields that changed. */
  onSave: (patch: DetailsPatch) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent className="flex max-h-[92dvh] flex-col sm:max-w-lg">
        {open ? <DetailsForm order={order} pending={pending} onCancel={() => onOpenChange(false)} onSave={onSave} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function DetailsForm({
  order,
  pending,
  onCancel,
  onSave,
}: {
  order: OrderRow;
  pending: boolean;
  onCancel: () => void;
  onSave: (patch: DetailsPatch) => void;
}) {
  const [type, setType] = useState<OrderType>(order.order_type);
  const [guests, setGuests] = useState(order.guests ? String(order.guests) : "");
  const [name, setName] = useState(order.customer_name ?? "");
  const [phone, setPhone] = useState(order.customer_phone ? formatMobile(order.customer_phone) : "");
  const [address, setAddress] = useState(order.delivery_address ?? "");
  const [note, setNote] = useState(order.note ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});

  function submit() {
    const patch: DetailsPatch = {};
    if (type !== order.order_type) patch.order_type = type;
    if (type === "dine_in" && (guests.trim() || null) !== (order.guests ? String(order.guests) : null)) patch.guests = guests.trim() || null;
    if ((name.trim() || null) !== order.customer_name) patch.customer_name = name.trim() || null;
    if ((phone.trim() ? phone.trim() : null) !== (order.customer_phone ? formatMobile(order.customer_phone) : null)) patch.customer_phone = phone.trim() || null;
    if (type === "delivery" && (address.trim() || null) !== order.delivery_address) patch.delivery_address = address.trim() || null;
    if ((note.trim() || null) !== order.note) patch.note = note.trim() || null;

    if (Object.keys(patch).length === 0) return onCancel();
    const parsed = updateOrderSchema.safeParse({ order_id: order.id, ...patch });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0] ?? "_form")] ??= issue.message;
      return setErrors(next);
    }
    setErrors({});
    onSave(patch);
  }

  const losesTable = order.table_id && type !== "dine_in";

  return (
    <form
      noValidate
      className="flex min-h-0 flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>Order details</DialogTitle>
        <DialogDescription>Guests, the guest&apos;s name and number, and a note for the whole order.</DialogDescription>
      </DialogHeader>
      <div className="-mx-1 grid min-h-0 flex-1 gap-4 overflow-y-auto px-1">
        <div role="radiogroup" aria-label="Order type" className="grid grid-cols-3 gap-2">
          {TYPES.map((t) => {
            const Icon = TYPE_ICONS[t];
            return (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={type === t}
                onClick={() => setType(t)}
                className={cn(
                  "flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl border text-sm font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  type === t ? "border-navy bg-navy text-white" : "bg-background hover:bg-muted",
                )}
              >
                <Icon className="size-4" aria-hidden />
                {ORDER_TYPE[t].label}
              </button>
            );
          })}
        </div>
        {losesTable ? (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <ArrowRightLeft className="mr-1 inline size-4" aria-hidden />
            The table will be freed, and any service charge is removed.
          </p>
        ) : null}
        {type === "dine_in" ? (
          <Field label="Guests" htmlFor="details-guests" error={errors.guests}>
            <Input id="details-guests" inputMode="numeric" maxLength={2} value={guests} onChange={(e) => setGuests(e.target.value.replace(/\D/g, ""))} className="h-11 w-28 text-base" />
          </Field>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Guest mobile" htmlFor="details-phone" error={errors.customer_phone}>
            <Input id="details-phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="h-11 text-base" />
          </Field>
          <Field label="Guest name" htmlFor="details-name" error={errors.customer_name}>
            <Input id="details-name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className="h-11 text-base" />
          </Field>
        </div>
        {type === "delivery" ? (
          <Field label="Delivery address" htmlFor="details-address" error={errors.delivery_address}>
            <Textarea id="details-address" rows={3} maxLength={400} value={address} onChange={(e) => setAddress(e.target.value)} />
          </Field>
        ) : null}
        <Field label="Note for the order" htmlFor="details-note" error={errors.note} hint="Printed on every KOT.">
          <Textarea id="details-note" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {errors._form ? <p className="text-sm text-destructive">{errors._form}</p> : null}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" size="lg" disabled={pending} onClick={onCancel}>
          Go back
        </Button>
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}
