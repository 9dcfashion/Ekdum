import { ModifierGroupsManager } from "@/components/menu/modifier-groups-manager";
import { PageHeader } from "@/components/shared/page-header";
import { InfoBox } from "@/components/settings/section";
import { requirePage } from "@/lib/auth/context";
import { loadModifierGroups } from "@/lib/menu/queries";

export const metadata = { title: "Add-ons" };

export default async function ModifiersPage() {
  const ctx = await requirePage(["products.view", "menu.manage"]);
  const groups = await loadModifierGroups(ctx);

  return (
    <div className="max-w-3xl">
      <PageHeader title="Add-ons" backHref="/app/menu" description="Extras guests choose with a dish, like oat milk, an extra shot or spice level." />
      <InfoBox title="How add-ons work" className="mb-5">
        <ul>
          <li>Make a group for each question, like Milk, and put its choices in it, like Oat milk +₹40.</li>
          <li>Say how many guests must or can pick. &quot;Required · pick 1&quot; makes staff and guests choose one.</li>
          <li>Then open a dish and tick the groups it should ask. Priced add-ons print as their own line on the bill.</li>
        </ul>
      </InfoBox>
      <ModifierGroupsManager
        canManage={ctx.can("menu.manage")}
        groups={groups.map((g) => ({
          id: g.id,
          name: g.name,
          min_select: g.min_select,
          max_select: g.max_select,
          sort_order: g.sort_order,
          is_active: g.is_active,
          modifiers: g.modifiers.map((m) => ({ id: m.id, name: m.name, price_paise: m.price_paise, is_active: m.is_active })),
          dishes: g.dishes,
          dish_count: g.dish_count,
        }))}
      />
    </div>
  );
}
