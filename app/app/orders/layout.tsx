import { NotRestaurant } from "@/components/orders/not-restaurant";
import { OrdersHeader } from "@/components/orders/orders-header";
import { requirePage } from "@/lib/auth/context";
import { switchOutletAction } from "../actions";

export const metadata = { title: "Orders" };

/**
 * Full-screen restaurant ordering (no sidebar), like the POS: a slim top bar
 * that also keeps the screens live, then the page. Print views under it (KOT,
 * check) hide the bar and print without the fixed-height frame.
 */
export default async function OrdersLayout({ children }: { children: React.ReactNode }) {
  // Settling (sales.create) also lives under /app/orders; every page checks its own permission.
  const ctx = await requirePage(["orders.take", "sales.create"]);
  const outlet = ctx.outlet;
  const isRestaurant = outlet?.kind === "restaurant";
  const outlets = ctx.outlets.map((o) => ({ id: o.id, name: o.name }));

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-canvas print:block print:h-auto print:overflow-visible print:bg-white">
      <OrdersHeader
        outletId={outlet?.id ?? null}
        outletName={outlet?.name ?? "No outlet"}
        outlets={outlets}
        userName={ctx.profile.full_name || ctx.user.email}
        live={isRestaurant}
        switchOutlet={switchOutletAction}
      />
      <main className="min-h-0 flex-1 overflow-y-auto print:overflow-visible">
        {isRestaurant ? (
          children
        ) : (
          <NotRestaurant
            outletName={outlet?.name ?? null}
            restaurantOutlets={ctx.outlets.filter((o) => o.kind === "restaurant").map((o) => ({ id: o.id, name: o.name }))}
            canManageSettings={ctx.can("settings.manage")}
            switchOutlet={switchOutletAction}
          />
        )}
      </main>
    </div>
  );
}
