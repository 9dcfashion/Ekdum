"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Loader2, Printer, RotateCcw, Wallet, X } from "lucide-react";
import { toast } from "sonner";
import type { PrintFormatLink } from "@/components/invoice/print-toolbar";
import { Button } from "@/components/ui/button";
import { setOrderBilledAction } from "@/lib/restaurant/actions";

/**
 * Controls of the printed check (hidden on paper). Printing the check marks
 * the order "check printed" (billed) first, so nobody adds dishes to a bill the
 * guest is already reading; "Reopen order" undoes that. With `autoPrint` it
 * does both once the slip and its QR code have loaded, like the invoice print view.
 */
export function CheckToolbar({
  orderId,
  markBilled,
  canReopen,
  autoPrint,
  formats,
  backHref,
  payHref,
}: {
  orderId: string;
  /** The order is open and this user may mark it billed (orders.take). */
  markBilled: boolean;
  /** Show "Reopen order" (orders.take, order open or billed). */
  canReopen: boolean;
  autoPrint: boolean;
  formats: PrintFormatLink[];
  backHref: string;
  /** Take payment (sales.create), or null. */
  payHref: string | null;
}) {
  const marked = useRef(false);
  const printed = useRef(false);
  const [busy, setBusy] = useState<"print" | "reopen" | null>(null);

  async function markThenPrint() {
    if (markBilled && !marked.current) {
      marked.current = true;
      setBusy("print");
      try {
        const result = await setOrderBilledAction({ order_id: orderId, billed: true });
        if (!result.ok) toast.error(result.error);
      } catch {
        toast.error("Could not reach the server. The check prints anyway.");
      } finally {
        setBusy(null);
      }
    }
    window.print();
  }

  const printWhenReady = useEffectEvent(() => {
    if (printed.current) return;
    printed.current = true;
    void markThenPrint();
  });

  useEffect(() => {
    if (!autoPrint) return;
    let cancelled = false;
    const go = () => {
      if (!cancelled) printWhenReady();
    };
    const pending = Array.from(document.images).filter((image) => !image.complete);
    let left = pending.length;
    const onSettled = () => {
      left -= 1;
      if (left <= 0) window.setTimeout(go, 150);
    };
    for (const image of pending) {
      image.addEventListener("load", onSettled, { once: true });
      image.addEventListener("error", onSettled, { once: true });
    }
    // Print when the QR (and logo) have loaded, or after 3 seconds if one never arrives.
    const timer = window.setTimeout(go, pending.length === 0 ? 300 : 3000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      for (const image of pending) {
        image.removeEventListener("load", onSettled);
        image.removeEventListener("error", onSettled);
      }
    };
  }, [autoPrint]);

  function close() {
    // Works when the check was opened in its own window; otherwise go back to the order.
    window.close();
    window.setTimeout(() => {
      if (!window.closed) window.location.assign(backHref);
    }, 150);
  }

  async function reopen() {
    setBusy("reopen");
    try {
      const result = await setOrderBilledAction({ order_id: orderId, billed: false });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Order reopened. Dishes can be added again.");
      marked.current = false;
      close();
    } catch {
      toast.error("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="no-print sticky top-0 z-10 flex flex-wrap items-center justify-center gap-2 border-b bg-background/95 px-3 py-2 backdrop-blur">
      <Button type="button" variant="brand" className="h-11" disabled={busy !== null} onClick={() => void markThenPrint()}>
        {busy === "print" ? <Loader2 className="animate-spin" aria-hidden /> : <Printer aria-hidden />}
        Print check
      </Button>
      <nav aria-label="Paper size" className="flex items-center rounded-lg border bg-card p-0.5">
        {formats.map((format) => (
          <a
            key={format.label}
            href={format.href}
            aria-current={format.active ? "page" : undefined}
            className={`flex h-10 items-center rounded-md px-3 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${
              format.active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {format.label}
          </a>
        ))}
      </nav>
      {payHref ? (
        <Button asChild variant="outline" className="h-11">
          <a href={payHref}>
            <Wallet aria-hidden /> Take payment
          </a>
        </Button>
      ) : null}
      {canReopen ? (
        <Button type="button" variant="outline" className="h-11" disabled={busy !== null} onClick={() => void reopen()}>
          {busy === "reopen" ? <Loader2 className="animate-spin" aria-hidden /> : <RotateCcw aria-hidden />}
          Reopen order
        </Button>
      ) : null}
      <Button type="button" variant="outline" className="h-11" onClick={close}>
        <X aria-hidden /> Close
      </Button>
    </div>
  );
}
