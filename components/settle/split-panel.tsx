"use client";

import { Check, Lock, Plus, Undo2 } from "lucide-react";
import { VegMark } from "@/components/restaurant/veg-mark";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { lineGross } from "@/lib/gst";
import { formatINR, formatQty } from "@/lib/money";
import { setItemBillAction } from "@/lib/restaurant/actions";
import { isBillableItem } from "@/lib/restaurant/bill";
import { itemDisplayName } from "@/lib/restaurant/labels";
import { billTargets, itemIdsToMove, mergeBackPlan, nextBillNo, paidBillNos, type BillLink, type SplitBill } from "@/lib/settle/split";
import type { FoodType } from "@/lib/types/db";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import type { SettleItem } from "./types";

/** What the dish costs with its priced add-ons (before the order discount). */
function itemValue(item: SettleItem): number {
  const qty = String(item.quantity);
  return item.modifiers.reduce((sum, m) => sum + (m.price_paise > 0 ? lineGross(qty, m.price_paise) : 0), lineGross(qty, item.unit_price_paise));
}

/**
 * Split by item: every dish has the bill numbers as buttons; tapping one moves
 * the dish to that bill. Dishes on a paid bill stay where they are.
 */
export function SplitPanel({
  items,
  links,
  bills,
  foodTypes,
  onDone,
}: {
  items: readonly SettleItem[];
  links: readonly BillLink[];
  bills: readonly SplitBill[];
  foodTypes: Record<string, FoodType | null>;
  onDone: () => void;
}) {
  const { run, pending } = useAction();
  const paid = paidBillNos(links);
  const targets = billTargets(items, links);
  const newBill = nextBillNo(items, links);
  const undo = mergeBackPlan(items, links);
  const byId = new Map(items.map((i) => [i.id, i]));

  function move(itemId: string, billNo: number) {
    const ids = itemIdsToMove(items, [itemId], billNo, links);
    if (ids.length === 0) return;
    run(() => setItemBillAction({ item_ids: ids, bill_no: billNo }), {
      success: billNo === newBill ? `Moved to a new bill, Bill ${billNo}` : undefined,
    });
  }

  function mergeBack() {
    if (!undo) return;
    run(() => setItemBillAction({ item_ids: undo.itemIds, bill_no: undo.target }), { success: "Back on one bill" });
  }

  return (
    <section className="grid gap-3" aria-label="Split the bill">
      <div className="rounded-xl border border-dashed bg-card px-4 py-3 text-sm">
        <p className="font-medium">Split by dish</p>
        <p className="text-muted-foreground">
          Tap a bill number under a dish to move it there. Each guest then pays their own bill. A dish with quantity 2 or more moves as one line.
        </p>
      </div>

      {bills.map((b) => (
        <div key={b.billNo} className={cn("overflow-hidden rounded-xl border bg-card", b.paid && "opacity-80")}>
          <div className="flex items-center justify-between gap-2 border-b bg-muted/40 px-4 py-2.5">
            <p className="font-semibold">Bill {b.billNo}</p>
            <div className="flex items-center gap-2">
              {b.paid ? <StatusBadge label="Paid" tone="green" /> : null}
              <span className="tabular font-semibold">{formatINR(b.bill.totals.totalPaise)}</span>
            </div>
          </div>
          <ul className="divide-y">
            {b.itemIds.map((id) => {
              const item = byId.get(id);
              if (!item || !isBillableItem(item)) return null;
              const locked = paid.has(item.bill_no);
              return (
                <li key={id} className="grid gap-2 px-4 py-3">
                  <div className="flex items-start gap-2.5">
                    <span className="mt-1 flex w-4 shrink-0 justify-center">
                      <VegMark type={item.product_id ? foodTypes[item.product_id] : null} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="leading-snug font-medium">{itemDisplayName(item)}</p>
                      <p className="tabular text-xs text-muted-foreground">Qty {formatQty(item.quantity)}</p>
                    </div>
                    <span className="tabular shrink-0 text-sm font-medium">{item.is_comp ? "Free" : formatINR(itemValue(item))}</span>
                  </div>
                  {locked ? (
                    <p className="flex items-center gap-1.5 pl-6.5 text-xs text-muted-foreground">
                      <Lock className="size-3.5" aria-hidden /> On a paid bill
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5 pl-6.5" role="group" aria-label={`Bill for ${itemDisplayName(item)}`}>
                      {targets.map((n) => {
                        const current = item.bill_no === n;
                        const isNew = n === newBill;
                        return (
                          <Button
                            key={n}
                            type="button"
                            size="sm"
                            variant={current ? "default" : "outline"}
                            aria-pressed={current}
                            disabled={pending}
                            className={cn("h-11 min-w-11 px-3", isNew && "border-dashed")}
                            onClick={() => move(id, n)}
                          >
                            {current ? <Check aria-hidden /> : isNew ? <Plus aria-hidden /> : null}
                            {isNew ? `Bill ${n}` : n}
                          </Button>
                        );
                      })}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}

      <div className="flex flex-wrap items-center justify-between gap-2">
        {undo ? (
          <Button type="button" variant="outline" className="h-11" disabled={pending} onClick={mergeBack}>
            <Undo2 aria-hidden /> Put back on one bill
          </Button>
        ) : (
          <span />
        )}
        <Button type="button" className="h-11 min-w-32" onClick={onDone} disabled={pending}>
          Done splitting
        </Button>
      </div>
    </section>
  );
}
