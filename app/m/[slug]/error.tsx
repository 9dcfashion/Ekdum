"use client";

import { useEffect } from "react";
import { WifiOff } from "lucide-react";
import { MenuMessage } from "@/components/public-menu/menu-message";
import { Button } from "@/components/ui/button";

export default function PublicMenuError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
    console.error("[public-menu] could not show the menu", digest ?? "");
  }, [error]);

  return (
    <MenuMessage
      icon={WifiOff}
      title="Could not load the menu"
      action={
        <Button size="lg" onClick={() => retry()}>
          Try again
        </Button>
      }
    >
      Please check your internet connection and try again. If it keeps happening, ask the staff for the menu.
    </MenuMessage>
  );
}
