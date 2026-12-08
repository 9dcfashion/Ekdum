import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import {
  addMember,
  asUser,
  createBusiness,
  createDb,
  createUser,
  expectError,
  makeRestaurant,
  type Db,
  type TestBusiness,
} from "@/supabase/tests/harness";
import { planSizeSync, sizeProductName } from "./sizes";

/**
 * The database behaviour the menu manager's actions (lib/menu/actions.ts) rely on,
 * run against the real migrations in PGlite with the same statements the actions
 * send through PostgREST: dish + size rows, the size sync, add-on links, ordering
 * and who may do what.
 */

let db: Db;
let owner: string, captain: string, kitchen: string, writer: string;
let biz: TestBusiness;
let category: string, station: string, group: string;

async function insertDish(user: string, row: Record<string, unknown>): Promise<{ id: string; sku: string | null; barcode: string | null }> {
  const columns = Object.keys(row);
  return asUser(db, user, (s) =>
    s.one<{ id: string; sku: string | null; barcode: string | null }>(
      `insert into public.products (${columns.join(", ")}) values (${columns.map((_, i) => `$${i + 1}`).join(", ")})
       returning id, sku, barcode`,
      Object.values(row),
    ),
  );
}

const dishRow = (over: Record<string, unknown> = {}) => ({
  business_id: biz.id,
  name: "Cold coffee",
  category_id: category,
  food_type: "veg",
  station_id: station,
  gst_rate: 5,
  price_includes_tax: true,
  hsn_code: "996331",
  unit_code: "NOS",
  is_active: true,
  is_menu_item: true,
  has_variants: true,
  sale_price_paise: 12000,
  track_inventory: false,
  menu_sort: 10,
  ...over,
});

function addItems(user: string, orderId: string, items: Record<string, unknown>[]) {
  return asUser(db, user, (s) => s.rpc<{ item_ids: string[] }>("add_order_items", { p_order_id: orderId, p_items: JSON.stringify(items) }));
}

beforeAll(async () => {
  db = await createDb();
  owner = await createUser(db, "owner@menu.in");
  captain = await createUser(db, "captain@menu.in");
  kitchen = await createUser(db, "kitchen@menu.in");
  writer = await createUser(db, "writer@menu.in");
  biz = await createBusiness(db, owner, { prefix: "M" });
  await makeRestaurant(db, biz);
  await addMember(db, biz, captain, "captain");
  await addMember(db, biz, kitchen, "kitchen");
  // A custom role that may edit products but not the menu's add-ons.
  const role = (
    await db.query<{ id: string }>(`insert into public.roles (business_id, name) values ($1, 'Product editor') returning id`, [biz.id])
  ).rows[0].id;
  await db.query(
    `insert into public.role_permissions (role_id, permission) values ($1, 'products.view'), ($1, 'products.manage')`,
    [role],
  );
  await addMember(db, biz, writer, role);

  await asUser(db, owner, async (s) => {
    category = (
      await s.one<{ id: string }>(
        `insert into public.product_categories (business_id, name, sort_order) values ($1, 'Cold drinks', 10) returning id`,
        [biz.id],
      )
    ).id;
    station = (
      await s.one<{ id: string }>(`insert into public.kitchen_stations (business_id, name, sort_order) values ($1, 'Coffee bar', 10) returning id`, [
        biz.id,
      ])
    ).id;
    group = (
      await s.one<{ id: string }>(
        `insert into public.modifier_groups (business_id, name, min_select, max_select, sort_order) values ($1, 'Milk', 0, 1, 10) returning id`,
        [biz.id],
      )
    ).id;
    await s.query(`insert into public.modifiers (business_id, group_id, name, price_paise, sort_order) values ($1, $2, 'Oat milk', 4000, 10)`, [
      biz.id,
      group,
    ]);
  });
});

describe("dishes with sizes", () => {
  it("saves a dish with sizes, sells only the sizes, and keeps sizes with history when removed", async () => {
    // saveDishAction: the main row (a menu card), then one row per size.
    const main = await insertDish(owner, dishRow());
    expect(main.sku).toMatch(/^P\d{4,}$/); // codes come from the database
    const plan = planSizeSync([], [
      { label: "Regular", price_paise: 12000 },
      { label: "Large", price_paise: 15000 },
    ]);
    const sizes: Record<string, string> = {};
    for (const s of plan.insert) {
      sizes[s.label] = (
        await insertDish(
          owner,
          dishRow({ name: sizeProductName("Cold coffee", s.label), variant_of: main.id, variant_label: s.label, has_variants: false, sale_price_paise: s.price_paise, menu_sort: s.sort }),
        )
      ).id;
    }
    await asUser(db, owner, (s) =>
      s.query(
        `insert into public.product_modifier_groups (product_id, group_id, business_id, sort_order) values ($1, $2, $3, 10)
         on conflict (product_id, group_id) do update set sort_order = excluded.sort_order`,
        [main.id, group, biz.id],
      ),
    );

    // The order screen sells a size, with the main dish's name and add-ons.
    const order = await asUser(db, captain, (s) =>
      s.rpc<{ id: string }>("open_order", {
        p: JSON.stringify({ client_uuid: randomUUID(), outlet_id: biz.outletId, order_type: "takeaway", channel: "counter" }),
      }),
    );
    await expectError(addItems(captain, order.id, [{ product_id: main.id, quantity: 1 }]), /choose a size/i);
    const oat = (await db.query<{ id: string }>(`select id from public.modifiers where group_id = $1`, [group])).rows[0].id;
    const added = await addItems(captain, order.id, [{ product_id: sizes.Large, quantity: 1, modifier_ids: [oat] }]);
    const item = (
      await db.query<{ name: string; variant_label: string; station_id: string; unit_price_paise: string }>(
        `select name, variant_label, station_id, unit_price_paise from public.order_items where id = $1`,
        [added.item_ids[0]],
      )
    ).rows[0];
    expect(item).toMatchObject({ name: "Cold coffee", variant_label: "Large", station_id: station });
    expect(Number(item.unit_price_paise)).toBe(15000);

    // Taking both sizes off the menu: the unused one is deleted, the used one is refused (FK) and switched off.
    const removePlan = planSizeSync(
      [
        { id: sizes.Regular, label: "Regular", on_menu: true },
        { id: sizes.Large, label: "Large", on_menu: true },
      ],
      [],
    );
    expect(removePlan.remove).toEqual([sizes.Regular, sizes.Large]);
    await asUser(db, owner, async (s) => {
      expect(await s.query(`delete from public.products where id = $1 returning id`, [sizes.Regular])).toHaveLength(1);
    });
    await expectError(
      asUser(db, owner, (s) => s.query(`delete from public.products where id = $1 returning id`, [sizes.Large])),
      /foreign key/,
    );
    await asUser(db, owner, async (s) => {
      expect(
        await s.query(`update public.products set is_active = false, is_menu_item = false where id = $1 returning id`, [sizes.Large]),
      ).toHaveLength(1);
      expect(
        await s.query(`update public.products set has_variants = false, sale_price_paise = 13000 where id = $1 returning id`, [main.id]),
      ).toHaveLength(1);
    });

    // With no active sizes left, the dish sells on its own; the old size stays for history.
    await addItems(captain, order.id, [{ product_id: main.id, quantity: 1 }]);
    const kept = (await db.query<{ is_active: boolean; is_menu_item: boolean }>(`select is_active, is_menu_item from public.products where id = $1`, [sizes.Large])).rows[0];
    expect(kept).toEqual({ is_active: false, is_menu_item: false });

    // Typing "large" again brings the same row back instead of adding a duplicate.
    const again = planSizeSync(
      [{ id: sizes.Large, label: "Large", on_menu: false }],
      [
        { label: "Regular", price_paise: 12000 },
        { label: "large", price_paise: 16000 },
      ],
    );
    expect(again.update).toEqual([{ id: sizes.Large, label: "large", price_paise: 16000, sort: 20, restore: true }]);
    expect(again.insert.map((s) => s.label)).toEqual(["Regular"]);
  });

  it("refuses a size of a size", async () => {
    const main = await insertDish(owner, dishRow({ name: "Lassi" }));
    const size = await insertDish(owner, dishRow({ name: "Lassi (Small)", variant_of: main.id, variant_label: "Small", has_variants: false }));
    await expectError(
      insertDish(owner, dishRow({ name: "Lassi (Tiny)", variant_of: size.id, variant_label: "Tiny", has_variants: false })),
      /cannot have sizes of its own/,
    );
  });
});

describe("who may change what", () => {
  it("lets a product editor save dishes but not attach add-ons", async () => {
    const dish = await insertDish(writer, dishRow({ name: "Iced tea", has_variants: false }));
    await expectError(
      asUser(db, writer, (s) =>
        s.query(`insert into public.product_modifier_groups (product_id, group_id, business_id) values ($1, $2, $3)`, [dish.id, group, biz.id]),
      ),
      /row-level security/,
    );
    await expectError(
      asUser(db, writer, (s) => s.query(`insert into public.kitchen_stations (business_id, name) values ($1, 'Grill')`, [biz.id])),
      /row-level security/,
    );
  });

  it("lets the kitchen mark dishes sold out but not edit or reorder them", async () => {
    const dish = await insertDish(owner, dishRow({ name: "Brownie", has_variants: false }));
    await asUser(db, kitchen, (s) => s.rpc("set_sold_out", { p_product_ids: [dish.id], p_sold_out: true }));
    const row = (await db.query<{ sold_out_on: string | null }>(`select sold_out_on::text from public.products where id = $1`, [dish.id])).rows[0];
    expect(row.sold_out_on).not.toBeNull();
    await asUser(db, kitchen, async (s) => {
      expect(await s.query(`update public.products set menu_sort = 99 where id = $1 returning id`, [dish.id])).toHaveLength(0);
      expect(await s.query(`update public.product_categories set sort_order = 99 where id = $1 returning id`, [category])).toHaveLength(0);
    });
    await expectError(asUser(db, kitchen, (s) => s.query(`insert into public.products (business_id, name) values ($1, 'x')`, [biz.id])), /row-level security/);
  });

  it("keeps add-on and station names unique per business (the actions map these to form fields)", async () => {
    await expectError(
      asUser(db, owner, (s) => s.query(`insert into public.kitchen_stations (business_id, name) values ($1, 'coffee BAR')`, [biz.id])),
      /kitchen_stations_name_uniq/,
    );
    await expectError(
      asUser(db, owner, (s) => s.query(`insert into public.modifier_groups (business_id, name) values ($1, 'MILK')`, [biz.id])),
      /modifier_groups_name_uniq/,
    );
    await expectError(
      asUser(db, owner, (s) =>
        s.query(`insert into public.modifiers (business_id, group_id, name) values ($1, $2, 'oat milk')`, [biz.id, group]),
      ),
      /modifiers_name_uniq/,
    );
  });
});
