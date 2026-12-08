import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CookingPot } from "lucide-react";
import { DishForm } from "@/components/menu/dish-form";
import { VegMark } from "@/components/restaurant/veg-mark";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { requirePage } from "@/lib/auth/context";
import { istDateString } from "@/lib/dates";
import { rupeesInput } from "@/lib/menu/format";
import { loadDish, loadDishFormOptions } from "@/lib/menu/queries";
import { uuid } from "@/lib/validation/common";

export const metadata = { title: "Dish" };

export default async function DishPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePage(["products.view", "menu.manage"]);
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();

  const [loaded, options] = await Promise.all([loadDish(ctx, id), loadDishFormOptions(ctx)]);
  if (!loaded) notFound();
  const { dish, sizes, group_ids } = loaded;
  // A size is edited on its main dish.
  if (dish.variant_of) redirect(`/app/menu/${dish.variant_of}`);

  const canManage = ctx.can("products.manage");
  const rateActive = options.gstRates.some((r) => r.rate === dish.gst_rate);
  const retiredRate = rateActive ? null : (options.allRates.find((r) => r.rate === dish.gst_rate)?.label ?? `${dish.gst_rate}%`);
  const soldOut = dish.is_active && dish.sold_out_on === istDateString();

  return (
    <div className="max-w-3xl">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <VegMark type={dish.food_type} size="md" />
            <span className="truncate">{dish.name}</span>
          </span>
        }
        backHref="/app/menu"
        description={canManage ? undefined : "You can see this dish but not change it."}
        actions={
          <>
            {dish.is_menu_item && !dish.is_active ? <StatusBadge tone="gray" label="Off the menu" /> : null}
            {soldOut ? <StatusBadge tone="red" label="Sold out today" /> : null}
            {ctx.can("menu.manage") && ctx.can("products.view") ? (
              <Button variant="outline" asChild>
                <Link href={`/app/menu/${dish.id}/recipe`}>
                  <CookingPot aria-hidden /> Recipe
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      <DishForm
        // Remount after every save so the form never holds stale values.
        key={dish.updated_at}
        dishId={dish.id}
        businessId={ctx.business.id}
        savedImage={dish.image_path}
        defaults={{
          id: dish.id,
          name: dish.name,
          category_id: dish.category_id ?? "",
          description: dish.description ?? "",
          food_type: dish.food_type,
          image_path: dish.image_path ?? "",
          has_sizes: dish.has_variants,
          price: dish.has_variants ? "" : rupeesInput(dish.sale_price_paise),
          sizes: sizes.map((s) => ({ id: s.id, label: s.label, price: rupeesInput(s.price_paise) })),
          // A retired rate is not offered: the owner picks the current one.
          gst_rate: rateActive ? String(dish.gst_rate) : "",
          price_includes_tax: dish.price_includes_tax,
          hsn_code: dish.hsn_code ?? "",
          station_id: dish.station_id ?? "",
          modifier_group_ids: group_ids,
          is_active: dish.is_active,
          // A dish with sizes keeps stock on each size.
          track_inventory: dish.has_variants ? sizes.some((s) => s.track_inventory) : dish.track_inventory,
        }}
        categories={options.categories}
        gstRates={options.gstRates}
        retiredRate={retiredRate}
        stations={options.stations}
        groups={options.groups}
        canManage={canManage}
        canManageAddOns={ctx.can("menu.manage")}
        chargeTax={ctx.business.gst_scheme === "regular"}
        joiningMenu={!dish.is_menu_item}
      />
    </div>
  );
}
