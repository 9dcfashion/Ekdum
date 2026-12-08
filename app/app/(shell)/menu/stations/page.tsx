import { StationsManager } from "@/components/menu/stations-manager";
import { PageHeader } from "@/components/shared/page-header";
import { InfoBox } from "@/components/settings/section";
import { requirePage } from "@/lib/auth/context";
import { loadStationsWithDishes } from "@/lib/menu/queries";

export const metadata = { title: "Kitchen stations" };

export default async function StationsPage() {
  const ctx = await requirePage(["products.view", "menu.manage"]);
  const stations = await loadStationsWithDishes(ctx);
  const canManage = ctx.can("menu.manage");

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Kitchen stations"
        backHref="/app/menu"
        description="Coffee bar, Grill — each station sees only its own items on the kitchen screen."
      />
      <InfoBox title="How stations work" className="mb-5">
        <ul>
          <li>Pick a station for each dish in the dish editor.</li>
          <li>When an order goes to the kitchen, each item shows on its station&apos;s screen, so the barista sees only coffees.</li>
          <li>Dishes without a station show on every kitchen screen. One kitchen? You don&apos;t need stations at all.</li>
        </ul>
      </InfoBox>
      <StationsManager
        canManage={canManage}
        stations={stations.map((s) => ({
          id: s.id,
          name: s.name,
          sort_order: s.sort_order,
          is_active: s.is_active,
          dish_count: s.dish_count,
          dish_names: s.dish_names,
        }))}
      />
    </div>
  );
}
