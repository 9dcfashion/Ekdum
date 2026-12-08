"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, ReceiptText, ShoppingBag } from "lucide-react";
import { toast } from "sonner";
import { MenuBrowser } from "@/components/public-menu/menu-browser";
import { menuPrice } from "@/lib/public-menu/format";
import type { PublicAddOnGroup, PublicDish, PublicMenuCategory } from "@/lib/public-menu/types";
import {
  addLine,
  buildMenuIndex,
  cartStorageKey,
  GUEST_STORAGE_KEY,
  groupsOfDish,
  lastOrderStorageKey,
  parseStoredCart,
  parseStoredOrder,
  quantitiesByDish,
  resolveCart,
  serializeCart,
  setLineQuantity,
  type CartLine,
  type StoredGuest,
} from "@/lib/public-order/cart";
import { MAX_ORDER_LINES } from "@/lib/public-order/schema";
import type { OrderingMode, PlacedOrder } from "@/lib/public-order/types";
import type { QrOrdering } from "@/lib/restaurant/types";
import { useAppRouter } from "@/lib/use-app-router";
import { CartSheet } from "./cart-sheet";
import { DishDialog } from "./dish-dialog";
import { useFreshStoredValue, useStoredValue, writeStored } from "./use-device-storage";

const isFreshOrder = (raw: string, now: number) => parseStoredOrder(raw, now) !== null;

/**
 * The public menu with a cart: tap a plain dish to add it, or choose its size and
 * add-ons in a dialog; a bar at the bottom shows the cart, and the cart sheet places
 * the order. The cart is kept on the phone per menu and table.
 */
export function OrderingMenu({
  slug,
  mode,
  qrOrdering,
  categories,
  addOnGroups,
  chargesGst,
  serviceChargePercent,
}: {
  slug: string;
  mode: Exclude<OrderingMode, { kind: "off" }>;
  qrOrdering: QrOrdering;
  categories: PublicMenuCategory[];
  addOnGroups: PublicAddOnGroup[];
  chargesGst: boolean;
  serviceChargePercent: number;
}) {
  const router = useAppRouter();
  const tableToken = mode.kind === "table" ? mode.tableToken : null;
  const cartKey = cartStorageKey(slug, tableToken);
  const orderKey = lastOrderStorageKey(slug, tableToken);
  const lines = parseStoredCart(useStoredValue(cartKey));
  const lastOrder = parseStoredOrder(useFreshStoredValue(orderKey, isFreshOrder));
  const [picking, setPicking] = useState<PublicDish | null>(null);
  const [cartOpen, setCartOpen] = useState(false);

  const index = buildMenuIndex(categories, addOnGroups);
  const cart = resolveCart(lines, index, chargesGst);
  const quantities = quantitiesByDish(lines);

  function save(next: CartLine[]) {
    writeStored(cartKey, next.length > 0 ? serializeCart(next) : null);
  }

  function add(line: CartLine): boolean {
    const result = addLine(lines, line);
    if (!result.ok) {
      toast.error(`You can order up to ${MAX_ORDER_LINES} different dishes at a time. Place this order first, then order more.`);
      return false;
    }
    save(result.lines);
    return true;
  }

  function pick(dish: PublicDish) {
    if (dish.sold_out) return;
    // A plain dish goes straight in; sizes and add-ons need a choice first.
    if (!dish.has_sizes && groupsOfDish(dish, index).length === 0) {
      add({ product_id: dish.id, dish_id: dish.id, quantity: 1, modifier_ids: [], note: null });
      return;
    }
    setPicking(dish);
  }

  function placed(order: PlacedOrder, guest: StoredGuest) {
    writeStored(cartKey, null);
    writeStored(orderKey, JSON.stringify({ token: order.token, orderNo: order.orderNo, at: Date.now() }));
    writeStored(GUEST_STORAGE_KEY, JSON.stringify(guest));
    router.push(`/o/${order.token}`);
  }

  return (
    <>
      <div className="mx-auto w-full max-w-4xl px-4 pb-3">
        {lastOrder ? (
          <Link
            href={`/o/${lastOrder.token}`}
            prefetch={false}
            className="flex min-h-12 items-center gap-3 rounded-xl border border-navy/20 bg-navy/5 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <ReceiptText className="size-5 shrink-0 text-navy" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="font-semibold">Your order #{lastOrder.orderNo}</span>
              <span className="text-muted-foreground"> · see how it is going</span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        ) : (
          <p className="text-sm text-muted-foreground">
            {mode.kind === "table"
              ? "Order from your phone: add dishes, then place your order. You pay at the end."
              : "Order for takeaway: add dishes, place your order, and collect it when it is ready."}
          </p>
        )}
      </div>

      <MenuBrowser categories={categories} addOnGroups={addOnGroups} chargesGst={chargesGst} onAdd={pick} quantities={quantities} />

      <DishDialog
        dish={picking}
        groups={picking ? groupsOfDish(picking, index) : []}
        chargesGst={chargesGst}
        onOpenChange={(open) => {
          if (!open) setPicking(null);
        }}
        onAdd={add}
      />

      {cart.lines.length > 0 ? (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur supports-[backdrop-filter]:bg-background/85">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="mx-auto flex h-14 w-full max-w-2xl items-center gap-3 rounded-2xl bg-navy px-4 text-left text-white shadow-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.99] motion-reduce:transition-none"
          >
            <ShoppingBag className="size-5 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1 truncate font-semibold">
              <span className="tabular">{cart.count === 1 ? "1 item" : `${cart.count} items`}</span>
              <span className="mx-1.5 opacity-60">·</span>
              <span className="tabular">{menuPrice(cart.totalPaise)}</span>
              {cart.addsGst ? <span className="ml-1 text-xs font-normal opacity-75">+ GST</span> : null}
              {cart.problems > 0 ? <span className="ml-2 text-xs font-normal text-saffron">· check your cart</span> : null}
            </span>
            <span className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl bg-saffron px-3 text-sm font-bold text-navy">
              View cart
              <ChevronRight className="size-4" aria-hidden />
            </span>
          </button>
        </div>
      ) : null}

      <CartSheet
        open={cartOpen}
        onOpenChange={setCartOpen}
        slug={slug}
        mode={mode}
        qrOrdering={qrOrdering}
        cart={cart}
        chargesGst={chargesGst}
        serviceChargePercent={serviceChargePercent}
        onQuantity={(key, quantity) => save(setLineQuantity(lines, key, quantity))}
        onPlaced={placed}
      />
    </>
  );
}
