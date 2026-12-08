"use client";

import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Store } from "lucide-react";
import { toast } from "sonner";
import { switchOutletAction } from "@/app/app/actions";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";

/**
 * Shown by the kitchen and pickup screens when the active outlet is a shop (or
 * there is none): they only make sense for a café or restaurant outlet.
 */
export function NotRestaurantScreen({
  screen,
  outletName,
  restaurantOutlets,
}: {
  screen: string;
  outletName: string | null;
  /** Restaurant outlets this user can open instead. */
  restaurantOutlets: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function open(id: string) {
    startTransition(async () => {
      try {
        const result = await switchOutletAction(id);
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

  const description = !outletName
    ? `Add a café or restaurant outlet first, then open the ${screen} again.`
    : restaurantOutlets.length > 0
      ? `${outletName} is set up as a shop. Open one of your restaurant outlets instead.`
      : `${outletName} is set up as a shop. Ask the owner to turn on restaurant mode for it in Settings → Restaurant.`;

  return (
    <div className="flex min-h-dvh items-center justify-center bg-navy px-4 py-10">
      <EmptyState
        icon={Store}
        title={`The ${screen} is for café and restaurant outlets`}
        description={description}
        className="w-full max-w-md border-white/20 bg-white text-navy"
        action={
          <div className="flex flex-col items-stretch gap-2">
            {restaurantOutlets.map((o) => (
              <Button key={o.id} variant="brand" size="lg" disabled={pending} onClick={() => open(o.id)}>
                Open {o.name}
              </Button>
            ))}
            <Button asChild variant="outline" size="lg">
              <Link href="/app">Back to the app</Link>
            </Button>
          </div>
        }
      />
    </div>
  );
}
