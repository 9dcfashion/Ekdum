import { NewOrderForm, type NewOrderTable } from "@/components/orders/new-order-form";
import { requirePage } from "@/lib/auth/context";
import { param, type SearchParams } from "@/lib/list";
import { parseOrderType } from "@/lib/orders/new-order";
import { loadTables } from "@/lib/restaurant/queries";

export const metadata = { title: "New order" };

/** /app/orders/new?type=dine_in|takeaway|delivery&table=<id>: start an order with its details. */
export default async function NewOrderPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePage("orders.take");
  const outlet = ctx.outlet;
  if (!outlet || outlet.kind !== "restaurant") return null;
  const sp = await searchParams;

  const floor = await loadTables(ctx, outlet.id);
  const areaNames = new Map(floor.areas.map((a) => [a.id, a.name]));
  const tables: NewOrderTable[] = floor.tables
    .filter((t) => t.is_active)
    .map((t) => ({
      id: t.id,
      name: t.name,
      area: t.area_id ? (areaNames.get(t.area_id) ?? null) : null,
      seats: t.seats,
      busyWith: t.order?.order_no ?? null,
    }));

  const wantedTable = param(sp, "table");
  const table = tables.find((t) => t.id === wantedTable && t.busyWith === null) ?? null;
  const type = parseOrderType(param(sp, "type")) ?? (table ? "dine_in" : outlet.service_mode === "counter" ? "takeaway" : "dine_in");

  return (
    <NewOrderForm
      outletId={outlet.id}
      tables={tables}
      defaults={{
        order_type: type,
        table_id: type === "dine_in" ? (table?.id ?? null) : null,
        phone_order: type === "delivery" || param(sp, "channel") === "phone",
      }}
    />
  );
}
