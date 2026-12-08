import { DishForm } from "@/components/menu/dish-form";
import { PageHeader } from "@/components/shared/page-header";
import { requirePage } from "@/lib/auth/context";
import { param, type SearchParams } from "@/lib/list";
import { loadDishFormOptions } from "@/lib/menu/queries";
import { DEFAULT_DISH_GST, RESTAURANT_SAC } from "@/lib/validation/menu";

export const metadata = { title: "Add dish" };

export default async function NewDishPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePage("products.manage");
  const sp = await searchParams;
  const options = await loadDishFormOptions(ctx);
  const chargeTax = ctx.business.gst_scheme === "regular";
  // "Add" on a menu section opens the form with that section picked.
  const category = param(sp, "category");
  const categoryId = options.categories.some((c) => c.id === category) ? category : "";
  const gstRate = options.gstRates.some((r) => r.rate === DEFAULT_DISH_GST) ? String(DEFAULT_DISH_GST) : "";

  return (
    <div className="max-w-3xl">
      <PageHeader title="Add dish" backHref="/app/menu" description="Name, price and veg mark are enough to start. Everything else can wait." />
      <DishForm
        dishId={null}
        businessId={ctx.business.id}
        savedImage={null}
        defaults={{
          id: null,
          name: "",
          category_id: categoryId,
          description: "",
          food_type: "veg",
          image_path: "",
          has_sizes: false,
          price: "",
          sizes: [],
          gst_rate: gstRate,
          price_includes_tax: true,
          hsn_code: RESTAURANT_SAC,
          station_id: "",
          modifier_group_ids: [],
          is_active: true,
          track_inventory: false,
        }}
        categories={options.categories}
        gstRates={options.gstRates}
        retiredRate={null}
        stations={options.stations}
        groups={options.groups}
        canManage
        canManageAddOns={ctx.can("menu.manage")}
        chargeTax={chargeTax}
      />
    </div>
  );
}
