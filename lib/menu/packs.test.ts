import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { FOOD_TYPES } from "@/lib/restaurant/types";
import { asUser, createDb, createUser, expectError, type Db, type Session } from "@/supabase/tests/harness";
import { MAX_SIZES, MIN_SIZES, sizeKey, sizeProductName } from "./sizes";
import {
  MENU_PACKS,
  STARTER_DISH_DEFAULTS,
  findMenuPack,
  menuNameKey,
  missingPackDishes,
  packDishCount,
  starterDishRow,
  starterSizeRows,
} from "./packs";
import { SORT_STEP } from "./sort";

describe("starter menu packs", () => {
  it("has the five packs onboarding and the Menu page offer", () => {
    expect(MENU_PACKS.map((p) => p.key)).toEqual(["cafe", "qsr", "bakery", "tiffin", "chinese"]);
    for (const pack of MENU_PACKS) {
      expect(pack.label.trim()).not.toBe("");
      expect(pack.description.trim()).not.toBe("");
      expect(findMenuPack(pack.key)).toBe(pack);
    }
    expect(findMenuPack("nope")).toBeUndefined();
  });

  it.each(MENU_PACKS.map((p) => [p.key, p] as const))("%s: 8 to 14 dishes, unique names, valid prices and food types", (_key, pack) => {
    const count = packDishCount(pack);
    expect(count).toBeGreaterThanOrEqual(8);
    expect(count).toBeLessThanOrEqual(14);

    const categories = pack.categories.map((c) => menuNameKey(c.name));
    expect(new Set(categories).size).toBe(categories.length);

    const names = pack.categories.flatMap((c) => c.dishes.map((d) => menuNameKey(d.name)));
    expect(new Set(names).size).toBe(names.length);

    for (const category of pack.categories) {
      expect(category.name.length).toBeGreaterThan(0);
      expect(category.name.length).toBeLessThanOrEqual(100);
      expect(category.dishes.length).toBeGreaterThan(0);
      for (const dish of category.dishes) {
        // Dish names fit the menu editor (120) and do not look like a size ("Dish (Size)").
        expect(dish.name.trim()).toBe(dish.name);
        expect(dish.name.length).toBeLessThanOrEqual(120);
        expect(dish.name).not.toMatch(/[()]/);
        expect(FOOD_TYPES).toContain(dish.food_type);
        expect(Number.isInteger(dish.price_paise)).toBe(true);
        expect(dish.price_paise).toBeGreaterThan(0);
        expect((dish.description ?? "").length).toBeLessThanOrEqual(300);
        if (dish.sizes) {
          expect(dish.sizes.length).toBeGreaterThanOrEqual(Math.max(2, MIN_SIZES));
          expect(dish.sizes.length).toBeLessThanOrEqual(MAX_SIZES);
          const labels = dish.sizes.map((s) => sizeKey(s.label));
          expect(new Set(labels).size).toBe(labels.length);
          for (const size of dish.sizes) {
            expect(size.label.length).toBeGreaterThan(0);
            expect(size.label.length).toBeLessThanOrEqual(40);
            expect(Number.isInteger(size.price_paise)).toBe(true);
            expect(size.price_paise).toBeGreaterThan(0);
            expect(sizeProductName(dish.name, size.label).length).toBeLessThanOrEqual(200);
          }
          // The main dish row carries the lowest size price for lists.
          expect(dish.price_paise).toBe(Math.min(...dish.sizes.map((s) => s.price_paise)));
        }
      }
    }
  });

  it("marks meat, egg and veg dishes the way a guest expects", () => {
    const all = MENU_PACKS.flatMap((p) => p.categories.flatMap((c) => c.dishes));
    for (const dish of all) {
      if (/chicken|mutton|fish|prawn/i.test(dish.name)) expect(dish.food_type).toBe("non_veg");
      else if (/\begg\b/i.test(dish.name) && !/eggless/i.test(dish.name)) expect(dish.food_type).toBe("egg");
      if (/paneer|aloo|veg\b|eggless/i.test(dish.name)) expect(dish.food_type).toBe("veg");
    }
    // Every pack offers something for vegetarians.
    for (const pack of MENU_PACKS) {
      expect(pack.categories.some((c) => c.dishes.some((d) => d.food_type === "veg"))).toBe(true);
    }
  });

  it("uses the restaurant GST defaults", () => {
    expect(STARTER_DISH_DEFAULTS).toMatchObject({
      gst_rate: 5,
      price_includes_tax: true,
      hsn_code: "996331",
      unit_code: "PCS",
      track_inventory: false,
      is_menu_item: true,
    });
  });
});

describe("missingPackDishes", () => {
  const cafe = findMenuPack("cafe")!;

  it("returns the whole pack for an empty menu", () => {
    const missing = missingPackDishes(cafe, []);
    expect(missing.map((c) => c.name)).toEqual(cafe.categories.map((c) => c.name));
    expect(missing.reduce((n, c) => n + c.dishes.length, 0)).toBe(packDishCount(cafe));
  });

  it("skips dishes whose name exists, ignoring case and spacing, and drops emptied sections", () => {
    const missing = missingPackDishes(cafe, ["  masala   CHAI ", "Iced Lemon Tea", "Espresso"]);
    expect(missing.find((c) => c.name === "Tea")).toBeUndefined();
    expect(missing.find((c) => c.name === "Coffee")?.dishes.map((d) => d.name)).toEqual(["Cappuccino", "Café Latte", "Cold Coffee"]);
  });

  it("adds nothing the second time", () => {
    const names = cafe.categories.flatMap((c) => c.dishes.map((d) => d.name));
    expect(missingPackDishes(cafe, names)).toEqual([]);
  });

  it("keeps a dish that another pack already added out (shared names like Cold Coffee)", () => {
    const bakery = findMenuPack("bakery")!;
    const afterCafe = cafe.categories.flatMap((c) => c.dishes.map((d) => d.name));
    const missing = missingPackDishes(bakery, afterCafe).flatMap((c) => c.dishes.map((d) => d.name));
    expect(missing).not.toContain("Cold Coffee");
    expect(missing).not.toContain("Masala Chai");
    expect(missing).toContain("Black Forest Cake");
  });
});

describe("starter dish rows", () => {
  const at = { category_id: "cat-1", station_id: "st-1", menu_sort: 30 };

  it("makes a plain dish sellable at its price, with the restaurant defaults", () => {
    const row = starterDishRow({ name: "Masala Chai", price_paise: 6000, food_type: "veg" }, at);
    expect(row).toMatchObject({ ...STARTER_DISH_DEFAULTS, name: "Masala Chai", sale_price_paise: 6000 });
    expect(row).toMatchObject({ has_variants: false, description: null, category_id: "cat-1", station_id: "st-1", menu_sort: 30 });
  });

  it("makes a dish with sizes a menu card plus one row per size", () => {
    const cappuccino = findMenuPack("cafe")!.categories[0].dishes.find((d) => d.name === "Cappuccino")!;
    expect(starterDishRow(cappuccino, at)).toMatchObject({ has_variants: true, sale_price_paise: 16000 });
    const sizes = starterSizeRows(cappuccino, "main-1", { category_id: "cat-1", station_id: "st-1" });
    expect(sizes.map((s) => [s.name, s.variant_label, s.sale_price_paise, s.menu_sort])).toEqual([
      ["Cappuccino (Regular)", "Regular", 16000, SORT_STEP],
      ["Cappuccino (Large)", "Large", 20000, 2 * SORT_STEP],
    ]);
    for (const size of sizes) expect(size).toMatchObject({ ...STARTER_DISH_DEFAULTS, variant_of: "main-1", has_variants: false, food_type: "veg" });
    expect(starterSizeRows({ name: "Espresso", food_type: "veg" }, "main-2", { category_id: null, station_id: null })).toEqual([]);
  });
});

/**
 * The writes of café onboarding, run against the real migrations in PGlite as the
 * owner (RLS on) before setup is finished: the business, the café outlet with its
 * kitchen and tables (app/onboarding/actions.ts), then every starter menu the way
 * addMenuPackAction sends it. Finally the new menu takes an order.
 */
describe("café onboarding in the database", () => {
  let db: Db;
  let owner: string;
  let businessId: string;
  let outletId: string;
  let stationId: string;

  async function insertRow(s: Session, table: string, row: Record<string, unknown>): Promise<string> {
    const columns = Object.keys(row);
    const placeholders = columns.map((_, i) => `$${i + 1}`).join(", ");
    const inserted = await s.one<{ id: string }>(`insert into public.${table} (${columns.join(", ")}) values (${placeholders}) returning id`, Object.values(row));
    return inserted.id;
  }

  /** What addMenuPackAction does for one pack (categories, missing dishes, sizes). */
  async function addPack(key: string): Promise<number> {
    const pack = findMenuPack(key)!;
    return asUser(db, owner, async (s) => {
      const names = await s.query<{ name: string }>(`select name from public.products where business_id = $1 and variant_of is null`, [businessId]);
      const missing = missingPackDishes(
        pack,
        names.map((r) => r.name),
      );
      const categories = await s.query<{ id: string; name: string }>(
        `select id, name from public.product_categories where business_id = $1 and parent_id is null`,
        [businessId],
      );
      const categoryIds = new Map(categories.map((c) => [menuNameKey(c.name), c.id]));
      let added = 0;
      for (const [i, category] of missing.entries()) {
        let categoryId = categoryIds.get(menuNameKey(category.name));
        if (!categoryId) {
          categoryId = await insertRow(s, "product_categories", {
            business_id: businessId,
            name: category.name,
            sort_order: (categories.length + i + 1) * SORT_STEP,
            created_by: owner,
          });
          categoryIds.set(menuNameKey(category.name), categoryId);
        }
        for (const [j, dish] of category.dishes.entries()) {
          const where = { category_id: categoryId, station_id: stationId };
          const mainId = await insertRow(s, "products", {
            ...starterDishRow(dish, { ...where, menu_sort: (j + 1) * SORT_STEP }),
            business_id: businessId,
            created_by: owner,
          });
          for (const size of starterSizeRows(dish, mainId, where)) {
            await insertRow(s, "products", { ...size, business_id: businessId, created_by: owner });
          }
          added += 1;
        }
      }
      return added;
    });
  }

  beforeAll(async () => {
    db = await createDb();
    owner = await createUser(db, "cafe-owner@example.com", "Cafe Owner");
  }, 120_000);

  it("creates the café, its outlet, a kitchen station and tables before setup is finished", async () => {
    await asUser(db, owner, async (s) => {
      businessId = await s.rpc<string>("create_business", {
        p: JSON.stringify({ legal_name: "Brew and Bun LLP", gst_scheme: "regular", gstin: "27AAPFU0939F1ZV", state_code: "27", business_type: "restaurant" }),
      });
      await s.query(`update public.businesses set fssai_number = $2 where id = $1`, [businessId, "11521999000012"]);
      outletId = await insertRow(s, "outlets", {
        business_id: businessId,
        name: "Main Café",
        state_code: "27",
        kind: "restaurant",
        service_mode: "table",
        created_by: owner,
      });
      stationId = await insertRow(s, "kitchen_stations", { business_id: businessId, name: "Kitchen", sort_order: 10, created_by: owner });
      await s.query(
        `insert into public.dining_tables (business_id, outlet_id, name, seats, sort_order, created_by)
         select $1, $2, 'T' || n, 4, n * 10, $3 from generate_series(1, 4) n`,
        [businessId, outletId, owner],
      );
    });
    const business = await db.query<{ business_type: string; fssai_number: string; onboarding_completed_at: string | null }>(
      `select business_type, fssai_number, onboarding_completed_at from public.businesses where id = $1`,
      [businessId],
    );
    expect(business.rows[0]).toMatchObject({ business_type: "restaurant", fssai_number: "11521999000012", onboarding_completed_at: null });
    const tables = await db.query<{ name: string }>(`select name from public.dining_tables where outlet_id = $1 order by sort_order`, [outletId]);
    expect(tables.rows.map((t) => t.name)).toEqual(["T1", "T2", "T3", "T4"]);
  });

  it("refuses an FSSAI number that is not 14 digits", async () => {
    await expectError(
      asUser(db, owner, (s) => s.query(`update public.businesses set fssai_number = '12345' where id = $1`, [businessId])),
      /check constraint|violates/i,
    );
  });

  it("adds every starter menu, skipping dishes already on the menu", async () => {
    const unique = new Set<string>();
    for (const pack of MENU_PACKS) {
      const expected = missingPackDishes(pack, unique).reduce((n, c) => n + c.dishes.length, 0);
      for (const c of pack.categories) for (const d of c.dishes) unique.add(d.name);
      expect(await addPack(pack.key)).toBe(expected);
    }
    // A second tap adds nothing.
    expect(await addPack("cafe")).toBe(0);

    const mains = await db.query<{ name: string; has_variants: boolean; sku: string | null; sizes: number; station_id: string }>(
      `select p.name, p.has_variants, p.sku, p.station_id,
              (select count(*)::int from public.products v where v.variant_of = p.id) as sizes
         from public.products p where p.business_id = $1 and p.variant_of is null`,
      [businessId],
    );
    expect(mains.rows).toHaveLength(unique.size);
    for (const main of mains.rows) {
      expect(main.sku).toBeTruthy();
      expect(main.station_id).toBe(stationId);
      if (main.has_variants) expect(main.sizes).toBeGreaterThanOrEqual(2);
      else expect(main.sizes).toBe(0);
    }
  });

  it("takes an order from the starter menu: a size and a plain dish, at their own price and 5% GST", async () => {
    const product = async (name: string) =>
      (await db.query<{ id: string }>(`select id from public.products where business_id = $1 and name = $2`, [businessId, name])).rows[0].id;
    const [large, espresso, cappuccino] = await Promise.all([product("Cappuccino (Large)"), product("Espresso"), product("Cappuccino")]);

    const order = await asUser(db, owner, (s) =>
      s.rpc<{ id: string }>("open_order", {
        p: JSON.stringify({ client_uuid: randomUUID(), outlet_id: outletId, order_type: "takeaway", channel: "counter" }),
      }),
    );
    const add = (items: Array<Record<string, unknown>>) =>
      asUser(db, owner, (s) => s.rpc<{ item_ids: string[] }>("add_order_items", { p_order_id: order.id, p_items: JSON.stringify(items) }));

    const added = await add([
      { product_id: large, quantity: 1 },
      { product_id: espresso, quantity: 2 },
    ]);
    expect(added.item_ids).toHaveLength(2);
    const items = await db.query<{ name: string; variant_label: string | null; unit_price_paise: string; gst_rate: string; station_id: string }>(
      `select name, variant_label, unit_price_paise, gst_rate, station_id from public.order_items where order_id = $1 order by unit_price_paise desc`,
      [order.id],
    );
    expect(items.rows.map((i) => [i.name, i.variant_label, Number(i.unit_price_paise), Number(i.gst_rate), i.station_id])).toEqual([
      ["Cappuccino", "Large", 20000, 5, stationId],
      ["Espresso", null, 12000, 5, stationId],
    ]);

    // The menu card itself is never sold: the guest has to pick a size.
    await expectError(add([{ product_id: cappuccino, quantity: 1 }]), /Choose a size/);
  });
});
