"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { moveDishAction, moveMenuCategoryAction, moveModifierGroupAction, moveStationAction } from "@/lib/menu/actions";
import { useAction } from "@/lib/use-action";
import { useAppRouter as useRouter } from "@/lib/use-app-router";
import { cn } from "@/lib/utils";

const MOVES = {
  dish: moveDishAction,
  category: moveMenuCategoryAction,
  group: moveModifierGroupAction,
  station: moveStationAction,
} as const;

/** Up / down arrows that move a dish, menu section, add-on group or station one place. */
export function MoveButtons({
  kind,
  id,
  name,
  canUp,
  canDown,
  className,
}: {
  kind: keyof typeof MOVES;
  id: string;
  /** For the button labels ("Move Hot drinks up"). */
  name: string;
  canUp: boolean;
  canDown: boolean;
  className?: string;
}) {
  const router = useRouter();
  const { run, pending } = useAction();

  function move(direction: "up" | "down") {
    run(() => MOVES[kind]({ id, direction }), { onSuccess: () => router.refresh() });
  }

  return (
    <div className={cn("flex items-center gap-1", className)}>
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="size-11 sm:size-9"
        disabled={pending || !canUp}
        onClick={() => move("up")}
        aria-label={`Move ${name} up`}
      >
        <ArrowUp />
      </Button>
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="size-11 sm:size-9"
        disabled={pending || !canDown}
        onClick={() => move("down")}
        aria-label={`Move ${name} down`}
      >
        <ArrowDown />
      </Button>
    </div>
  );
}
