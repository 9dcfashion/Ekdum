"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { STATUS_REFRESH_MS } from "@/lib/public-order/status";
import { cn } from "@/lib/utils";

/**
 * Keeps the guest's order page fresh while the order is running: the server page is
 * fetched again every few seconds while the tab is visible and online, and at once when
 * the guest comes back to it. Stops when the order is paid or cancelled.
 */
export function LiveRefresh({ live, className }: { live: boolean; className?: string }) {
  const router = useRouter();

  useEffect(() => {
    if (!live) return;
    const refresh = () => {
      if (document.visibilityState === "visible" && navigator.onLine !== false) router.refresh();
    };
    const timer = window.setInterval(refresh, STATUS_REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [live, router]);

  if (!live) return null;
  return (
    <p className={cn("flex items-center justify-center gap-2 text-xs text-muted-foreground", className)}>
      <span className="relative flex size-2" aria-hidden>
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500 opacity-60 motion-reduce:animate-none" />
        <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
      </span>
      This page updates by itself
    </p>
  );
}
