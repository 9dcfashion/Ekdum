import { describe, expect, it } from "vitest";
import type { AppContext } from "@/lib/auth/context";
import { addDays, istDateString } from "@/lib/dates";
import type { Business } from "@/lib/types/db";
import { computeOrderBill } from "./bill";
import { loadActiveOrders, loadKitchenTickets, loadOrder, loadOrderMenu, loadTables } from "./queries";

/**
 * A tiny stand-in for the Supabase query builder: it applies eq / is / not / in /
 * gte filters to canned rows (a filter on a column the row does not have
 * passes) and ignores ordering, so these tests cover how the loaders shape and
 * group rows, not SQL.
 */
type Row = Record<string, unknown>;

interface FakeQuery extends PromiseLike<{ data: unknown; error: null }> {
  select(columns: string): FakeQuery;
  eq(column: string, value: unknown): FakeQuery;
  is(column: string, value: unknown): FakeQuery;
  not(column: string, op: string, value: unknown): FakeQuery;
  in(column: string, values: readonly unknown[]): FakeQuery;
  gte(column: string, value: string): FakeQuery;
  or(filter: string): FakeQuery;
  order(column: string, opts?: unknown): FakeQuery;
  limit(n: number): FakeQuery;
  range(from: number, to: number): FakeQuery;
  maybeSingle(): FakeQuery;
}

function fakeSupabase(tables: Record<string, Row[]>) {
  const queried: string[] = [];
  const from = (table: string): FakeQuery => {
    queried.push(table);
    let rows = [...(tables[table] ?? [])];
    let single = false;
    let window: [number, number] | null = null;
    const has = (r: Row, c: string) => Object.prototype.hasOwnProperty.call(r, c);
    const q: FakeQuery = {
      select: () => q,
      eq: (c, v) => ((rows = rows.filter((r) => !has(r, c) || r[c] === v)), q),
      is: (c, v) => ((rows = rows.filter((r) => (r[c] ?? null) === v)), q),
      not: (c, _op, v) => ((rows = rows.filter((r) => (r[c] ?? null) !== v)), q),
      in: (c, vs) => ((rows = rows.filter((r) => !has(r, c) || vs.includes(r[c]))), q),
      gte: (c, v) => ((rows = rows.filter((r) => !has(r, c) || String(r[c]) >= v)), q),
      or: () => q,
      order: () => q,
      limit: () => q,
      range: (a, b) => ((window = [a, b]), q),
      maybeSingle: () => ((single = true), q),
      then: (resolve, reject) => {
        const data = single ? (rows[0] ?? null) : window ? rows.slice(window[0], window[1] + 1) : rows;
        return Promise.resolve({ data, error: null as null }).then(resolve, reject);
      },
    };
    return q;
  };
  return { client: { from }, queried };
}

const BIZ = "b0000000-0000-4000-8000-000000000001";
const OUTLET = "c0000000-0000-4000-8000-000000000001";
const ORDER_ID = "d0000000-0000-4000-8000-000000000001";
const STATION_BAR = "e0000000-0000-4000-8000-000000000001";
const STATION_PASTRY = "e0000000-0000-4000-8000-000000000002";

function ctxFor(tables: Record<string, Row[]>, perms: string[] = ["orders.take", "inventory.view"]) {
  const fake = fakeSupabase(tables);
  const ctx = {
    supabase: fake.client as unknown as AppContext["supabase"],
    business: { id: BIZ, gst_scheme: "regular", round_off_enabled: true } as Business,
    can: (p: string | readonly string[]) => (Array.isArray(p) ? p : [p]).some((x) => perms.includes(x)),
  } as Pick<AppContext, "supabase" | "business" | "can">;
  return { ctx, queried: fake.queried };
}

const today = istDateString();

const product = (over: Row): Row => ({
  description: null,
  category_id: null,
  food_type: "veg",
  image_path: null,
  station_id: null,
  variant_of: null,
  variant_label: null,
  has_variants: false,
  menu_sort: 0,
  sold_out_on: null,
  sale_price_paise: 10000,
  price_includes_tax: true,
  gst_rate: 5,
  unit_code: "PCS",
  track_inventory: false,
  is_active: true,
  is_menu_item: true,
  ...over,
});

describe("loadOrderMenu", () => {
  it("groups dishes by category with sizes, add-ons, sold-out and stock", async () => {
    const { ctx } = ctxFor({
      product_categories: [
        { id: "cat-food", name: "Food", parent_id: null, sort_order: 2 },
        { id: "cat-sandwich", name: "Sandwiches", parent_id: "cat-food", sort_order: 1 },
        { id: "cat-coffee", name: "Coffee", parent_id: null, sort_order: 1 },
        { id: "cat-empty", name: "Desserts", parent_id: null, sort_order: 0 },
      ],
      products: [
        product({ id: "p-capp", name: "Cappuccino", category_id: "cat-coffee", menu_sort: 2, sold_out_on: addDays(today, -1) }),
        product({ id: "p-esp", name: "Espresso", category_id: "cat-coffee", menu_sort: 1, sold_out_on: today }),
        product({ id: "p-latte", name: "Latte", category_id: "cat-coffee", menu_sort: 3, has_variants: true }),
        product({ id: "p-latte-r", name: "Latte", variant_of: "p-latte", variant_label: "Regular", sale_price_paise: 16000, is_menu_item: false }),
        product({ id: "p-latte-l", name: "Latte", variant_of: "p-latte", variant_label: "Large", sale_price_paise: 20000, sold_out_on: today, menu_sort: 1 }),
        product({ id: "p-old", name: "Old dish", category_id: "cat-coffee", has_variants: true }),
        product({ id: "p-veg", name: "Veg sandwich", category_id: "cat-sandwich", food_type: "veg" }),
        product({ id: "p-cookie", name: "Cookie", track_inventory: true, food_type: "egg" }),
        product({ id: "p-hidden", name: "Shampoo", is_menu_item: false }),
      ],
      product_modifier_groups: [
        { product_id: "p-latte", group_id: "g-milk", sort_order: 2 },
        { product_id: "p-latte", group_id: "g-extra", sort_order: 1 },
        { product_id: "p-capp", group_id: "g-milk", sort_order: 0 },
        { product_id: "p-capp", group_id: "g-empty", sort_order: 0 },
      ],
      modifier_groups: [
        { id: "g-milk", name: "Milk", min_select: 0, max_select: 1, sort_order: 1 },
        { id: "g-extra", name: "Extras", min_select: 0, max_select: null, sort_order: 2 },
        { id: "g-empty", name: "Nothing yet", min_select: 1, max_select: 1, sort_order: 3 },
      ],
      modifiers: [
        { id: "m-oat", group_id: "g-milk", name: "Oat milk", price_paise: 3000, sort_order: 1 },
        { id: "m-soy", group_id: "g-milk", name: "Soy milk", price_paise: "2500", sort_order: 0 },
        { id: "m-shot", group_id: "g-extra", name: "Extra shot", price_paise: 4000, sort_order: 0 },
      ],
      stock_levels: [{ product_id: "p-cookie", outlet_id: OUTLET, quantity: 7 }],
    });

    const menu = await loadOrderMenu(ctx, OUTLET);
    expect(menu.today).toBe(today);
    expect(menu.categories.map((c) => [c.name, c.dishes.map((d) => d.name)])).toEqual([
      ["Coffee", ["Espresso", "Cappuccino", "Latte"]],
      ["Sandwiches", ["Veg sandwich"]],
      ["Other", ["Cookie"]],
    ]);
    const [espresso, cappuccino, latte] = menu.categories[0].dishes;
    expect(espresso.sold_out).toBe(true);
    expect(cappuccino.sold_out).toBe(false);
    expect(cappuccino.modifier_group_ids).toEqual(["g-milk"]);
    expect(latte).toMatchObject({ has_variants: true, from_price_paise: 16000, sold_out: false, modifier_group_ids: ["g-extra", "g-milk"] });
    expect(latte.variants.map((v) => [v.variant_label, v.sale_price_paise, v.sold_out])).toEqual([
      ["Regular", 16000, false],
      ["Large", 20000, true],
    ]);
    expect(menu.categories[2].dishes[0]).toMatchObject({ food_type: "egg", stock: 7 });
    expect(menu.categories.flatMap((c) => c.dishes).some((d) => d.id === "p-old")).toBe(false);
    expect(menu.modifier_groups.map((g) => [g.name, g.modifiers.map((m) => `${m.name} ${m.price_paise}`)])).toEqual([
      ["Milk", ["Soy milk 2500", "Oat milk 3000"]],
      ["Extras", ["Extra shot 4000"]],
    ]);
  });

  it("marks every size sold out when the main dish is sold out today (the database refuses them)", async () => {
    const { ctx } = ctxFor({
      products: [
        product({ id: "p-shake", name: "Shake", has_variants: true, sold_out_on: today }),
        product({ id: "p-shake-r", name: "Shake", variant_of: "p-shake", variant_label: "Regular", is_menu_item: false }),
        product({ id: "p-shake-l", name: "Shake", variant_of: "p-shake", variant_label: "Large", is_menu_item: false }),
      ],
    });
    const [shake] = (await loadOrderMenu(ctx, OUTLET)).categories[0].dishes;
    expect(shake.sold_out).toBe(true);
    expect(shake.variants.map((v) => v.sold_out)).toEqual([true, true]);
  });

  it("calls a menu without categories just 'Menu' and hides stock without inventory access", async () => {
    const { ctx, queried } = ctxFor(
      {
        products: [product({ id: "p-cookie", name: "Cookie", track_inventory: true })],
        stock_levels: [{ product_id: "p-cookie", quantity: 7 }],
      },
      ["orders.take"],
    );
    const menu = await loadOrderMenu(ctx, OUTLET);
    expect(menu.categories).toEqual([{ id: null, name: "Menu", dishes: [expect.objectContaining({ name: "Cookie", stock: null })] }]);
    expect(queried).not.toContain("stock_levels");
  });
});

const item = (over: Row): Row => ({
  id: `i-${Math.random().toString(36).slice(2)}`,
  product_id: "p-capp",
  name: "Cappuccino",
  variant_label: null,
  unit_price_paise: 18000,
  price_includes_tax: true,
  gst_rate: 5,
  cess_rate: 0,
  hsn_code: "996331",
  unit_code: "PCS",
  quantity: 1,
  modifiers: [],
  status: "sent",
  bill_no: 1,
  is_comp: false,
  created_at: "2026-12-08T10:00:00+00:00",
  ...over,
});

const order = (over: Row): Row => ({
  id: ORDER_ID,
  business_id: BIZ,
  outlet_id: OUTLET,
  order_date: today,
  order_no: 1,
  order_type: "dine_in",
  channel: "captain",
  status: "open",
  table_id: null,
  guests: 2,
  customer_name: null,
  customer_phone: null,
  note: null,
  discount: null,
  service_charge_percent: 0,
  captain_id: null,
  created_at: "2026-12-08T10:00:00+00:00",
  ready_at: null,
  billed_at: null,
  settled_at: null,
  handed_over_at: null,
  payment_claimed_at: null,
  items: [],
  ...over,
});

describe("loadActiveOrders", () => {
  it("summarises open orders and keeps paid ones only while something is left to hand over", async () => {
    const items = [
      item({ quantity: 2, modifiers: [{ modifier_id: "m", group_id: "g", name: "Extra shot", price_paise: 4000 }] }),
      item({ status: "void" }),
      item({ status: "new", name: "Brownie", unit_price_paise: 15000, created_at: "2026-12-08T10:05:00+00:00" }),
    ];
    const { ctx } = ctxFor({
      dining_tables: [{ id: "t-4", name: "T4" }],
      orders: [
        order({ table_id: "t-4", discount: { kind: "percent", percent: 10 }, service_charge_percent: "5.00", items }),
        order({ id: "o-done", order_no: 2, status: "settled", items: [item({ status: "served" })] }),
        order({ id: "o-pickup", order_no: 3, status: "settled", order_type: "takeaway", items: [item({ status: "ready" }), item({ status: "served" })] }),
        // Paid at the table: the table is free again, so the order leaves the board even with food not marked served.
        order({ id: "o-table-paid", order_no: 4, status: "settled", table_id: "t-4", items: [item({ status: "ready" })] }),
      ],
    });
    const orders = await loadActiveOrders(ctx, OUTLET);
    expect(orders.map((o) => o.order_no)).toEqual([1, 3]);
    const [open, pickup] = orders;
    expect(open).toMatchObject({ table_name: "T4", item_count: 2, status_counts: { sent: 1, new: 1 } });
    const expected = computeOrderBill(
      items.map((i) => ({ ...(i as unknown as Parameters<typeof computeOrderBill>[0][number]) })),
      { chargeTax: true, roundOff: true, discount: { kind: "percent", percent: 10 }, serviceChargePercent: 5 },
    ).totals.totalPaise;
    expect(open.total_paise).toBe(expected);
    expect(pickup).toMatchObject({ status: "settled", table_name: null, status_counts: { ready: 1, served: 1 } });
  });
});

describe("loadTables", () => {
  it("orders tables by area and name, and keeps an inactive table only while it has an order", async () => {
    const { ctx } = ctxFor({
      dining_areas: [
        { id: "a-garden", name: "Garden", sort_order: 2, is_active: true },
        { id: "a-inside", name: "Inside", sort_order: 1, is_active: true },
      ],
      dining_tables: [
        { id: "t-10", area_id: "a-inside", name: "T10", seats: 4, sort_order: 0, is_active: true },
        { id: "t-2", area_id: "a-inside", name: "T2", seats: 2, sort_order: 0, is_active: true },
        { id: "t-g1", area_id: "a-garden", name: "G1", seats: 6, sort_order: 0, is_active: true },
        { id: "t-bar", area_id: null, name: "Bar 1", seats: 1, sort_order: 0, is_active: true },
        { id: "t-old", area_id: "a-inside", name: "T99", seats: 4, sort_order: 0, is_active: false },
        { id: "t-moved", area_id: "a-inside", name: "T98", seats: 4, sort_order: 5, is_active: false },
      ],
      orders: [order({ table_id: "t-moved", items: [item({ status: "new" }), item({})] })],
    });
    const plan = await loadTables(ctx, OUTLET);
    expect(plan.areas.map((a) => a.name)).toEqual(["Inside", "Garden"]);
    expect(plan.tables.map((t) => t.name)).toEqual(["T2", "T10", "T98", "G1", "Bar 1"]);
    expect(plan.tables[2].order).toMatchObject({ id: ORDER_ID, item_count: 2, unsent_count: 1, total_paise: 36000 });
    expect(plan.tables[0].order).toBeNull();
  });
});

describe("loadKitchenTickets", () => {
  const kitchenItem = (over: Row): Row =>
    item({
      kot_id: "k-1",
      outlet_id: OUTLET,
      station_id: STATION_BAR,
      sent_at: new Date(Date.now() - 5 * 60_000).toISOString(),
      ready_at: null,
      note: null,
      kot: { id: "k-1", kot_no: 41, created_at: new Date(Date.now() - 12 * 60_000).toISOString() },
      order: { id: ORDER_ID, order_no: 7, order_type: "dine_in", channel: "captain", status: "open", table_id: "t-4", customer_name: null, note: "Window seat" },
      ...over,
    });

  it("groups items by KOT, oldest first, and skips cancelled orders", async () => {
    const older = { id: "k-0", kot_no: 39, created_at: new Date(Date.now() - 30 * 60_000).toISOString() };
    const { ctx } = ctxFor({
      dining_tables: [{ id: "t-4", name: "T4" }],
      order_items: [
        kitchenItem({ name: "Latte", variant_label: "Large", modifiers: [{ modifier_id: "m", group_id: "g", name: "Oat milk", price_paise: 3000 }] }),
        kitchenItem({ name: "Espresso", status: "ready" }),
        kitchenItem({ kot_id: "k-0", kot: older, name: "Brownie", status: "ready", station_id: STATION_PASTRY }),
        kitchenItem({ kot_id: "k-x", kot: { id: "k-x", kot_no: 40, created_at: older.created_at }, order: { id: "o-x", order_no: 9, status: "cancelled" } }),
        kitchenItem({ status: "served" }),
      ],
    });
    const tickets = await loadKitchenTickets(ctx, OUTLET);
    expect(tickets.map((t) => [t.kot_no, t.items.map((i) => i.name), t.all_ready])).toEqual([
      [39, ["Brownie"], true],
      [41, ["Latte", "Espresso"], false],
    ]);
    expect(tickets[1]).toMatchObject({ order_no: 7, table_name: "T4", order_note: "Window seat", age_minutes: 12 });
    expect(tickets[1].items[0].modifiers).toEqual(["Oat milk"]);

    const pastry = await loadKitchenTickets(ctx, OUTLET, STATION_PASTRY);
    expect(pastry.map((t) => t.kot_no)).toEqual([39]);

    // A station id that is not a uuid (a mistyped URL) shows every station instead of failing.
    const anyStation = await loadKitchenTickets(ctx, OUTLET, "not-a-station");
    expect(anyStation.map((t) => t.kot_no)).toEqual([39, 41]);
  });
});

describe("loadOrder", () => {
  it("returns null for an id that is not a uuid without querying", async () => {
    const { ctx, queried } = ctxFor({});
    expect(await loadOrder(ctx, "not-a-uuid")).toBeNull();
    expect(queried).toEqual([]);
  });

  it("normalises numbers, the discount and the table", async () => {
    const { ctx } = ctxFor({
      orders: [order({ table_id: "t-4", order_no: "12", service_charge_percent: "7.50", discount: { kind: "amount", paise: "2500" } })],
      order_items: [item({ order_id: ORDER_ID, quantity: "1.500", gst_rate: "5.00", bill_no: "2", modifiers: null })],
      kots: [{ id: "k-1", order_id: ORDER_ID, kot_no: "3" }],
      order_bills: [],
      dining_tables: [{ id: "t-4", name: "T4", seats: "4", area_id: "a-1", area: { name: "Inside" } }],
    });
    const detail = await loadOrder(ctx, ORDER_ID);
    expect(detail?.order).toMatchObject({ order_no: 12, service_charge_percent: 7.5, discount: { kind: "amount", paise: 2500 } });
    expect(detail?.items[0]).toMatchObject({ quantity: 1.5, gst_rate: 5, bill_no: 2, modifiers: [] });
    expect(detail?.kots[0].kot_no).toBe(3);
    expect(detail?.table).toEqual({ id: "t-4", name: "T4", seats: 4, area_id: "a-1", area_name: "Inside" });
  });
});
