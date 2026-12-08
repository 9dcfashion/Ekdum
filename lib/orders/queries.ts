import "server-only";
import type { AppContext } from "@/lib/auth/context";
import type { FoodType, ItemModifier, ItemStatus, OrderDiscount, OrderStatus } from "@/lib/restaurant/types";
import { orderTotals, type TotalsItem } from "./order-lines";
import type { BoardItem } from "./types";

/**
 * Small server reads for the order screens that the shared loaders
 * (lib/restaurant/queries.ts) do not cover. They use the signed-in user's
 * client, so RLS decides what is visible.
 */

type Ctx = Pick<AppContext, "supabase" | "business">;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHUNK = 100;

function chunks<T>(list: readonly T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Veg / non-veg / egg of products (a size without its own mark takes its main
 * dish's). Unknown products are simply missing from the result.
 */
export async function loadFoodTypes(ctx: Ctx, productIds: readonly (string | null | undefined)[]): Promise<Map<string, FoodType | null>> {
  const ids = [...new Set(productIds.filter((id): id is string => !!id && UUID_RE.test(id)))];
  const result = new Map<string, FoodType | null>();
  if (ids.length === 0) return result;

  type Row = { id: string; food_type: FoodType | null; variant_of: string | null };
  const read = async (list: string[]) => {
    const pages = await Promise.all(
      chunks(list).map((part) =>
        ctx.supabase.from("products").select("id, food_type, variant_of").eq("business_id", ctx.business.id).in("id", part),
      ),
    );
    return pages.flatMap((p) => (p.data ?? []) as Row[]);
  };

  const rows = await read(ids);
  const parentIds = [...new Set(rows.filter((r) => !r.food_type && r.variant_of).map((r) => r.variant_of!))];
  const parents = new Map((parentIds.length > 0 ? await read(parentIds) : []).map((p) => [p.id, p.food_type]));
  for (const r of rows) result.set(r.id, r.food_type ?? (r.variant_of ? (parents.get(r.variant_of) ?? null) : null));
  return result;
}

export interface WaitingOrders {
  /** Order id → its dishes (void ones left out), oldest first. */
  items: Record<string, BoardItem[]>;
  /**
   * Order id → what the guest pays once the order is accepted. Dishes of an order
   * waiting to be accepted are not on any bill yet, so the board's running total
   * would say ₹0; staff need the amount (for example to check a UPI payment).
   */
  totals: Record<string, number>;
}

/** The dishes and the expected total of orders waiting to be accepted (QR / online). */
export async function loadWaitingOrders(ctx: Ctx, orderIds: readonly string[]): Promise<WaitingOrders> {
  const ids = [...new Set(orderIds.filter((id) => UUID_RE.test(id)))];
  const result: WaitingOrders = { items: {}, totals: {} };
  if (ids.length === 0) return result;

  type Row = {
    id: string;
    order_id: string;
    product_id: string | null;
    name: string;
    variant_label: string | null;
    unit_price_paise: number;
    price_includes_tax: boolean;
    gst_rate: number;
    cess_rate: number | null;
    hsn_code: string | null;
    unit_code: string;
    quantity: number;
    modifiers: unknown;
    note: string | null;
    status: ItemStatus;
    bill_no: number;
    is_comp: boolean;
    created_at: string;
  };
  type OrderPart = { id: string; status: OrderStatus; discount: OrderDiscount | null; service_charge_percent: number | string | null };
  const [pages, orderPages] = await Promise.all([
    Promise.all(
      chunks(ids).map((part) =>
        ctx.supabase
          .from("order_items")
          .select(
            "id, order_id, product_id, name, variant_label, unit_price_paise, price_includes_tax, gst_rate, cess_rate, hsn_code, " +
              "unit_code, quantity, modifiers, note, status, bill_no, is_comp, created_at",
          )
          .eq("business_id", ctx.business.id)
          .in("order_id", part)
          .neq("status", "void")
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .limit(2000),
      ),
    ),
    Promise.all(
      chunks(ids).map((part) =>
        ctx.supabase.from("orders").select("id, status, discount, service_charge_percent").eq("business_id", ctx.business.id).in("id", part),
      ),
    ),
  ]);
  if (pages.some((p) => p.error) || orderPages.some((p) => p.error)) throw new Error("Could not load the orders. Please try again.");
  const rows = pages.flatMap((p) => (p.data ?? []) as unknown as Row[]);
  const orders = orderPages.flatMap((p) => (p.data ?? []) as unknown as OrderPart[]);
  const foodTypes = await loadFoodTypes(ctx, rows.map((r) => r.product_id));

  const lines: Record<string, TotalsItem[]> = {};
  for (const r of rows) {
    const modifiers = Array.isArray(r.modifiers) ? (r.modifiers as Partial<ItemModifier>[]).filter((m) => m && typeof m.name === "string" && m.name) : [];
    (result.items[r.order_id] ??= []).push({
      id: r.id,
      name: r.name,
      variant_label: r.variant_label,
      quantity: num(r.quantity),
      modifiers: modifiers.map((m) => String(m.name)),
      note: r.note,
      food_type: r.product_id ? (foodTypes.get(r.product_id) ?? null) : null,
    });
    (lines[r.order_id] ??= []).push({
      id: r.id,
      product_id: r.product_id,
      name: r.name,
      variant_label: r.variant_label,
      unit_price_paise: num(r.unit_price_paise),
      price_includes_tax: r.price_includes_tax !== false,
      gst_rate: num(r.gst_rate),
      cess_rate: num(r.cess_rate),
      hsn_code: r.hsn_code,
      unit_code: r.unit_code || "NOS",
      quantity: num(r.quantity),
      modifiers: modifiers.map((m) => ({
        modifier_id: String(m.modifier_id ?? ""),
        group_id: String(m.group_id ?? ""),
        name: String(m.name),
        price_paise: num(m.price_paise),
      })),
      status: r.status,
      bill_no: num(r.bill_no) || 1,
      is_comp: r.is_comp === true,
    });
  }
  for (const order of orders) {
    result.totals[order.id] = orderTotals(
      lines[order.id] ?? [],
      { status: order.status, discount: order.discount ?? null, service_charge_percent: num(order.service_charge_percent) },
      ctx.business,
    ).totalPaise;
  }
  return result;
}

/** A member's display name (for "KOT by"), or null when it cannot be read. */
export async function loadPersonName(ctx: Ctx, userId: string | null | undefined): Promise<string | null> {
  if (!userId || !UUID_RE.test(userId)) return null;
  const { data } = await ctx.supabase.from("profiles").select("full_name").eq("id", userId).maybeSingle<{ full_name: string | null }>();
  return data?.full_name?.trim() || null;
}
