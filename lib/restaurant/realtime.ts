"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { REALTIME_SUBSCRIBE_STATES, type RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/browser";

/** Tables in the `supabase_realtime` publication (migration 20261208000100). */
export type LiveTable = "orders" | "order_items" | "kots";

export interface OutletLiveOptions {
  /** Only changes of this outlet are listened to. Null/empty = idle. */
  outletId: string | null | undefined;
  tables: readonly LiveTable[];
  /** Called (debounced) after a change, on focus / reconnect, and on every poll. Usually `router.refresh()`. */
  onChange: () => void;
  /**
   * Safety-net refresh while realtime is connected (catches anything a socket
   * missed, such as deleted rows). While it is not connected the screen polls
   * four times as often (never more than every 3 seconds). Default 30 s.
   */
  pollMs?: number;
}

/** Bursts of changes (one KOT updates many items) become one refresh. */
const DEBOUNCE_MS = 400;
const DEFAULT_POLL_MS = 30_000;
const MIN_FALLBACK_POLL_MS = 3_000;

let channelSeq = 0;

/**
 * Keeps an orders / kitchen screen in step with every other device of the
 * outlet: Supabase Realtime `postgres_changes` on the given tables (filtered by
 * `outlet_id`, RLS applies), with polling as the fallback and a refresh when the
 * tab comes back into view or the connection returns.
 *
 * `live` is true while the realtime channel is subscribed; show an "offline /
 * reconnecting" hint when it is false.
 */
export function useOutletLive({ outletId, tables, onChange, pollMs = DEFAULT_POLL_MS }: OutletLiveOptions): { live: boolean } {
  // Which subscription `live` belongs to, so a stale status never leaks into the next outlet.
  const [status, setStatus] = useState<{ key: string; live: boolean } | null>(null);
  const tableList = [...new Set(tables)].sort().join(",");
  const key = outletId ? `${outletId}|${tableList}` : "";

  const notify = useEffectEvent(() => onChange());

  useEffect(() => {
    if (!outletId || !tableList) return;
    const supabase = createClient();
    const subscriptionKey = `${outletId}|${tableList}`;
    const livePoll = Math.max(pollMs, MIN_FALLBACK_POLL_MS);
    const fallbackPoll = Math.max(Math.round(livePoll / 4), MIN_FALLBACK_POLL_MS);
    let disposed = false;
    let connected = false;
    let debounceTimer: ReturnType<typeof setTimeout> | undefined;
    let pollTimer: ReturnType<typeof setTimeout> | undefined;

    const visible = () => typeof document === "undefined" || document.visibilityState === "visible";

    const trigger = () => {
      if (disposed) return;
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (!disposed) notify();
      }, DEBOUNCE_MS);
    };

    const schedulePoll = () => {
      clearTimeout(pollTimer);
      if (disposed) return;
      pollTimer = setTimeout(() => {
        // A hidden tab catches up when it becomes visible again.
        if (visible() && navigator.onLine) trigger();
        schedulePoll();
      }, connected ? livePoll : fallbackPoll);
    };

    channelSeq += 1;
    // A unique topic per mount: the client hands back an existing channel with the same topic.
    const channel: RealtimeChannel = supabase.channel(`outlet-live:${outletId}:${channelSeq}`);
    for (const table of tableList.split(",")) {
      channel.on("postgres_changes", { event: "*", schema: "public", table, filter: `outlet_id=eq.${outletId}` }, trigger);
    }
    channel.subscribe((state) => {
      if (disposed) return;
      const nowLive = state === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED;
      // Coming (back) online: changes made while disconnected were never pushed.
      if (nowLive && !connected) trigger();
      connected = nowLive;
      setStatus({ key: subscriptionKey, live: nowLive });
      schedulePoll();
    });
    schedulePoll();

    const onFocus = () => trigger();
    const onVisibility = () => {
      if (visible()) trigger();
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      disposed = true;
      clearTimeout(debounceTimer);
      clearTimeout(pollTimer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      void supabase.removeChannel(channel);
    };
  }, [outletId, tableList, pollMs]);

  return { live: !!status && status.key === key && status.live };
}
