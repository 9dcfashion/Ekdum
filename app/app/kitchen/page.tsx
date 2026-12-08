import { KitchenBoard } from "@/components/kitchen/kitchen-board";
import { NotRestaurantScreen } from "@/components/kitchen/not-restaurant";
import { requirePage } from "@/lib/auth/context";
import { loadKitchenBoard } from "@/lib/kitchen/queries";
import { alertMinutesOf } from "@/lib/kitchen/tickets";
import { param, type SearchParams } from "@/lib/list";
import { loadOrderMenu, loadStations } from "@/lib/restaurant/queries";

export const metadata = { title: "Kitchen" };

/**
 * Kitchen display (KDS), full screen outside the app shell. The station filter
 * lives in `?station=` (kept on the device), and `?panel=sold-out` opens the
 * sold-out panel, which is the only time the menu is read.
 */
export default async function KitchenPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePage("kitchen.use");
  const sp = await searchParams;
  const outlet = ctx.outlet;
  const restaurantOutlets = ctx.outlets.filter((o) => o.kind === "restaurant").map((o) => ({ id: o.id, name: o.name }));

  if (!outlet || outlet.kind !== "restaurant") {
    return <NotRestaurantScreen screen="kitchen screen" outletName={outlet?.name ?? null} restaurantOutlets={restaurantOutlets} />;
  }

  const panelOpen = param(sp, "panel") === "sold-out";
  const canViewMenu = ctx.can("products.view");
  const [board, stations, menu] = await Promise.all([
    loadKitchenBoard(ctx, outlet.id),
    loadStations(ctx),
    // The panel is a side job: if the menu cannot be read, the tickets still show and the panel says so.
    panelOpen && canViewMenu ? loadOrderMenu(ctx, outlet.id).catch(() => "failed" as const) : Promise.resolve(null),
  ]);

  return (
    <KitchenBoard
      businessId={ctx.business.id}
      outlet={{
        id: outlet.id,
        name: outlet.name,
        alertMinutes: alertMinutesOf(outlet.kds_alert_minutes),
        counterService: outlet.service_mode !== "table",
      }}
      outlets={restaurantOutlets}
      tickets={board.tickets}
      serverNow={board.serverNow}
      stations={stations.map((s) => ({ id: s.id, name: s.name }))}
      soldOut={{ open: panelOpen, menu: menu === "failed" ? null : menu, failed: menu === "failed", canView: canViewMenu }}
    />
  );
}
