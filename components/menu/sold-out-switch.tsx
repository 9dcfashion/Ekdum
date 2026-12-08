"use client";

import { Loader2 } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { setSoldOutAction } from "@/lib/restaurant/actions";
import { useAction } from "@/lib/use-action";
import { useAppRouter as useRouter } from "@/lib/use-app-router";
import { cn } from "@/lib/utils";

/**
 * "Available today" switch on a menu row. Off = sold out for today (IST); it
 * comes back on by itself tomorrow. A dish with sizes takes all its sizes with it.
 */
export function SoldOutSwitch({
  productId,
  name,
  soldOut,
  partly = false,
  className,
}: {
  productId: string;
  name: string;
  soldOut: boolean;
  /** Some sizes (not all) are sold out. */
  partly?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const { run, pending } = useAction();
  const id = `sold-out-${productId}`;

  function toggle(available: boolean) {
    run(() => setSoldOutAction({ product_ids: [productId], sold_out: !available }), {
      success: available ? `${name} is available again` : `${name} is sold out for today`,
      onSuccess: () => router.refresh(),
    });
  }

  return (
    <div className={cn("flex min-h-11 items-center gap-2", className)}>
      <label htmlFor={id} className="text-right text-xs leading-tight">
        <span className={cn("block font-medium", soldOut ? "text-destructive" : "text-success")}>
          {soldOut ? "Sold out" : "Available"}
        </span>
        {partly && !soldOut ? <span className="block text-muted-foreground">Some sizes out</span> : null}
      </label>
      {pending ? <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden /> : null}
      <Switch
        id={id}
        checked={!soldOut}
        disabled={pending}
        onCheckedChange={toggle}
        aria-label={soldOut ? `${name} is sold out today. Switch on when it is available again.` : `${name} is available. Switch off when it runs out today.`}
      />
    </div>
  );
}
