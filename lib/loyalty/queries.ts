import "server-only";
import type { AppContext } from "@/lib/auth/context";
import type { FoodType } from "@/lib/restaurant/types";
import { productLabel } from "./format";
import {
  DEFAULT_PROGRAMME,
  parseBalance,
  parseLedgerEntry,
  parseOverview,
  type LedgerEntry,
  type LoyaltyBalance,
  type LoyaltyOverview,
  type DishOption,
  type LoyaltyProgramme,
  type RewardRow,
} from "./types";

/**
 * Server loaders for reward points. They read as the signed-in user: the
 * programme and rewards are visible to every member, the points history needs
 * customers.view, and the RPCs check their own permissions.
 */

type Ctx = Pick<AppContext, "supabase" | "business" | "can">;

interface ProductRow {
  id: string;
  name: string;
  variant_label: string | null;
  variant_of: string | null;
  sale_price_paise: number | string;
  food_type: FoodType | null;
  is_active: boolean;
}

async function parentsOf(ctx: Ctx, rows: ProductRow[]): Promise<Map<string, { name: string; food_type: FoodType | null }>> {
  const ids = [...new Set(rows.map((r) => r.variant_of).filter((v): v is string => !!v))];
  if (ids.length === 0) return new Map();
  const { data } = await ctx.supabase
    .from("products")
    .select("id, name, food_type")
    .eq("business_id", ctx.business.id)
    .in("id", ids);
  return new Map(
    ((data ?? []) as Array<{ id: string; name: string; food_type: FoodType | null }>).map((p) => [p.id, p]),
  );
}

/** The programme, or the defaults (switched off) when it was never saved. */
export async function loadProgramme(ctx: Ctx): Promise<LoyaltyProgramme> {
  const { data, error } = await ctx.supabase
    .from("loyalty_programs")
    .select("enabled, points_per_100, expiry_months")
    .eq("business_id", ctx.business.id)
    .maybeSingle();
  if (error) throw new Error("Could not load the reward points settings. Please try again.");
  return (data as LoyaltyProgramme | null) ?? DEFAULT_PROGRAMME;
}

/** Every reward (on and off) with its dish; the cost only for users who may see costs. */
export async function loadRewards(ctx: Ctx): Promise<RewardRow[]> {
  const { data, error } = await ctx.supabase
    .from("loyalty_rewards")
    .select("id, name, points, product_id, is_active, sort_order, product:products(id, name, variant_label, variant_of, sale_price_paise, food_type, is_active)")
    .eq("business_id", ctx.business.id)
    .order("points")
    .order("sort_order")
    .order("name")
    .limit(200);
  if (error) throw new Error("Could not load the rewards. Please try again.");
  const rows = (data ?? []) as unknown as Array<{
    id: string;
    name: string;
    points: number;
    product_id: string;
    is_active: boolean;
    product: ProductRow | null;
  }>;

  const parents = await parentsOf(ctx, rows.map((r) => r.product).filter((p): p is ProductRow => !!p));
  const costs = new Map<string, number>();
  if (ctx.can("products.view_cost") && rows.length > 0) {
    const { data: costRows } = await ctx.supabase
      .from("product_costs")
      .select("product_id, purchase_price_paise")
      .eq("business_id", ctx.business.id)
      .in("product_id", rows.map((r) => r.product_id));
    for (const c of (costRows ?? []) as Array<{ product_id: string; purchase_price_paise: number | string }>) {
      const paise = Number(c.purchase_price_paise);
      if (paise > 0) costs.set(c.product_id, paise);
    }
  }

  return rows.map((r) => {
    const p = r.product;
    const parent = p?.variant_of ? parents.get(p.variant_of) : undefined;
    return {
      id: r.id,
      name: r.name,
      points: Number(r.points),
      product_id: r.product_id,
      is_active: r.is_active,
      dish: p ? productLabel(parent?.name ?? p.name, p.variant_label) : "Dish removed",
      dish_on_menu: !!p?.is_active,
      food_type: p?.food_type ?? parent?.food_type ?? null,
      price_paise: Number(p?.sale_price_paise ?? 0),
      cost_paise: costs.get(r.product_id) ?? null,
    };
  });
}

/** Dishes and sizes that can be given as a reward (never a main dish that only has sizes). */
export async function loadRewardDishes(ctx: Ctx): Promise<DishOption[]> {
  const { data, error } = await ctx.supabase
    .from("products")
    .select("id, name, variant_label, variant_of, sale_price_paise, food_type, is_active")
    .eq("business_id", ctx.business.id)
    .eq("is_active", true)
    .eq("has_variants", false)
    .or("is_menu_item.eq.true,variant_of.not.is.null")
    .order("name")
    .limit(1000);
  if (error) throw new Error("Could not load your dishes. Please try again.");
  const rows = (data ?? []) as ProductRow[];
  const parents = await parentsOf(ctx, rows);
  return rows
    .map((p) => {
      const parent = p.variant_of ? parents.get(p.variant_of) : undefined;
      return {
        id: p.id,
        label: productLabel(parent?.name ?? p.name, p.variant_label),
        price_paise: Number(p.sale_price_paise),
        food_type: p.food_type ?? parent?.food_type ?? null,
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label, "en-IN"));
}

/** Figures, top guests and recent activity for the Rewards page (loyalty.manage). */
export async function loadOverview(ctx: Ctx): Promise<LoyaltyOverview> {
  const { data, error } = await ctx.supabase.rpc("loyalty_overview", { p_business_id: ctx.business.id });
  if (error) throw new Error("Could not load the points figures. Please try again.");
  return parseOverview(data);
}

/**
 * A guest's points and their last few changes, for the guest profile. Null
 * when the viewer may not see them (or the guest is not in this business).
 */
export async function loadGuestPoints(
  ctx: Ctx,
  customerId: string,
  historyLimit = 5,
): Promise<{ balance: LoyaltyBalance; history: LedgerEntry[] } | null> {
  const [bal, hist] = await Promise.all([
    ctx.supabase.rpc("loyalty_balance", { p_customer_id: customerId }),
    ctx.supabase
      .from("loyalty_ledger")
      .select("id, kind, delta, note, created_at")
      .eq("business_id", ctx.business.id)
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false })
      .order("id")
      .limit(historyLimit),
  ]);
  if (bal.error) return null;
  return { balance: parseBalance(bal.data), history: (hist.data ?? []).map(parseLedgerEntry) };
}
