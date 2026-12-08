"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/actions";
import { OFFLINE_MESSAGE, friendlyOrderError, type ErrorContext } from "@/lib/orders/errors";

const NETWORK_MESSAGE = "Could not reach the server. Check your connection and try again.";

/**
 * Call a Server Action without throwing: offline devices do not even try
 * (restaurant screens need the network), and a dropped connection becomes a
 * normal failed result.
 */
export async function callAction<T>(action: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return { ok: false, error: OFFLINE_MESSAGE };
  try {
    return await action();
  } catch {
    return { ok: false, error: NETWORK_MESSAGE };
  }
}

/**
 * Like `useAction`, for the order screens: errors become friendly toasts
 * (lib/orders/errors.ts), and when the order changed on another device the
 * screen refreshes itself so staff see what is current.
 */
export function useOrderAction() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  /** Toast a failure; refresh when the screen is out of date. `item`: the action was about one dish. */
  function report(error: string, context: ErrorContext = "order") {
    const friendly = friendlyOrderError(error, context);
    toast.error(friendly.message);
    if (friendly.refresh) router.refresh();
  }

  function run<T>(
    action: () => Promise<ActionResult<T>>,
    opts: {
      success?: string | ((data: T) => string);
      /** The action changes one dish (void, free, serve): a vanished dish gets its own message. */
      context?: ErrorContext;
      onSuccess?: (data: T) => void;
      onError?: (error: string, fieldErrors?: Record<string, string[]>) => void;
    } = {},
  ) {
    startTransition(async () => {
      const result = await callAction(action);
      if (result.ok) {
        const message = typeof opts.success === "function" ? opts.success(result.data) : opts.success;
        if (message) toast.success(message);
        opts.onSuccess?.(result.data);
      } else {
        report(result.error, opts.context);
        opts.onError?.(result.error, result.fieldErrors);
      }
    });
  }

  return { run, pending, report };
}
