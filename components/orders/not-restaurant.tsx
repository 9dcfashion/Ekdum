"use client";

import Link from "next/link";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Settings, UtensilsCrossed } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/actions";

/**
 * Shown on /app/orders when the active outlet is a shop. Offers the way into
 * restaurant mode, or a switch to an outlet that already is a restaurant.
 */
export function NotRestaurant({
  outletName,
  restaurantOutlets,
  canManageSettings,
  switchOutlet,
}: {
  outletName: string | null;
  restaurantOutlets: Array<{ id: string; name: string }>;
  canManageSettings: boolean;
  switchOutlet: (outletId: string) => Promise<ActionResult>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function switchTo(id: string) {
    startTransition(async () => {
      try {
        const result = await switchOutlet(id);
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        router.refresh();
      } catch {
        toast.error("Could not reach the server. Check your connection and try again.");
      }
    });
  }

  return (
    <div className="flex min-h-full items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border bg-card p-6 text-center shadow-sm">
        <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full bg-saffron/15">
          <UtensilsCrossed className="size-7 text-[#b85f00]" aria-hidden />
        </div>
        <h1 className="text-xl font-bold">Orders are for restaurant outlets</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {outletName ? `${outletName} is set up as a shop.` : "This outlet is set up as a shop."} Turn on restaurant mode to take table, counter
          and takeaway orders and send them to the kitchen.
        </p>

        {restaurantOutlets.length > 0 ? (
          <div className="mt-5 grid gap-2">
            {restaurantOutlets.map((o) => (
              <Button key={o.id} size="lg" variant="brand" disabled={pending} onClick={() => switchTo(o.id)}>
                Switch to {o.name}
              </Button>
            ))}
          </div>
        ) : null}

        <div className="mt-3 grid gap-2">
          {canManageSettings ? (
            <Button asChild size="lg" variant={restaurantOutlets.length > 0 ? "outline" : "brand"}>
              <Link href="/app/settings/restaurant">
                <Settings aria-hidden />
                Open restaurant settings
              </Link>
            </Button>
          ) : (
            <p className="text-sm text-muted-foreground">Ask the owner to turn on restaurant mode for this outlet.</p>
          )}
          <Button asChild size="lg" variant="ghost">
            <Link href="/app">Back to app</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
