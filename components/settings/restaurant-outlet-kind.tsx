"use client";

import { useState } from "react";
import { Check, Store, UtensilsCrossed, type LucideIcon } from "lucide-react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { SubmitButton } from "@/components/shared/submit-button";
import { useAction } from "@/lib/use-action";
import { useAppRouter as useRouter } from "@/lib/use-app-router";
import { cn } from "@/lib/utils";
import { setOutletKindAction } from "@/app/app/(shell)/settings/restaurant/actions";

type Kind = "shop" | "restaurant";

const OPTIONS: Array<{ kind: Kind; title: string; hint: string; icon: LucideIcon }> = [
  { kind: "shop", title: "Shop", hint: "Quick billing at the POS", icon: Store },
  { kind: "restaurant", title: "Restaurant or café", hint: "Orders, kitchen tickets, tables and a QR menu", icon: UtensilsCrossed },
];

/**
 * Shop / Restaurant or café for one outlet. This is how an existing shop turns on
 * restaurant mode. Asks before switching, because the app's menus change.
 */
export function RestaurantOutletKind({
  outletId,
  outletName,
  kind,
  isActiveOutlet,
}: {
  outletId: string;
  outletName: string;
  kind: Kind;
  /** The outlet the user is working in now (its menus change straight away). */
  isActiveOutlet: boolean;
}) {
  const router = useRouter();
  const { run, pending } = useAction();
  const [target, setTarget] = useState<Kind | null>(null);

  function confirm() {
    if (!target) return;
    run(() => setOutletKindAction({ outlet_id: outletId, kind: target }), {
      success: (r) => {
        const done = target === "restaurant" ? `${outletName} is now a restaurant.` : `${outletName} is a shop again.`;
        const station = target === "restaurant" && r.stationCreated ? " A “Kitchen” station was added for kitchen tickets." : "";
        const where = isActiveOutlet ? "" : ` Switch to ${outletName} at the top of the screen to work there.`;
        return `${done}${station}${where}`;
      },
      onSuccess: () => {
        setTarget(null);
        router.refresh();
      },
      onError: () => setTarget(null),
    });
  }

  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">What is this outlet?</legend>
      <div role="radiogroup" aria-label="Outlet type" className="grid gap-2 sm:grid-cols-2">
        {OPTIONS.map((option) => {
          const selected = option.kind === kind;
          const Icon = option.icon;
          return (
            <button
              key={option.kind}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={pending}
              onClick={() => (selected ? undefined : setTarget(option.kind))}
              className={cn(
                "flex min-h-14 items-center gap-3 rounded-xl border p-3 text-left transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                selected ? "border-navy bg-navy/5" : "bg-background hover:bg-muted",
              )}
            >
              <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", selected ? "bg-navy text-white" : "bg-muted text-muted-foreground")}>
                <Icon className="size-4.5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{option.title}</span>
                <span className="block text-xs text-muted-foreground">{option.hint}</span>
              </span>
              {selected ? <Check className="size-4 shrink-0 text-navy" aria-hidden /> : null}
            </button>
          );
        })}
      </div>

      <AlertDialog open={target !== null} onOpenChange={(open) => !open && !pending && setTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {target === "restaurant" ? `Make ${outletName} a restaurant or café?` : `Switch ${outletName} back to a shop?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {target === "restaurant"
                ? "Staff working at this outlet get Orders, Kitchen, Menu and Tables, and the main button becomes “New order”. Bills, GST and bill numbers stay the same. You can switch back at any time."
                : "The order, kitchen and table screens are hidden for this outlet and the main button goes back to “New bill”. Your online menu and table QR codes stop working until you switch back. Your menu, tables and past orders are kept."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <SubmitButton type="button" pending={pending} onClick={confirm}>
              {target === "restaurant" ? "Make it a restaurant" : "Switch to shop"}
            </SubmitButton>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </fieldset>
  );
}
