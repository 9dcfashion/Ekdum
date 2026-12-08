import { NotRestaurantScreen } from "@/components/kitchen/not-restaurant";
import { PickupBoard } from "@/components/kitchen/pickup-board";
import { requirePage } from "@/lib/auth/context";
import { partitionPickup } from "@/lib/kitchen/pickup";
import { loadPickupOrders } from "@/lib/kitchen/queries";
import { param, type SearchParams } from "@/lib/list";
import { logoUrl } from "@/lib/storage";

export const metadata = { title: "Pickup screen" };

/**
 * Pickup TV for quick service: token numbers "Preparing" and "Ready — please
 * collect". Full screen with no app chrome; `?staff=1` adds a "Handed over"
 * button per ready token for the counter.
 */
export default async function PickupPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePage(["kitchen.use", "orders.take"]);
  const sp = await searchParams;
  const outlet = ctx.outlet;

  if (!outlet || outlet.kind !== "restaurant") {
    const restaurantOutlets = ctx.outlets.filter((o) => o.kind === "restaurant").map((o) => ({ id: o.id, name: o.name }));
    return <NotRestaurantScreen screen="pickup screen" outletName={outlet?.name ?? null} restaurantOutlets={restaurantOutlets} />;
  }

  const { orders, serverNow } = await loadPickupOrders(ctx, outlet.id);
  const { preparing, ready } = partitionPickup(orders);

  return (
    <PickupBoard
      outletId={outlet.id}
      outletName={outlet.name}
      businessName={ctx.business.trade_name || ctx.business.legal_name}
      logoSrc={logoUrl(ctx.business.logo_path)}
      preparing={preparing}
      ready={ready}
      serverNow={serverNow}
      staff={param(sp, "staff") === "1"}
    />
  );
}
