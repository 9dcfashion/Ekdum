"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { toast } from "sonner";

/** A short two-note chime, made in the browser (no sound file to load). Silent where audio is not allowed yet. */
function chime() {
  try {
    const AudioCtx =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const gain = ctx.createGain();
    gain.connect(ctx.destination);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.7);
    [880, 1175].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      osc.connect(gain);
      osc.start(ctx.currentTime + i * 0.18);
      osc.stop(ctx.currentTime + 0.7);
      if (i === 1) osc.onended = () => void ctx.close();
    });
  } catch {
    // No audio on this device or not allowed yet: the toast still shows.
  }
  try {
    navigator.vibrate?.([120, 80, 120]);
  } catch {
    // Not supported.
  }
}

/**
 * Chime and toast when a new order starts waiting on the board (a QR or online
 * order that needs accepting). Orders already there when the board opens do not alert.
 */
export function useNewOrderAlert(orders: ReadonlyArray<{ id: string; label: string }>) {
  const seen = useRef<Set<string> | null>(null);
  const key = orders.map((o) => o.id).join(",");

  const announce = useEffectEvent((ids: string[]) => {
    if (seen.current === null) {
      seen.current = new Set(ids);
      return;
    }
    const fresh = orders.filter((o) => !seen.current!.has(o.id));
    seen.current = new Set(ids);
    if (fresh.length === 0) return;
    chime();
    toast.message(fresh.length === 1 ? `New order waiting: ${fresh[0].label}` : `${fresh.length} new orders waiting`, {
      description: "Accept it to send it to the kitchen.",
    });
  });

  useEffect(() => {
    announce(key ? key.split(",") : []);
  }, [key]);
}
