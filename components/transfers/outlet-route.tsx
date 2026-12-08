import Link from "next/link";
import { ArrowRight, Store } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** "Central Kitchen → Café", truncating long names on small screens. */
export function OutletRoute({ from, to, className }: { from: string; to: string; className?: string }) {
  return (
    <span className={cn("inline-flex max-w-full min-w-0 items-center gap-1.5", className)}>
      <span className="min-w-0 truncate">{from}</span>
      <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="sr-only">to</span>
      <span className="min-w-0 truncate">{to}</span>
    </span>
  );
}

/** Shown when the user cannot work with two outlets yet. */
export function NeedTwoOutlets({ canManageOutlets, className }: { canManageOutlets: boolean; className?: string }) {
  return (
    <EmptyState
      icon={Store}
      className={className}
      title="Transfers need at least two outlets"
      description={
        canManageOutlets
          ? "Add your central kitchen, café or second shop as an outlet in Settings → Outlets. Then you can move stock between them here."
          : "You can work in only one outlet. Ask the owner to add another outlet in Settings → Outlets, or to give you access to one more."
      }
      action={
        canManageOutlets ? (
          <Button asChild>
            <Link href="/app/settings/outlets">
              <Store aria-hidden /> Go to Settings → Outlets
            </Link>
          </Button>
        ) : undefined
      }
    />
  );
}
