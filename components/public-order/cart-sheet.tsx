"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Loader2, ShoppingBag } from "lucide-react";
import { VegMark } from "@/components/restaurant/veg-mark";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { newClientUuid } from "@/lib/pos/uuid";
import { menuPrice, serviceChargeNote, tableLabel } from "@/lib/public-menu/format";
import { placePublicOrderAction } from "@/lib/public-order/actions";
import { GUEST_STORAGE_KEY, parseStoredGuest, toOrderItems, type ResolvedCart, type StoredGuest } from "@/lib/public-order/cart";
import { isStaleMenuError } from "@/lib/public-order/rules";
import { GUEST_NAME_MAX, MAX_DISH_QUANTITY, ORDER_NOTE_MAX, placeOrderSchema } from "@/lib/public-order/schema";
import type { OrderingMode, PlacedOrder } from "@/lib/public-order/types";
import type { QrOrdering } from "@/lib/restaurant/types";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { QuantityStepper } from "./quantity-stepper";
import { readStored } from "./use-device-storage";

type Mode = Exclude<OrderingMode, { kind: "off" }>;

const PROBLEM_TEXT = {
  sold_out: "Sold out today. Please remove it.",
  changed: "The add-ons for this dish changed. Remove it and add it again.",
} as const;

/**
 * The guest's cart as a bottom sheet: dishes with − / + steppers, the guest's details and
 * consent, a note, and "Place order". One request id per checkout, so a second tap or a
 * retry after a lost reply never places the order twice.
 */
export function CartSheet({
  open,
  onOpenChange,
  slug,
  mode,
  qrOrdering,
  cart,
  chargesGst,
  serviceChargePercent,
  onQuantity,
  onPlaced,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slug: string;
  mode: Mode;
  qrOrdering: QrOrdering;
  cart: ResolvedCart;
  chargesGst: boolean;
  serviceChargePercent: number;
  onQuantity: (key: string, quantity: number) => void;
  onPlaced: (order: PlacedOrder, guest: StoredGuest) => void;
}) {
  const where = mode.kind === "table" ? tableLabel(mode.tableName) : "Takeaway";
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto flex max-h-[92dvh] w-full max-w-2xl flex-col gap-0 rounded-t-2xl p-0">
        <SheetHeader className="shrink-0 border-b px-4 pt-4 pb-3 pr-12 text-left">
          <SheetTitle className="text-lg">Your order</SheetTitle>
          <SheetDescription>
            {where}
            {cart.count > 0 ? ` · ${cart.count === 1 ? "1 dish" : `${cart.count} dishes`}` : ""}
          </SheetDescription>
        </SheetHeader>
        <Checkout
          slug={slug}
          mode={mode}
          qrOrdering={qrOrdering}
          cart={cart}
          chargesGst={chargesGst}
          serviceChargePercent={serviceChargePercent}
          onQuantity={onQuantity}
          onPlaced={onPlaced}
          onClose={() => onOpenChange(false)}
        />
      </SheetContent>
    </Sheet>
  );
}

function Checkout({
  slug,
  mode,
  qrOrdering,
  cart,
  chargesGst,
  serviceChargePercent,
  onQuantity,
  onPlaced,
  onClose,
}: {
  slug: string;
  mode: Mode;
  qrOrdering: QrOrdering;
  cart: ResolvedCart;
  chargesGst: boolean;
  serviceChargePercent: number;
  onQuantity: (key: string, quantity: number) => void;
  onPlaced: (order: PlacedOrder, guest: StoredGuest) => void;
  onClose: () => void;
}) {
  // The sheet's content only mounts on the phone, after a tap: reading storage here is safe.
  const [saved] = useState<StoredGuest>(() => parseStoredGuest(readStored(GUEST_STORAGE_KEY)));
  const [name, setName] = useState(saved.name);
  const [phone, setPhone] = useState(saved.phone);
  const [whatsapp, setWhatsapp] = useState(false);
  const [offers, setOffers] = useState(false);
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  // One request id per checkout, made when the sheet opens: a double tap, or a retry after a
  // lost reply, sends the same id and the database returns the order it already placed.
  const [requestId] = useState(newClientUuid);
  const [placed, setPlaced] = useState(false);
  const { run, pending } = useAction();
  const router = useRouter();

  const table = mode.kind === "table";
  const phoneRequired = !table;
  const busy = pending || placed;
  const service = table ? serviceChargeNote(serviceChargePercent) : null;

  // The cart is cleared as soon as the order is in; say so while the order page opens.
  if (placed) {
    return (
      <div role="status" className="flex flex-col items-center px-4 py-10 text-center">
        <Loader2 className="size-8 animate-spin text-navy motion-reduce:animate-none" aria-hidden />
        <p className="mt-4 font-semibold">Order placed</p>
        <p className="mt-1 text-sm text-muted-foreground">Opening your order…</p>
      </div>
    );
  }

  if (cart.lines.length === 0) {
    return (
      <div className="flex flex-col items-center px-4 py-10 text-center">
        <div className="flex size-14 items-center justify-center rounded-full bg-muted">
          <ShoppingBag className="size-7 text-muted-foreground" aria-hidden />
        </div>
        <p className="mt-4 font-semibold">Your cart is empty</p>
        <p className="mt-1 text-sm text-muted-foreground">Tap Add on any dish to start your order.</p>
        <Button size="lg" variant="outline" className="mt-6" onClick={onClose}>
          See the menu
        </Button>
      </div>
    );
  }

  function submit() {
    if (busy) return;
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = "Please enter your name";
    // Consent is kept against a mobile number: without one, neither box can be honoured.
    if ((phoneRequired || whatsapp || offers) && !phone.trim()) {
      next.phone = phoneRequired
        ? "Enter your mobile number, so we can reach you about your order"
        : whatsapp
          ? "Add your mobile number to get the bill on WhatsApp"
          : "Add your mobile number to get offers on WhatsApp";
    }
    if (cart.problems > 0) next.cart = "Remove the dishes marked in red first.";
    const payload = {
      client_uuid: requestId,
      slug,
      table_token: mode.kind === "table" ? mode.tableToken : null,
      items: toOrderItems(cart),
      guest: { name, phone: phone.trim() || null, whatsapp_opt_in: whatsapp && !!phone.trim(), marketing_opt_in: offers && !!phone.trim() },
      note,
    };
    const parsed = placeOrderSchema.safeParse(payload);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] === "guest" ? String(issue.path[1]) : issue.path[0] === "note" ? "note" : "cart";
        next[key] ??= issue.message;
      }
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    run(() => placePublicOrderAction(payload), {
      onSuccess: (order) => {
        setPlaced(true);
        onPlaced(order, { name: name.trim(), phone: phone.trim() });
      },
      // A dish sold out or changed since the menu loaded: fetch the menu again, so the cart
      // marks the line the guest has to remove.
      onError: (_message, fieldErrors) => {
        if (isStaleMenuError(fieldErrors)) router.refresh();
      },
    });
  }

  return (
    <form
      noValidate
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <ul className="divide-y px-4">
          {cart.lines.map((l) => (
            <li key={l.key} className="flex gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex items-start gap-2 font-medium">
                  {l.dish.food_type ? <VegMark type={l.dish.food_type} className="mt-1" /> : null}
                  <span className={cn("min-w-0", l.problem && "text-muted-foreground line-through")}>{l.label}</span>
                </p>
                {l.addOns.length > 0 ? <p className="mt-0.5 text-sm text-muted-foreground">{l.addOns.join(", ")}</p> : null}
                {l.line.note ? <p className="mt-0.5 text-sm text-muted-foreground italic">“{l.line.note}”</p> : null}
                {l.problem ? (
                  <p className="mt-1 flex items-center gap-1 text-sm font-medium text-destructive">
                    <AlertCircle className="size-4 shrink-0" aria-hidden />
                    {PROBLEM_TEXT[l.problem]}
                  </p>
                ) : (
                  <p className="tabular mt-1 text-sm font-semibold">
                    {menuPrice(l.linePaise)}
                    {l.addsGst ? <span className="ml-1 text-xs font-normal text-muted-foreground">+ GST</span> : null}
                  </p>
                )}
              </div>
              <QuantityStepper
                value={l.line.quantity}
                min={0}
                max={l.problem ? l.line.quantity : MAX_DISH_QUANTITY}
                onChange={(q) => onQuantity(l.key, q)}
                label={l.label}
                disabled={busy}
              />
            </li>
          ))}
        </ul>

        <div className="mx-4 rounded-xl bg-muted/60 p-3 text-sm">
          <p className="flex items-baseline justify-between gap-3 font-semibold">
            <span>Item total</span>
            <span className="tabular text-base">{menuPrice(cart.totalPaise)}</span>
          </p>
          <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
            {cart.addsGst && chargesGst ? <li>GST is added on the bill for prices marked + GST.</li> : null}
            {service ? <li>{service}</li> : null}
            <li>{table ? "You pay at the end, by UPI or at the counter." : "Pay by UPI once the staff confirm, or when you collect."}</li>
          </ul>
        </div>

        <div className="space-y-4 px-4 pt-5 pb-4">
          <div className="grid gap-1.5">
            <label htmlFor="guest-name" className="text-sm font-semibold">
              Your name
            </label>
            <Input
              id="guest-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={GUEST_NAME_MAX}
              autoComplete="name"
              enterKeyHint="next"
              aria-invalid={!!errors.name}
              aria-describedby={errors.name ? "guest-name-error" : undefined}
              className="h-12 text-base"
            />
            {errors.name ? (
              <p id="guest-name-error" className="text-sm text-destructive">
                {errors.name}
              </p>
            ) : null}
          </div>

          <div className="grid gap-1.5">
            <label htmlFor="guest-phone" className="text-sm font-semibold">
              Mobile number{" "}
              {phoneRequired ? null : <span className="font-normal text-muted-foreground">(optional)</span>}
            </label>
            <div className="flex items-center rounded-lg border bg-background focus-within:ring-3 focus-within:ring-ring/50">
              <span className="pl-3 text-base text-muted-foreground">+91</span>
              <Input
                id="guest-phone"
                type="tel"
                inputMode="numeric"
                autoComplete="tel-national"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                maxLength={16}
                placeholder="98765 43210"
                aria-invalid={!!errors.phone}
                aria-describedby={errors.phone ? "guest-phone-error" : "guest-phone-hint"}
                className="h-12 border-0 text-base shadow-none focus-visible:ring-0"
              />
            </div>
            {errors.phone ? (
              <p id="guest-phone-error" className="text-sm text-destructive">
                {errors.phone}
              </p>
            ) : (
              <p id="guest-phone-hint" className="text-xs text-muted-foreground">
                {phoneRequired ? "We call you only about this order." : "Only needed for your bill or offers on WhatsApp."}
              </p>
            )}
          </div>

          <div className="space-y-1">
            <ConsentBox id="consent-whatsapp" checked={whatsapp} onChange={setWhatsapp} label="Send my bill on WhatsApp" />
            <ConsentBox id="consent-offers" checked={offers} onChange={setOffers} label="Send me offers on WhatsApp" />
          </div>

          <div className="grid gap-1.5">
            <label htmlFor="order-note" className="text-sm font-semibold">
              Anything we should know? <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <Textarea
              id="order-note"
              rows={2}
              maxLength={ORDER_NOTE_MAX}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={table ? "e.g. Bring the kids' food first" : "e.g. I will collect at 1:30 pm"}
              className="text-base"
            />
          </div>
        </div>
      </div>

      <div className="shrink-0 border-t bg-background p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {errors.cart ? (
          <p role="alert" className="mb-2 text-sm font-medium text-destructive">
            {errors.cart}
          </p>
        ) : null}
        <Button type="submit" size="lg" variant="brand" className="h-14 w-full text-base" disabled={busy || cart.count === 0}>
          {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {busy ? "Placing your order…" : `Place order · ${menuPrice(cart.totalPaise)}`}
        </Button>
        <p className="mt-2 text-center text-xs text-muted-foreground">
          {table && qrOrdering === "auto" ? "Your order goes straight to the kitchen." : "The staff confirm your order first."}
        </p>
      </div>
    </form>
  );
}

function ConsentBox({ id, checked, onChange, label }: { id: string; checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label htmlFor={id} className="-mx-2 flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-muted/60">
      <Checkbox id={id} checked={checked} onCheckedChange={(v) => onChange(v === true)} className="size-5" />
      <span className="text-sm">{label}</span>
    </label>
  );
}
