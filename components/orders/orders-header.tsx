"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";
import { ArrowLeft, Store, UserRound } from "lucide-react";
import { toast } from "sonner";
import { NativeSelect } from "@/components/shared/field";
import type { ActionResult } from "@/lib/actions";
import { useOutletLive, type LiveTable } from "@/lib/restaurant/realtime";
import { cn } from "@/lib/utils";
import { useOnline } from "./use-live";

const LIVE_TABLES: readonly LiveTable[] = ["orders", "order_items", "kots"];

/** Print views (KOT slip, check) have their own toolbar and must not refresh while printing. */
export function isPrintView(pathname: string | null): boolean {
  return /\/(print|check)\/?$/.test(pathname ?? "");
}

/**
 * Top bar of the full-screen order screens. It also keeps every screen under
 * /app/orders live: any change to the outlet's orders, items or KOTs (from a
 * captain's phone, the kitchen, a QR guest) refreshes the page in view.
 */
export function OrdersHeader({
  outletId,
  outletName,
  outlets,
  userName,
  live: liveEnabled,
  switchOutlet,
}: {
  outletId: string | null;
  outletName: string;
  outlets: Array<{ id: string; name: string }>;
  userName: string;
  /** False on the "not a restaurant" screen: nothing to keep live. */
  live: boolean;
  switchOutlet: (outletId: string) => Promise<ActionResult>;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const printView = isPrintView(pathname);
  const online = useOnline();
  const { live } = useOutletLive({
    outletId: liveEnabled && !printView ? outletId : null,
    tables: LIVE_TABLES,
    onChange: () => router.refresh(),
  });

  if (printView) return null;

  return (
    <header className="no-print flex h-12 shrink-0 items-center gap-2 border-b bg-background px-2 sm:px-3">
      <Link
        href="/app"
        className="inline-flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <ArrowLeft className="size-4" aria-hidden />
        <span className="hidden sm:inline">Back to app</span>
        <span className="sr-only sm:hidden">Back to app</span>
      </Link>
      <span className="hidden h-5 w-px bg-border sm:block" aria-hidden />
      <div className="flex min-w-0 items-center gap-1.5 text-sm">
        <Store className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        {outlets.length > 1 && outletId ? (
          <OutletPicker outlets={outlets} activeId={outletId} switchOutlet={switchOutlet} />
        ) : (
          <span className="truncate font-medium">{outletName}</span>
        )}
      </div>
      <div className="ml-auto flex min-w-0 items-center gap-3">
        {liveEnabled ? <LiveStatus live={live} online={online} /> : null}
        <span className="hidden min-w-0 items-center gap-1.5 text-sm text-muted-foreground lg:flex">
          <UserRound className="size-4 shrink-0" aria-hidden />
          <span className="truncate">{userName}</span>
        </span>
      </div>
    </header>
  );
}

function LiveStatus({ live, online }: { live: boolean; online: boolean }) {
  const state = !online ? "offline" : live ? "live" : "connecting";
  const label = state === "offline" ? "Offline" : state === "live" ? "Live" : "Connecting…";
  const hint =
    state === "offline"
      ? "No internet. Orders will not update until you are back online."
      : state === "live"
        ? "Orders update by themselves as other devices change them."
        : "Reconnecting. Orders still refresh every few seconds.";
  return (
    <span role="status" aria-live="polite" title={hint} className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
      <span
        aria-hidden
        className={cn(
          "size-2.5 rounded-full",
          state === "live" && "bg-emerald-500 shadow-[0_0_0_3px] shadow-emerald-500/20",
          state === "connecting" && "animate-pulse bg-amber-500 motion-reduce:animate-none",
          state === "offline" && "bg-red-500",
        )}
      />
      {label}
    </span>
  );
}

/** Outlet switch in the top bar. Orders live on the server, so nothing is lost by switching. */
function OutletPicker({
  outlets,
  activeId,
  switchOutlet,
}: {
  outlets: Array<{ id: string; name: string }>;
  activeId: string;
  switchOutlet: (outletId: string) => Promise<ActionResult>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function change(id: string) {
    if (id === activeId) return;
    startTransition(async () => {
      try {
        const result = await switchOutlet(id);
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        router.push("/app/orders");
        router.refresh();
      } catch {
        toast.error("Could not reach the server. Check your connection and try again.");
      }
    });
  }

  return (
    <NativeSelect
      aria-label="Outlet"
      value={activeId}
      disabled={pending}
      onChange={(e) => change(e.target.value)}
      className="h-8 w-auto max-w-40 font-medium sm:max-w-56"
    >
      {outlets.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </NativeSelect>
  );
}
