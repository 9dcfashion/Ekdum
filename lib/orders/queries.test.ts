import { describe, expect, it } from "vitest";
import type { AppContext } from "@/lib/auth/context";
import type { Business } from "@/lib/types/db";
import { loadFoodTypes, loadPersonName, loadWaitingOrders } from "./queries";

/** A stand-in for the Supabase query builder: eq / neq / in filters on canned rows; ordering is ignored. */
type Row = Record<string, unknown>;

function fakeCtx(tables: Record<string, Row[]>) {
  const calls: string[] = [];
  const from = (table: string) => {
    calls.push(table);
    let rows = [...(tables[table] ?? [])];
    let single = false;
    const q = {
      select: () => q,
      eq: (c: string, v: unknown) => ((rows = rows.filter((r) => !(c in r) || r[c] === v)), q),
      neq: (c: string, v: unknown) => ((rows = rows.filter((r) => r[c] !== v)), q),
      in: (c: string, vs: readonly unknown[]) => ((rows = rows.filter((r) => vs.includes(r[c]))), q),
      order: () => q,
      limit: () => q,
      maybeSingle: () => ((single = true), q),
      then: (resolve: (v: { data: unknown; error: null }) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve({ data: single ? (rows[0] ?? null) : rows, error: null }).then(resolve, reject),
    };
    return q;
  };
  const ctx = {
    supabase: { from } as unknown as AppContext["supabase"],
    business: { id: BIZ, gst_scheme: "regular", round_off_enabled: false } as Business,
  };
  return { ctx, calls };
}

const BIZ = "b0000000-0000-4000-8000-000000000001";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const PRODUCTS: Row[] = [
  { id: id(1), business_id: BIZ, food_type: "veg", variant_of: null },
  { id: id(2), business_id: BIZ, food_type: null, variant_of: id(1) },
  { id: id(3), business_id: BIZ, food_type: "egg", variant_of: id(1) },
  { id: id(4), business_id: BIZ, food_type: "non_veg", variant_of: null },
  { id: id(9), business_id: "other", food_type: "veg", variant_of: null },
];

describe("loadFoodTypes", () => {
  it("takes a size's own mark, else its main dish's, and skips other businesses and bad ids", async () => {
    const { ctx } = fakeCtx({ products: PRODUCTS });
    const types = await loadFoodTypes(ctx, [id(2), id(3), id(4), id(9), null, "nope", id(2)]);
    expect(Object.fromEntries(types)).toEqual({ [id(2)]: "veg", [id(3)]: "egg", [id(4)]: "non_veg" });
  });

  it("does not query without ids", async () => {
    const { ctx, calls } = fakeCtx({ products: PRODUCTS });
    expect((await loadFoodTypes(ctx, [null, undefined])).size).toBe(0);
    expect(calls).toEqual([]);
  });
});

describe("loadWaitingOrders", () => {
  const ITEM = { price_includes_tax: true, gst_rate: 5, cess_rate: 0, hsn_code: "996331", unit_code: "NOS", bill_no: 1, is_comp: false };
  const TABLES = {
    products: PRODUCTS,
    orders: [
      { id: id(10), business_id: BIZ, status: "pending", discount: null, service_charge_percent: 0 },
      { id: id(11), business_id: BIZ, status: "pending", discount: { kind: "amount", paise: 5000 }, service_charge_percent: "0" },
      { id: id(12), business_id: BIZ, status: "pending", discount: null, service_charge_percent: 0 },
    ],
    order_items: [
      {
        ...ITEM,
        id: id(20),
        business_id: BIZ,
        order_id: id(10),
        product_id: id(2),
        name: "Cappuccino",
        variant_label: "Large",
        unit_price_paise: 15000,
        quantity: "2",
        modifiers: [{ modifier_id: "m", group_id: "g", name: "Oat milk", price_paise: 4000 }, { bad: true }],
        note: "hot",
        status: "pending",
        created_at: "2026-12-08T10:00:00Z",
      },
      { ...ITEM, id: id(21), business_id: BIZ, order_id: id(10), product_id: null, name: "Water", variant_label: null, unit_price_paise: 2000, quantity: 1, modifiers: null, note: null, status: "void", created_at: "2026-12-08T10:00:01Z" },
      { ...ITEM, id: id(22), business_id: BIZ, order_id: id(11), product_id: id(4), name: "Wrap", variant_label: null, unit_price_paise: 20000, quantity: 1, modifiers: [], note: null, status: "pending", created_at: "2026-12-08T10:00:02Z" },
      { ...ITEM, id: id(23), business_id: BIZ, order_id: id(12), product_id: id(4), name: "Wrap", variant_label: null, unit_price_paise: 20000, quantity: 1, modifiers: [], note: null, status: "void", created_at: "2026-12-08T10:00:03Z" },
    ],
  };

  it("lists the live dishes of each waiting order with add-on names and veg marks", async () => {
    const { ctx } = fakeCtx(TABLES);
    const { items } = await loadWaitingOrders(ctx, [id(10), id(11), "not-a-uuid"]);
    expect(items[id(10)]).toEqual([
      { id: id(20), name: "Cappuccino", variant_label: "Large", quantity: 2, modifiers: ["Oat milk"], note: "hot", food_type: "veg" },
    ]);
    expect(items[id(11)].map((i) => i.food_type)).toEqual(["non_veg"]);
  });

  it("totals what the guest pays once accepted (not ₹0), with add-ons and the order discount", async () => {
    const { ctx } = fakeCtx(TABLES);
    const { totals } = await loadWaitingOrders(ctx, [id(10), id(11), id(12)]);
    // 2 × (₹150 + ₹40 oat milk); the cancelled water is left out.
    expect(totals[id(10)]).toBe(38000);
    // ₹200 wrap − ₹50 discount.
    expect(totals[id(11)]).toBe(15000);
    // Only cancelled dishes left.
    expect(totals[id(12)]).toBe(0);
  });

  it("does not query without ids", async () => {
    const { ctx, calls } = fakeCtx(TABLES);
    expect(await loadWaitingOrders(ctx, [])).toEqual({ items: {}, totals: {} });
    expect(calls).toEqual([]);
  });
});

describe("loadPersonName", () => {
  it("reads a trimmed name, or null", async () => {
    const { ctx } = fakeCtx({ profiles: [{ id: id(30), full_name: "  Ravi  " }] });
    expect(await loadPersonName(ctx, id(30))).toBe("Ravi");
    expect(await loadPersonName(ctx, id(31))).toBeNull();
    expect(await loadPersonName(ctx, null)).toBeNull();
  });
});
