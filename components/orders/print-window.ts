"use client";

import { toast } from "sonner";

/**
 * Printing a KOT (or the check) in a small window. Browsers only allow a popup
 * in direct answer to a tap, and the KOT number is known only after the server
 * replies, so the window is opened first (blank) and pointed at the slip later.
 */

const FEATURES = "popup,width=420,height=720";

export function kotPrintUrl(orderId: string, kotId: string): string {
  return `/app/orders/${orderId}/kot/${kotId}/print`;
}

/** Open a blank window right away (inside the tap). Null when the browser blocks it. */
export function openBlankPrintWindow(label = "Preparing the KOT…"): Window | null {
  try {
    const win = window.open("", "_blank", FEATURES);
    if (!win) return null;
    win.document.title = label;
    win.document.body.style.fontFamily = "system-ui, sans-serif";
    win.document.body.style.padding = "16px";
    win.document.body.textContent = label;
    return win;
  } catch {
    return null;
  }
}

/** Open a print view now (from a tap). Falls back to this tab when popups are blocked. */
export function openPrintView(url: string, fallback: (url: string) => void): void {
  let win: Window | null = null;
  try {
    win = window.open(url, "_blank", FEATURES);
  } catch {
    win = null;
  }
  if (!win) fallback(url);
}

/**
 * Show the slip in the window opened earlier. When there was none (blocked),
 * offer a "Print" button in the toast, which is a fresh tap the browser allows.
 */
export function showInPrintWindow(win: Window | null, url: string, fallback: (url: string) => void, what = "KOT"): void {
  if (win && !win.closed) {
    win.location.href = url;
    return;
  }
  toast.message(`Print the ${what}?`, {
    description: "Your browser blocked the print window.",
    action: { label: `Print ${what}`, onClick: () => openPrintView(url, fallback) },
    duration: 10_000,
  });
}

/** The action failed: close the blank window again. */
export function closePrintWindow(win: Window | null): void {
  try {
    if (win && !win.closed) win.close();
  } catch {
    // Already gone.
  }
}
