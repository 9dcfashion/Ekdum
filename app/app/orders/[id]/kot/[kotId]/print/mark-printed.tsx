"use client";

import { useEffect } from "react";
import { markKotPrintedAction } from "@/lib/restaurant/actions";

/**
 * Records the first time this KOT was opened for printing (kots.printed_at).
 * Renders nothing. The database keeps the first time, so a refresh or a second
 * call is harmless, and a failure never gets in the way of printing.
 */
export function MarkKotPrinted({ kotId }: { kotId: string }) {
  useEffect(() => {
    markKotPrintedAction({ kot_id: kotId }).catch(() => undefined);
  }, [kotId]);
  return null;
}
