"use client";

import { useRef, useState } from "react";
import { Loader2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { openOrderAction } from "@/lib/restaurant/actions";
import { newClientUuid } from "@/lib/pos/uuid";
import { useAppRouter } from "@/lib/use-app-router";
import { cn } from "@/lib/utils";
import { useOrderAction } from "./use-order-action";

const QUICK_GUESTS = [1, 2, 3, 4, 5, 6, 7, 8];

/**
 * Tap a free table on the board: pick the number of guests (one tap) and the
 * table's order opens. A captain's order, so the database records who serves it.
 */
export function OpenTableDialog({
  table,
  outletId,
  onOpenChange,
  disabled,
}: {
  table: { id: string; name: string; seats: number } | null;
  outletId: string;
  onOpenChange: (open: boolean) => void;
  disabled: boolean;
}) {
  return (
    <Dialog open={table !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {table ? <OpenTableForm key={table.id} table={table} outletId={outletId} disabled={disabled} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function OpenTableForm({ table, outletId, disabled }: { table: { id: string; name: string; seats: number }; outletId: string; disabled: boolean }) {
  const router = useAppRouter();
  const { run, pending } = useOrderAction();
  const [other, setOther] = useState("");
  const [chosen, setChosen] = useState<number | null>(null);
  // One request id per table opening: a double tap or a retry opens the same order.
  const requestId = useRef<string | null>(null);

  function open(guests: number | null) {
    if (pending || disabled) return;
    setChosen(guests);
    requestId.current ??= newClientUuid();
    run(
      () =>
        openOrderAction({
          client_uuid: requestId.current,
          outlet_id: outletId,
          order_type: "dine_in",
          channel: "captain",
          table_id: table.id,
          guests,
        }),
      // The request id is kept after a failure: if the order was opened but the reply got lost, a retry returns it.
      { onSuccess: (order) => router.push(`/app/orders/${order.id}`) },
    );
  }

  const otherNumber = Number(other);
  const otherValid = Number.isInteger(otherNumber) && otherNumber >= 1 && otherNumber <= 99;
  const tableLabel = /^table\b/i.test(table.name) ? table.name : `Table ${table.name}`;

  return (
    <div className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{tableLabel}</DialogTitle>
        <DialogDescription>
          {table.seats} {table.seats === 1 ? "seat" : "seats"}. How many guests?
        </DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-4 gap-2" role="group" aria-label="Number of guests">
        {QUICK_GUESTS.map((n) => (
          <button
            key={n}
            type="button"
            disabled={pending || disabled}
            onClick={() => open(n)}
            className={cn(
              "tabular flex h-14 items-center justify-center rounded-xl border text-xl font-semibold outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60",
              n === table.seats ? "border-navy/40 bg-navy/5" : "bg-background hover:bg-muted",
              pending && chosen === n && "border-navy bg-navy text-white",
            )}
          >
            {pending && chosen === n ? <Loader2 className="size-5 animate-spin" aria-hidden /> : n}
          </button>
        ))}
      </div>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (otherValid) open(otherNumber);
        }}
      >
        <Users className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        <Input
          aria-label="Other number of guests"
          inputMode="numeric"
          placeholder="More guests"
          value={other}
          maxLength={2}
          onChange={(e) => setOther(e.target.value.replace(/\D/g, ""))}
          className="h-11 flex-1 text-base"
        />
        <Button type="submit" size="lg" disabled={!otherValid || pending || disabled}>
          Open
        </Button>
      </form>
      <Button type="button" variant="ghost" size="lg" disabled={pending || disabled} onClick={() => open(null)}>
        {pending && chosen === null ? <Loader2 className="animate-spin" aria-hidden /> : null}
        Open without guest count
      </Button>
    </div>
  );
}
