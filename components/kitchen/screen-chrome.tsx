"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Maximize, Minimize, Volume2, VolumeX, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { switchOutletAction } from "@/app/app/actions";
import { cn } from "@/lib/utils";
import type { Chime } from "./use-chime";
import { formatClock } from "./use-clock";
import { useFullscreen, useOnline } from "./use-screen";

/**
 * Pieces of the top bar shared by the kitchen display and the pickup screen.
 * Both are dark (navy) full-screen pages, so these are styled for a dark bar.
 */

const darkButton =
  "inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/10 px-3 text-sm font-semibold text-white outline-none transition hover:bg-white/20 focus-visible:ring-3 focus-visible:ring-saffron/60 disabled:opacity-50";

export function BackToApp({ href = "/app", className }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={cn(darkButton, "border-transparent bg-transparent px-2.5", className)}>
      <ArrowLeft className="size-5" aria-hidden />
      <span className="hidden sm:inline">Back</span>
      <span className="sr-only sm:hidden">Back to the app</span>
    </Link>
  );
}

/** "Live" while realtime is connected, "Connecting…" while it retries (the screen polls then), "Offline" without internet. */
export function LiveStatus({ live, compact = false, className }: { live: boolean; compact?: boolean; className?: string }) {
  const online = useOnline();
  const state = !online ? "offline" : live ? "live" : "connecting";
  const label = state === "live" ? "Live" : state === "connecting" ? "Connecting…" : "Offline";
  return (
    <span
      role="status"
      aria-live="polite"
      className={cn("inline-flex items-center gap-2 text-sm font-semibold whitespace-nowrap text-white/90", className)}
    >
      <span
        aria-hidden
        className={cn(
          "size-2.5 rounded-full",
          state === "live" && "bg-emerald-400 shadow-[0_0_0_4px_rgba(52,211,153,0.25)]",
          state === "connecting" && "animate-pulse bg-amber-400",
          state === "offline" && "bg-red-500",
        )}
      />
      <span className={cn(compact && "sr-only sm:not-sr-only")}>{label}</span>
    </span>
  );
}

/** A full-width warning under the bar while the device has no internet. */
export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div role="alert" className="flex items-center justify-center gap-2 bg-red-600 px-4 py-2 text-center text-sm font-semibold text-white">
      <WifiOff className="size-4 shrink-0" aria-hidden />
      No internet. This screen is not getting new orders. It catches up by itself when the connection is back.
    </div>
  );
}

export function ScreenClock({ now, className }: { now: number; className?: string }) {
  return (
    <span className={cn("tabular text-lg font-bold whitespace-nowrap text-white", className)}>{formatClock(now)}</span>
  );
}

/** "Turn on sound" until audio is unlocked; then a mute toggle. */
export function SoundButton({ chime, compact = false }: { chime: Chime; compact?: boolean }) {
  if (!chime.on) {
    return (
      <button
        type="button"
        onClick={chime.enable}
        className={cn(darkButton, "border-saffron bg-saffron text-navy hover:bg-saffron/90")}
      >
        <VolumeX className="size-5" aria-hidden />
        <span className={cn(compact && "sr-only md:not-sr-only")}>Turn on sound</span>
      </button>
    );
  }
  return (
    <button type="button" onClick={chime.disable} className={darkButton} aria-label="Sound is on. Tap to mute.">
      <Volume2 className="size-5" aria-hidden />
      <span className="hidden xl:inline">Sound on</span>
    </button>
  );
}

export function FullscreenButton() {
  const { active, supported, toggle } = useFullscreen();
  if (!supported) return null;
  return (
    <button type="button" onClick={toggle} className={darkButton} aria-label={active ? "Exit full screen" : "Full screen"}>
      {active ? <Minimize className="size-5" aria-hidden /> : <Maximize className="size-5" aria-hidden />}
      <span className="hidden xl:inline">{active ? "Exit full screen" : "Full screen"}</span>
    </button>
  );
}

/** Outlet picker for staff who work at more than one restaurant outlet. */
export function OutletSelect({ outlets, activeId }: { outlets: Array<{ id: string; name: string }>; activeId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  if (outlets.length < 2) return null;

  function pick(id: string) {
    if (id === activeId) return;
    startTransition(async () => {
      try {
        const result = await switchOutletAction(id);
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        router.refresh();
      } catch {
        toast.error("Could not reach the server. Check your connection and try again.");
      }
    });
  }

  return (
    <select
      aria-label="Outlet"
      value={activeId}
      disabled={pending}
      onChange={(e) => pick(e.target.value)}
      className="h-11 max-w-44 min-w-0 truncate rounded-lg border border-white/15 bg-white/10 px-2 text-sm font-semibold text-white outline-none focus-visible:ring-3 focus-visible:ring-saffron/60 [&>option]:text-navy"
    >
      {outlets.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );
}

export const screenButtonClass = darkButton;
