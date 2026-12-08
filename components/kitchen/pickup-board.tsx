"use client";

import { useEffect, useEffectEvent, useOptimistic, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BellRing, ChefHat, MonitorPlay, PackageCheck, UserRound } from "lucide-react";
import { Logo } from "@/components/brand";
import { EmptyState } from "@/components/shared/empty-state";
import { newlyReady, type PickupToken } from "@/lib/kitchen/pickup";
import { handOverOrderAction } from "@/lib/restaurant/actions";
import { useOutletLive, type LiveTable } from "@/lib/restaurant/realtime";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { BackToApp, FullscreenButton, LiveStatus, OfflineBanner, ScreenClock, SoundButton, screenButtonClass } from "./screen-chrome";
import { useChime } from "./use-chime";
import { useKitchenClock } from "./use-clock";
import { useWakeLock } from "./use-screen";

const LIVE_TABLES: readonly LiveTable[] = ["orders", "order_items"];
/** A token that just turned ready stands out for this long. */
const FRESH_MS = 60_000;
const SOUND_KEY = "sethly:pickup-sound";

/** EmptyState is drawn for light pages: these classes make it readable on the navy screen. */
const DARK_EMPTY =
  "border-white/20 bg-white/5 [&_p]:text-white/80 [&>div:first-child]:bg-white/10 [&_svg]:text-white/70";

export interface PickupBoardProps {
  outletId: string;
  outletName: string;
  /** Shown under the outlet name when it differs. */
  businessName: string;
  logoSrc: string | null;
  preparing: PickupToken[];
  ready: PickupToken[];
  serverNow: number;
  /** `?staff=1`: a "Handed over" button on every ready token. */
  staff: boolean;
}

/**
 * The pickup screen for quick service: a TV (or a tablet facing the guests)
 * with the token numbers being prepared and the ones ready to collect. It
 * updates live, chimes when a token turns ready and keeps the screen awake.
 */
export function PickupBoard({ outletId, outletName, businessName, logoSrc, preparing, ready, serverNow, staff }: PickupBoardProps) {
  const router = useRouter();
  const now = useKitchenClock(serverNow);
  const chime = useChime(SOUND_KEY);
  useWakeLock();
  const { live } = useOutletLive({ outletId, tables: LIVE_TABLES, onChange: () => router.refresh() });
  const [readyTokens, removeReady] = useOptimistic(ready, (state: PickupToken[], orderId: string) =>
    state.filter((t) => t.order_id !== orderId),
  );
  const { run } = useAction();
  const seenRef = useRef<Set<string> | null>(null);

  const announce = useEffectEvent(() => chime.play("ready"));

  // A token that was not ready on the last look: chime so the guests look up.
  useEffect(() => {
    const previous = seenRef.current;
    seenRef.current = new Set(ready.map((t) => t.order_id));
    if (previous && newlyReady(previous, ready).length > 0) announce();
  }, [ready]);

  function handOver(token: PickupToken) {
    run(
      () => {
        removeReady(token.order_id);
        return handOverOrderAction({ order_id: token.order_id });
      },
      { success: `Token ${token.order_no} handed over`, onError: () => router.refresh() },
    );
  }

  const showBusiness = businessName.trim() && businessName.trim().toLowerCase() !== outletName.trim().toLowerCase();

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-navy text-white">
      <header className="flex shrink-0 items-center gap-3 border-b border-white/10 px-4 py-3 sm:px-6">
        {logoSrc ? (
          // eslint-disable-next-line @next/next/no-img-element -- public logo from Supabase storage, any size
          <img src={logoSrc} alt="" className="size-12 shrink-0 rounded-lg bg-white object-contain p-1 sm:size-14" />
        ) : (
          <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-lg bg-saffron text-2xl font-black text-navy sm:size-14">
            {outletName.trim().charAt(0).toUpperCase() || "S"}
          </span>
        )}
        <div className="min-w-0">
          <h1 className="truncate text-2xl leading-tight font-black sm:text-3xl">{outletName}</h1>
          <p className="truncate text-sm text-white/70 sm:text-base">{showBusiness ? businessName : "Order status"}</p>
        </div>
        <div className="ml-auto flex items-center gap-4">
          <LiveStatus live={live} className="hidden sm:inline-flex" />
          <ScreenClock now={now} className="text-2xl sm:text-4xl" />
        </div>
      </header>
      <OfflineBanner />

      <div className="flex min-h-0 flex-1 flex-col md:grid md:grid-cols-2">
        <section aria-labelledby="pickup-preparing" className="flex min-h-0 flex-1 flex-col border-white/10 md:border-r">
          <h2 id="pickup-preparing" className="flex items-center gap-3 px-4 pt-4 pb-3 text-2xl font-black sm:px-6 sm:text-4xl">
            <ChefHat className="size-7 shrink-0 text-saffron sm:size-10" aria-hidden />
            Preparing
            <span className="tabular ml-auto rounded-full bg-white/10 px-3 py-0.5 text-lg sm:text-2xl">{preparing.length}</span>
          </h2>
          {preparing.length > 0 ? (
            <ul className="grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] content-start gap-3 overflow-y-auto px-4 pb-4 sm:grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] sm:px-6">
              {preparing.map((token) => (
                <li key={token.order_id} className="rounded-2xl bg-white/10 px-2 py-4 text-center">
                  <span className="tabular block text-5xl leading-none font-black sm:text-6xl">{token.order_no}</span>
                  {token.name ? <span className="mt-2 block truncate text-lg font-semibold text-white/80">{token.name}</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <div className="px-4 pb-4 sm:px-6">
              <EmptyState
                icon={ChefHat}
                title="Nothing cooking right now"
                description="Order numbers appear here as soon as the kitchen starts on them."
                className={DARK_EMPTY}
              />
            </div>
          )}
        </section>

        <section aria-labelledby="pickup-ready" className="order-first flex min-h-0 flex-1 flex-col bg-mint/10 md:order-none">
          <h2 id="pickup-ready" className="flex items-center gap-3 px-4 pt-4 pb-3 text-2xl font-black text-mint sm:px-6 sm:text-4xl">
            <BellRing className="size-7 shrink-0 sm:size-10" aria-hidden />
            Ready — please collect
          </h2>
          {readyTokens.length > 0 ? (
            <ul
              aria-live="polite"
              className="grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] content-start gap-4 overflow-y-auto px-4 pb-4 sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] sm:px-6"
            >
              {readyTokens.map((token) => {
                const fresh = now > 0 && now - Date.parse(token.since) < FRESH_MS;
                return (
                  <li
                    key={token.order_id}
                    className={cn(
                      "flex flex-col rounded-2xl bg-mint px-2 pt-5 pb-3 text-center text-navy",
                      fresh && "ring-4 ring-saffron ring-offset-4 ring-offset-navy motion-safe:animate-pulse",
                    )}
                  >
                    <span className="tabular block text-6xl leading-none font-black sm:text-7xl">{token.order_no}</span>
                    {token.name ? (
                      <span className="mt-2 flex items-center justify-center gap-1 truncate text-xl font-bold">
                        <UserRound className="size-5 shrink-0" aria-hidden />
                        <span className="truncate">{token.name}</span>
                      </span>
                    ) : (
                      <span className="mt-2 block text-base font-semibold text-navy/70">Token</span>
                    )}
                    {staff ? (
                      <button
                        type="button"
                        onClick={() => handOver(token)}
                        className="mt-3 inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-navy text-base font-bold text-white outline-none hover:bg-navy-soft focus-visible:ring-3 focus-visible:ring-saffron/70"
                      >
                        <PackageCheck className="size-5" aria-hidden />
                        Handed over
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="px-4 pb-4 sm:px-6">
              <EmptyState
                icon={BellRing}
                title="No orders waiting"
                description="When your order is ready, its number shows here."
                className={DARK_EMPTY}
              />
            </div>
          )}
        </section>
      </div>

      <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t border-white/10 px-3 py-2 sm:px-6">
        <BackToApp className="opacity-70 hover:opacity-100" />
        <Link
          href={staff ? "/app/pickup" : "/app/pickup?staff=1"}
          replace
          className={cn(screenButtonClass, "border-transparent bg-transparent opacity-70 hover:opacity-100")}
        >
          <MonitorPlay className="size-5" aria-hidden />
          <span className="hidden sm:inline">{staff ? "Guest view" : "Staff view"}</span>
          <span className="sr-only sm:hidden">{staff ? "Switch to the guest view" : "Switch to the staff view"}</span>
        </Link>
        <SoundButton chime={chime} />
        <span className="hidden sm:contents">
          <FullscreenButton />
        </span>
        <span className="ml-auto flex items-center gap-2 text-xs text-white/50">
          <span className="hidden sm:inline">Powered by</span>
          <Logo href={null} tone="light" className="h-4 opacity-70" />
        </span>
      </footer>
    </div>
  );
}
