"use client";

import { useEffect } from "react";
import { WifiOff } from "lucide-react";
import { MenuMessage } from "@/components/public-menu/menu-message";
import { Button } from "@/components/ui/button";

export default function PublicOrderError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
    console.error("[public-order] could not show the order", digest ?? "");
  }, [error]);

  return (
    <MenuMessage
      icon={WifiOff}
      title="Could not load your order"
      action={
        <Button size="lg" onClick={() => retry()}>
          Try again
        </Button>
      }
    >
      Please check your internet connection and try again. Your order is safe with the restaurant.
    </MenuMessage>
  );
}
