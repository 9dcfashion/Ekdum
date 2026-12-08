import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import {
  asAnon,
  asService,
  asUser,
  createBusiness,
  createDb,
  createDish,
  createUser,
  makeRestaurant,
  type Db,
  type TestBusiness,
} from "./harness";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let db: Db;
let owner: string, outsider: string;
let biz: TestBusiness, other: TestBusiness;
let outlet2: string;
let bar: string;
// Dishes
let chai: string, sandwich: string, latte: string, latteRegular: string, latteLarge: string;
let soldOut: string, soldOutParent: string, soldOutSize: string, retired: string, notOnMenu: string, otherDish: string;
// Add-ons
let regularMilk: string, oatMilk: string, extraShot: string, cream: string, syrup: string, offAddOn: string, cheese: string;
// Tables (qr tokens are looked up by id)
const tables: Record<string, string> = {};

const SLUG = "brew-and-bun";
const SLUG2 = "brew-and-bun-andheri";
const OTHER_SLUG = "other-place";
const PLACE = "public.place_public_order(jsonb)";
const STATUS = "public.public_order_status(text)";
const CLAIM = "public.claim_upi_payment(text)";

// ── helpers ─────────────────────────────────────────────────────────────────

interface Placed {
  order_token: string;
  order_no: number;
  status: string;
  replayed: boolean;
}

async function tokenOf(tableId: string): Promise<string> {
  return (await db.query<{ qr_token: string }>(`select qr_token from public.dining_tables where id = $1`, [tableId])).rows[0].qr_token;
}

async function addTable(business: TestBusiness, outletId: string, name: string, active = true): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into public.dining_tables (business_id, outlet_id, name, is_active) values ($1, $2, $3, $4) returning id`,
    [business.id, outletId, name, active],
  );
  return r.rows[0].id;
}

type Body = Record<string, unknown>;

/** A guest request: one chai at the counter-less web menu unless told otherwise. */
function body(over: Body = {}): Body {
  return {
    client_uuid: randomUUID(),
    slug: SLUG,
    items: [{ product_id: chai, quantity: 1 }],
    guest: { name: "Neha", phone: "+919829012345" },
    ...over,
  };
}

async function atTable(tableKey: string, over: Body = {}): Promise<Body> {
  return body({ table_token: await tokenOf(tables[tableKey]), guest: { name: "Neha" }, ...over });
}

function place(p: Body): Promise<Placed> {
  return asService(db, (s) => s.rpc<Placed>("place_public_order", { p: JSON.stringify(p) }));
}

function status(token: string): Promise<Row | null> {
  return asService(db, (s) => s.rpc<Row | null>("public_order_status", { p_token: token }));
}

function claim(token: string): Promise<Row> {
  return asService(db, (s) => s.rpc<Row>("claim_upi_payment", { p_token: token }));
}

function staff<T = Row>(fn: string, args: Record<string, unknown>): Promise<T> {
  return asUser(db, owner, (s) => s.rpc<T>(fn, args));
}

async function orderByToken(token: string): Promise<Row> {
  return (await db.query<Row>(`select * from public.orders where public_token = $1`, [token])).rows[0];
}

async function itemsOf(orderId: string): Promise<Row[]> {
  return (await db.query<Row>(`select * from public.order_items where order_id = $1 order by created_at, id`, [orderId])).rows;
}

async function count(sql: string, params: unknown[] = []): Promise<number> {
  return Number((await db.query<{ n: string }>(sql, params)).rows[0].n);
}

async function setOutlet(outletId: string, patch: Record<string, unknown>) {
  const keys = Object.keys(patch);
  await db.query(`update public.outlets set ${keys.map((k, i) => `${k} = $${i + 2}`).join(", ")} where id = $1`, [
    outletId,
    ...Object.values(patch),
  ]);
}

/** Assert that a call fails with this hint (the code the app turns into a friendly message). */
async function expectHint(promise: Promise<unknown>, hint: string): Promise<string> {
  let error: (Error & { hint?: string }) | null = null;
  try {
    await promise;
  } catch (e) {
    error = e as Error & { hint?: string };
  }
  if (!error) throw new Error(`Expected an error with hint "${hint}", but the call succeeded`);
  expect(error.hint, error.message).toBe(hint);
  return error.message;
}

// ── setup ───────────────────────────────────────────────────────────────────

beforeAll(async () => {
  db = await createDb();
  owner = await createUser(db, "owner@brewbun.in", "Owner");
  outsider = await createUser(db, "owner@otherplace.in");

  biz = await createBusiness(db, owner, { name: "Brew and Bun", prefix: "F" });
  other = await createBusiness(db, outsider, { name: "Other Place", prefix: "Z" });
  await db.query(`update public.businesses set trade_name = 'Brew & Bun', upi_id = 'brewbun@okhdfcbank', brand_color = '#191D3D' where id = $1`, [biz.id]);
  await makeRestaurant(db, biz, { public_slug: SLUG, menu_public: true, qr_ordering: "staff_accept", online_ordering: true, service_charge_percent: 5 });
  await db.query(`update public.outlets set phone = '98765 43210' where id = $1`, [biz.outletId]);
  await makeRestaurant(db, other, { public_slug: OTHER_SLUG, menu_public: true, qr_ordering: "auto", online_ordering: true });

  outlet2 = (
    await db.query<{ id: string }>(
      `insert into public.outlets (business_id, name, state_code, kind, public_slug, menu_public, qr_ordering, online_ordering)
       values ($1, 'Brew and Bun Andheri', '27', 'restaurant', $2, true, 'auto', true) returning id`,
      [biz.id, SLUG2],
    )
  ).rows[0].id;

  bar = (await db.query<{ id: string }>(`insert into public.kitchen_stations (business_id, name) values ($1, 'Barista') returning id`, [biz.id]))
    .rows[0].id;

  chai = await createDish(db, biz, { name: "Masala Chai", sale_price_paise: 40_00, station_id: bar });
  sandwich = await createDish(db, biz, { name: "Veg Sandwich", sale_price_paise: 120_00, gst_rate: 5, price_includes_tax: false });
  latte = await createDish(db, biz, { name: "Latte", has_variants: true, sale_price_paise: 0, station_id: bar });
  latteRegular = await createDish(db, biz, { name: "Latte Regular", variant_of: latte, variant_label: "Regular", sale_price_paise: 120_00 });
  latteLarge = await createDish(db, biz, { name: "Latte Large", variant_of: latte, variant_label: "Large", sale_price_paise: 150_00 });
  soldOut = await createDish(db, biz, { name: "Cold Coffee" });
  soldOutParent = await createDish(db, biz, { name: "Mocha", has_variants: true });
  soldOutSize = await createDish(db, biz, { name: "Mocha Large", variant_of: soldOutParent, variant_label: "Large" });
  await db.query(`update public.products set sold_out_on = public.ist_today() where id = any($1)`, [[soldOut, soldOutParent]]);
  retired = await createDish(db, biz, { name: "Old Muffin" });
  await db.query(`update public.products set is_active = false where id = $1`, [retired]);
  notOnMenu = await createDish(db, biz, { name: "Staff meal" });
  await db.query(`update public.products set is_menu_item = false where id = $1`, [notOnMenu]);
  otherDish = await createDish(db, other, { name: "Filter coffee" });

  const group = async (name: string, min: number, max: number | null) =>
    (
      await db.query<{ id: string }>(
        `insert into public.modifier_groups (business_id, name, min_select, max_select) values ($1, $2, $3, $4) returning id`,
        [biz.id, name, min, max],
      )
    ).rows[0].id;
  const addOn = async (groupId: string, name: string, price: number, active = true) =>
    (
      await db.query<{ id: string }>(
        `insert into public.modifiers (business_id, group_id, name, price_paise, is_active) values ($1, $2, $3, $4, $5) returning id`,
        [biz.id, groupId, name, price, active],
      )
    ).rows[0].id;
  const link = (productId: string, groupId: string) =>
    db.query(`insert into public.product_modifier_groups (product_id, group_id, business_id) values ($1, $2, $3)`, [productId, groupId, biz.id]);

  const milk = await group("Milk", 1, 1);
  regularMilk = await addOn(milk, "Regular milk", 0);
  oatMilk = await addOn(milk, "Oat milk", 30_00);
  const extras = await group("Extras", 0, 2);
  extraShot = await addOn(extras, "Extra shot", 40_00);
  cream = await addOn(extras, "Whipped cream", 20_00);
  syrup = await addOn(extras, "Hazelnut syrup", 15_00);
  offAddOn = await addOn(extras, "Caramel (off)", 10_00, false);
  const sandwichExtras = await group("Sandwich extras", 0, null);
  cheese = await addOn(sandwichExtras, "Cheese", 25_00);
  await link(latte, milk); // groups attach to the main dish of a dish with sizes
  await link(latte, extras);
  await link(sandwich, sandwichExtras);

  for (const name of ["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8", "T9", "T10", "T11", "T12", "T13"]) {
    tables[name] = await addTable(biz, biz.outletId, name);
  }
  tables.off = await addTable(biz, biz.outletId, "Old table", false);
  tables.andheri = await addTable(biz, outlet2, "A1");
  tables.theirs = await addTable(other, other.outletId, "X1");
});

// ── who may call ────────────────────────────────────────────────────────────

describe("who may call the public ordering functions", () => {
  it("only the server (service role) runs them; visitors and signed-in users cannot", async () => {
    const r = await db.query<Row>(
      `select has_function_privilege('anon', '${PLACE}', 'execute') as place_anon,
              has_function_privilege('authenticated', '${PLACE}', 'execute') as place_auth,
              has_function_privilege('service_role', '${PLACE}', 'execute') as place_service,
              has_function_privilege('anon', '${STATUS}', 'execute') as status_anon,
              has_function_privilege('authenticated', '${STATUS}', 'execute') as status_auth,
              has_function_privilege('service_role', '${STATUS}', 'execute') as status_service,
              has_function_privilege('anon', '${CLAIM}', 'execute') as claim_anon,
              has_function_privilege('authenticated', '${CLAIM}', 'execute') as claim_auth,
              has_function_privilege('service_role', '${CLAIM}', 'execute') as claim_service,
              has_function_privilege('authenticated', 'public.public_order_add_item(public.orders, jsonb, text, uuid)', 'execute') as add_auth,
              has_function_privilege('anon', 'public.public_order_add_item(public.orders, jsonb, text, uuid)', 'execute') as add_anon,
              has_function_privilege('authenticated', 'public.public_order_item_uuid(uuid, integer)', 'execute') as uuid_auth`,
    );
    expect(r.rows[0]).toEqual({
      place_anon: false,
      place_auth: false,
      place_service: true,
      status_anon: false,
      status_auth: false,
      status_service: true,
      claim_anon: false,
      claim_auth: false,
      claim_service: true,
      add_auth: false,
      add_anon: false,
      uuid_auth: false,
    });
  });

  it("refuses a call from a signed-in owner or a visitor outright", async () => {
    const p = JSON.stringify(body());
    await expect(asUser(db, owner, (s) => s.rpc("place_public_order", { p }))).rejects.toThrow(/permission denied/);
    await expect(asAnon(db, (s) => s.rpc("place_public_order", { p }))).rejects.toThrow(/permission denied/);
    await expect(asAnon(db, (s) => s.rpc("public_order_status", { p_token: "a".repeat(64) }))).rejects.toThrow(/permission denied/);
    await expect(asUser(db, owner, (s) => s.rpc("claim_upi_payment", { p_token: "a".repeat(64) }))).rejects.toThrow(/permission denied/);
  });
});

// ── table QR, staff accept ──────────────────────────────────────────────────

describe("table QR when the staff accept orders", () => {
  it("a free table gets a new order that waits for the staff", async () => {
    const r = await place(await atTable("T1", { items: [{ product_id: chai, quantity: 2, note: "Less sugar" }] }));
    expect(r.status).toBe("pending");
    expect(r.replayed).toBe(false);
    expect(r.order_token).toMatch(/^[0-9a-f]{64}$/);

    const order = await orderByToken(r.order_token);
    expect(order).toMatchObject({
      business_id: biz.id,
      outlet_id: biz.outletId,
      order_type: "dine_in",
      channel: "qr",
      status: "pending",
      table_id: tables.T1,
      customer_name: "Neha",
      customer_phone: null,
      customer_id: null,
      order_no: r.order_no,
      created_by: null,
    });
    expect(Number(order.service_charge_percent)).toBe(5);
    const dates = await db.query<{ ok: boolean }>(`select order_date = public.ist_today() as ok from public.orders where id = $1`, [order.id]);
    expect(dates.rows[0].ok).toBe(true);

    const items = await itemsOf(order.id);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      product_id: chai,
      name: "Masala Chai",
      variant_label: null,
      price_includes_tax: true,
      hsn_code: "996331",
      unit_code: "NOS",
      status: "pending",
      station_id: bar,
      note: "Less sugar",
      bill_no: 1,
      kot_id: null,
    });
    expect(Number(items[0].unit_price_paise)).toBe(40_00);
    expect(Number(items[0].quantity)).toBe(2);
    expect(Number(items[0].gst_rate)).toBe(5);
    expect(await count(`select count(*) as n from public.kots where order_id = $1`, [order.id])).toBe(0);
  });

  it("refuses more dishes while that order waits, and after the check is printed", async () => {
    await expectHint(place(await atTable("T1")), "table_busy");

    const first = await place(await atTable("T2"));
    const order = await orderByToken(first.order_token);
    await staff("accept_order", { p_order_id: order.id });
    await staff("send_kot", { p_order_id: order.id });
    await staff("set_order_billed", { p_order_id: order.id, p_billed: true });
    await expectHint(place(await atTable("T2")), "table_busy");
  });

  it("after the staff accept, a guest's dishes join the open order unsent", async () => {
    const first = await place(await atTable("T3"));
    const order = await orderByToken(first.order_token);
    await staff("accept_order", { p_order_id: order.id });

    const more = await place(await atTable("T3", { items: [{ product_id: sandwich, quantity: 1 }], guest: { name: "Ravi" } }));
    expect(more).toMatchObject({ order_token: first.order_token, order_no: first.order_no, status: "open", replayed: false });

    const items = await itemsOf(order.id);
    expect(items.map((i) => [i.name, i.status])).toEqual([
      ["Masala Chai", "new"],
      ["Veg Sandwich", "new"],
    ]);
    // The first guest's name stays on the order.
    expect((await orderByToken(first.order_token)).customer_name).toBe("Neha");
    expect(await count(`select count(*) as n from public.kots where order_id = $1`, [order.id])).toBe(0);
  });
});

// ── table QR, automatic ─────────────────────────────────────────────────────

describe("table QR when orders go straight to the kitchen", () => {
  beforeAll(async () => {
    await setOutlet(biz.outletId, { qr_ordering: "auto" });
  });

  it("a free table gets an open order and one KOT for the dishes", async () => {
    const r = await place(
      await atTable("T4", {
        items: [
          { product_id: chai, quantity: 1 },
          { product_id: sandwich, quantity: 2 },
        ],
      }),
    );
    expect(r.status).toBe("open");
    const order = await orderByToken(r.order_token);
    expect(order).toMatchObject({ status: "open", channel: "qr", order_type: "dine_in", table_id: tables.T4 });

    const items = await itemsOf(order.id);
    expect(items.every((i) => i.status === "sent" && i.sent_at !== null)).toBe(true);
    const kots = (await db.query<Row>(`select * from public.kots where order_id = $1`, [order.id])).rows;
    expect(kots).toHaveLength(1);
    expect(kots[0].kot_no).toBeGreaterThan(0);
    expect(kots[0].created_by).toBeNull();
    expect(new Set(items.map((i) => i.kot_id))).toEqual(new Set([kots[0].id]));
  });

  it("joins a running order and sends only the guest's dishes; the staff's unsent dish stays theirs", async () => {
    const opened = await staff<Row>("open_order", {
      p: JSON.stringify({ client_uuid: randomUUID(), outlet_id: biz.outletId, order_type: "dine_in", channel: "captain", table_id: tables.T5 }),
    });
    await staff("add_order_items", { p_order_id: opened.id, p_items: JSON.stringify([{ product_id: sandwich, quantity: 1 }]) });
    await db.query(`update public.orders set handed_over_at = now() where id = $1`, [opened.id]);

    const r = await place(await atTable("T5", { items: [{ product_id: chai, quantity: 3 }] }));
    expect(r).toMatchObject({ order_token: opened.public_token, status: "open" });

    const items = await itemsOf(opened.id);
    expect(items.map((i) => [i.name, i.status])).toEqual([
      ["Veg Sandwich", "new"],
      ["Masala Chai", "sent"],
    ]);
    const kotNos = (await db.query<Row>(`select kot_no from public.kots where order_id = $1`, [opened.id])).rows;
    expect(kotNos).toHaveLength(1);
    const order = await orderByToken(r.order_token);
    expect(order.handed_over_at).toBeNull();
    expect(order.ready_at).toBeNull();
    // The guest's details fill in what the captain left blank.
    expect(order.customer_name).toBe("Neha");
  });

  it("refuses a table whose order still waits for the staff (taken before the switch to automatic)", async () => {
    await setOutlet(biz.outletId, { qr_ordering: "staff_accept" });
    const waiting = await place(await atTable("T13")).finally(() => setOutlet(biz.outletId, { qr_ordering: "auto" }));
    await expectHint(place(await atTable("T13")), "table_busy");
    const order = await orderByToken(waiting.order_token);
    expect(order.status).toBe("pending");
    expect(await itemsOf(order.id)).toHaveLength(1);
    expect(await count(`select count(*) as n from public.kots where order_id = $1`, [order.id])).toBe(0);
  });

  it("numbers orders and KOTs one after the other", async () => {
    const a = await place(await atTable("T6"));
    const b = await place(await atTable("T7"));
    expect(b.order_no).toBe(a.order_no + 1);
    const kots = (
      await db.query<Row>(
        `select k.kot_no from public.kots k join public.orders o on o.id = k.order_id where o.public_token = any($1) order by k.kot_no`,
        [[a.order_token, b.order_token]],
      )
    ).rows.map((k) => k.kot_no);
    expect(kots[1]).toBe(kots[0] + 1);
  });

  it("still sends a web (takeaway) order to the staff first", async () => {
    const r = await place(body());
    expect(r.status).toBe("pending");
    const order = await orderByToken(r.order_token);
    expect(order).toMatchObject({ order_type: "takeaway", channel: "online", status: "pending", table_id: null });
    expect(Number(order.service_charge_percent)).toBe(0);
    expect((await itemsOf(order.id))[0].status).toBe("pending");
  });
});

// ── web (takeaway) orders ───────────────────────────────────────────────────

describe("web orders without a table", () => {
  it("need a mobile number", async () => {
    await expectHint(place(body({ guest: { name: "Neha" } })), "phone_required");
    await expectHint(place(body({ guest: { name: "Neha", phone: "98290 12345" } })), "phone_invalid");
  });

  it("are refused when online ordering is off", async () => {
    await setOutlet(biz.outletId, { online_ordering: false });
    try {
      await expectHint(place(body()), "ordering_off");
    } finally {
      await setOutlet(biz.outletId, { online_ordering: true });
    }
  });
});

// ── which menu and table ────────────────────────────────────────────────────

describe("which menu and which table", () => {
  it("refuses a table QR when table ordering is off", async () => {
    await setOutlet(biz.outletId, { qr_ordering: "off" });
    try {
      await expectHint(place(await atTable("T8")), "ordering_off");
    } finally {
      await setOutlet(biz.outletId, { qr_ordering: "auto" });
    }
  });

  it("never combines a menu with a table of another outlet or business", async () => {
    // Another outlet of the same business.
    await expectHint(place(body({ table_token: await tokenOf(tables.andheri), guest: { name: "Neha" } })), "table_invalid");
    // Another business's table on this menu.
    await expectHint(place(body({ table_token: await tokenOf(tables.theirs), guest: { name: "Neha" } })), "table_invalid");
    // This business's table on the other business's menu.
    await expectHint(
      place(body({ slug: OTHER_SLUG, table_token: await tokenOf(tables.T8), items: [{ product_id: otherDish, quantity: 1 }], guest: { name: "Neha" } })),
      "table_invalid",
    );
    // Nothing was written to any of those tables.
    expect(await count(`select count(*) as n from public.orders where table_id = any($1)`, [[tables.andheri, tables.theirs, tables.T8]])).toBe(0);
  });

  it("refuses a switched-off table and a token that is not a token", async () => {
    await expectHint(place(body({ table_token: await tokenOf(tables.off), guest: { name: "Neha" } })), "table_invalid");
    await expectHint(place(body({ table_token: "T1", guest: { name: "Neha" } })), "table_invalid");
    await expectHint(place(body({ table_token: "f".repeat(64), guest: { name: "Neha" } })), "table_invalid");
  });

  it("only takes orders on a live restaurant menu", async () => {
    await expectHint(place(body({ slug: "no-such-cafe" })), "menu_unavailable");
    await expectHint(place(body({ slug: "Brew And Bun" })), "menu_unavailable");
    await expectHint(place(body({ slug: null })), "menu_unavailable");
    for (const patch of [{ menu_public: false }, { is_active: false }, { kind: "shop" }]) {
      await setOutlet(biz.outletId, patch);
      try {
        await expectHint(place(body()), "menu_unavailable");
      } finally {
        await setOutlet(biz.outletId, { menu_public: true, is_active: true, kind: "restaurant" });
      }
    }
  });

  it("a dish of another business is not on this menu", async () => {
    await expectHint(place(body({ items: [{ product_id: otherDish, quantity: 1 }] })), "item_unavailable");
    // …and the other business's menu takes its own dish.
    const r = await place(body({ slug: OTHER_SLUG, items: [{ product_id: otherDish, quantity: 1 }] }));
    expect((await orderByToken(r.order_token)).business_id).toBe(other.id);
  });
});

// ── dishes and prices ───────────────────────────────────────────────────────

describe("dishes are checked and priced on the server", () => {
  it("ignores any price, name or GST the phone sends", async () => {
    const r = await place(
      body({
        items: [{ product_id: sandwich, quantity: 1, unit_price_paise: 1, name: "Free food", gst_rate: 0, price_includes_tax: true, status: "served" }],
        unit_price_paise: 1,
      }),
    );
    const [item] = await itemsOf((await orderByToken(r.order_token)).id);
    expect(item).toMatchObject({ name: "Veg Sandwich", price_includes_tax: false, status: "pending" });
    expect(Number(item.unit_price_paise)).toBe(120_00);
    expect(Number(item.gst_rate)).toBe(5);
  });

  it("takes a size and add-ons, named after the main dish, with today's add-on prices", async () => {
    const r = await place(body({ items: [{ product_id: latteLarge, quantity: 2, modifier_ids: [extraShot, oatMilk] }] }));
    const [item] = await itemsOf((await orderByToken(r.order_token)).id);
    expect(item).toMatchObject({ product_id: latteLarge, name: "Latte", variant_label: "Large", station_id: bar });
    expect(Number(item.unit_price_paise)).toBe(150_00);
    // Same order as add_order_items: by group (Extras, Milk), then add-on.
    expect(item.modifiers).toEqual([
      { modifier_id: extraShot, group_id: expect.any(String), name: "Extra shot", price_paise: 4000 },
      { modifier_id: oatMilk, group_id: expect.any(String), name: "Oat milk", price_paise: 3000 },
    ]);
  });

  it("asks for a size instead of selling the main dish", async () => {
    await expectHint(place(body({ items: [{ product_id: latte, quantity: 1, modifier_ids: [regularMilk] }] })), "choose_variant");
  });

  it("applies each add-on group's minimum and maximum, and only the dish's own add-ons", async () => {
    const latteWith = (ids: string[]) => body({ items: [{ product_id: latteRegular, quantity: 1, modifier_ids: ids }] });
    await expectHint(place(latteWith([])), "modifiers_invalid"); // milk is required
    await expectHint(place(latteWith([regularMilk, oatMilk])), "modifiers_invalid"); // one milk only
    await expectHint(place(latteWith([regularMilk, extraShot, cream, syrup])), "modifiers_invalid"); // up to 2 extras
    await expectHint(place(latteWith([regularMilk, cheese])), "modifiers_invalid"); // the sandwich's add-on
    await expectHint(place(latteWith([regularMilk, offAddOn])), "modifiers_invalid"); // switched off
    await expectHint(place(latteWith([regularMilk, regularMilk])), "modifiers_invalid"); // twice
    await expectHint(place(latteWith([regularMilk, "not-a-uuid"])), "invalid");
    const ok = await place(latteWith([regularMilk, extraShot, cream]));
    expect(ok.status).toBe("pending");
  });

  it("refuses dishes that are sold out today, retired or not on the menu", async () => {
    expect(await expectHint(place(body({ items: [{ product_id: soldOut, quantity: 1 }] })), "sold_out")).toContain("Cold Coffee");
    // A size of a main dish that is sold out.
    expect(await expectHint(place(body({ items: [{ product_id: soldOutSize, quantity: 1 }] })), "sold_out")).toContain("Mocha");
    await expectHint(place(body({ items: [{ product_id: retired, quantity: 1 }] })), "item_unavailable");
    await expectHint(place(body({ items: [{ product_id: notOnMenu, quantity: 1 }] })), "item_unavailable");
    await expectHint(place(body({ items: [{ product_id: randomUUID(), quantity: 1 }] })), "item_unavailable");
  });

  it("checks the cart, quantities, name and phone", async () => {
    await expectHint(place(body({ items: [] })), "cart_empty");
    await expectHint(place(body({ items: null })), "cart_empty");
    const many = Array.from({ length: 31 }, () => ({ product_id: chai, quantity: 1 }));
    await expectHint(place(body({ items: many })), "too_many_items");
    for (const quantity of [0, 100, 1.5, "2", "two", -1, null]) {
      const call = place(body({ items: [{ product_id: chai, quantity }] }));
      if (quantity === "2") expect((await call).status).toBe("pending");
      else await expectHint(call, "invalid");
    }
    await expectHint(place(body({ items: [{ product_id: chai, quantity: 1, note: "x".repeat(201) }] })), "invalid");
    await expectHint(place(body({ items: [{ product_id: chai, quantity: 1, modifier_ids: "oat" }] })), "invalid");
    await expectHint(place(body({ guest: { name: "   ", phone: "+919829012345" } })), "name_required");
    await expectHint(place(body({ guest: { phone: "+919829012345" } })), "name_required");
    await expectHint(place(body({ guest: { name: "N".repeat(101), phone: "+919829012345" } })), "invalid");
    await expectHint(place(body({ note: "x".repeat(301) })), "invalid");
    await expectHint(place(body({ client_uuid: "abc" })), "invalid");
  });

  it("leaves nothing behind when an order is refused (no order, no number used, no guest)", async () => {
    const counters = () => count(`select coalesce(sum(last_value), 0) as n from public.restaurant_counters where outlet_id = $1`, [biz.outletId]);
    const before = { orders: await count(`select count(*) as n from public.orders`), counters: await counters() };
    await expectHint(
      place(body({ guest: { name: "Zara", phone: "+919000000001" }, items: [{ product_id: chai, quantity: 1 }, { product_id: soldOut, quantity: 1 }] })),
      "sold_out",
    );
    expect(await count(`select count(*) as n from public.orders`)).toBe(before.orders);
    expect(await counters()).toBe(before.counters);
    expect(await count(`select count(*) as n from public.customers where phone = '+919000000001'`)).toBe(0);
  });
});

// ── retries ─────────────────────────────────────────────────────────────────

describe("retries", () => {
  it("the same request twice places one order", async () => {
    const p = body({ items: [{ product_id: chai, quantity: 1 }, { product_id: sandwich, quantity: 1 }] });
    const once = await place(p);
    const ordersAfterOnce = await count(`select count(*) as n from public.orders`);
    const twice = await place(p);
    expect(twice).toEqual({ ...once, replayed: true });
    expect(await count(`select count(*) as n from public.orders`)).toBe(ordersAfterOnce);
    expect(await itemsOf((await orderByToken(once.order_token)).id)).toHaveLength(2);
  });

  it("the same request twice adds a guest's dishes to a running order once", async () => {
    const first = await place(await atTable("T9"));
    const p = await atTable("T9", { items: [{ product_id: sandwich, quantity: 1 }] });
    const once = await place(p);
    const twice = await place(p);
    expect(once.order_token).toBe(first.order_token);
    expect(twice).toMatchObject({ order_token: first.order_token, replayed: true });
    expect(await itemsOf((await orderByToken(first.order_token)).id)).toHaveLength(2);
  });

  it("a request id used on another menu is refused", async () => {
    const p = body();
    await place(p);
    await expectHint(place({ ...p, slug: OTHER_SLUG, items: [{ product_id: otherDish, quantity: 1 }] }), "invalid");
  });
});

// ── guests ──────────────────────────────────────────────────────────────────

describe("the guest in the customer list", () => {
  it("adds a new guest by mobile number with the consent they gave", async () => {
    const r = await place(body({ guest: { name: "Aarav", phone: "+919811111111", whatsapp_opt_in: true, marketing_opt_in: false } }));
    const c = (await db.query<Row>(`select * from public.customers where business_id = $1 and phone = '+919811111111'`, [biz.id])).rows[0];
    expect(c).toMatchObject({ name: "Aarav", whatsapp_opt_in: true, marketing_opt_in: false, marketing_opt_in_at: null });
    expect(c.whatsapp_opt_in_at).not.toBeNull();
    const order = await orderByToken(r.order_token);
    expect(order).toMatchObject({ customer_id: c.id, customer_name: "Aarav", customer_phone: "+919811111111" });
  });

  it("finds a saved customer, never renames them, and only ever switches consent on", async () => {
    const saved = (
      await db.query<{ id: string }>(
        `insert into public.customers (business_id, name, phone, whatsapp_opt_in) values ($1, 'Meera Sharma', '+919822222222', true) returning id`,
        [biz.id],
      )
    ).rows[0].id;
    const r = await place(body({ guest: { name: "M", phone: "+919822222222", whatsapp_opt_in: false, marketing_opt_in: true } }));
    let c = (await db.query<Row>(`select * from public.customers where id = $1`, [saved])).rows[0];
    expect(c).toMatchObject({ name: "Meera Sharma", whatsapp_opt_in: true, marketing_opt_in: true });
    expect(c.marketing_opt_in_at).not.toBeNull();
    expect((await orderByToken(r.order_token)).customer_id).toBe(saved);

    await place(body({ guest: { name: "Meera", phone: "+919822222222", whatsapp_opt_in: false, marketing_opt_in: false } }));
    c = (await db.query<Row>(`select * from public.customers where id = $1`, [saved])).rows[0];
    expect(c).toMatchObject({ name: "Meera Sharma", whatsapp_opt_in: true, marketing_opt_in: true });
    expect(await count(`select count(*) as n from public.customers where business_id = $1 and phone = '+919822222222'`, [biz.id])).toBe(1);
  });

  it("keeps each business's customers apart", async () => {
    await db.query(`insert into public.customers (business_id, name, phone) values ($1, 'Their guest', '+919833333333')`, [other.id]);
    const r = await place(body({ guest: { name: "Kabir", phone: "+919833333333", marketing_opt_in: true } }));
    const mine = (await db.query<Row>(`select * from public.customers where business_id = $1 and phone = '+919833333333'`, [biz.id])).rows[0];
    const theirs = (await db.query<Row>(`select * from public.customers where business_id = $1 and phone = '+919833333333'`, [other.id])).rows[0];
    expect(mine).toMatchObject({ name: "Kabir", marketing_opt_in: true });
    expect(theirs).toMatchObject({ name: "Their guest", marketing_opt_in: false });
    expect((await orderByToken(r.order_token)).customer_id).toBe(mine.id);
  });

  it("keeps the guest's name to one clean line (it is printed on the KOT and the board)", async () => {
    const r = await place(body({ guest: { name: "  Neha\n\t Sharma  ", phone: "+919855555555" } }));
    expect((await orderByToken(r.order_token)).customer_name).toBe("Neha Sharma");
    const c = (await db.query<Row>(`select name from public.customers where business_id = $1 and phone = '+919855555555'`, [biz.id])).rows[0];
    expect(c.name).toBe("Neha Sharma");
    await expectHint(place(body({ guest: { name: "\n\t ", phone: "+919855555555" } })), "name_required");
  });

  it("a table guest without a mobile number is not added to the list", async () => {
    const before = await count(`select count(*) as n from public.customers where business_id = $1`, [biz.id]);
    const r = await place(await atTable("T10", { guest: { name: "Isha", whatsapp_opt_in: true, marketing_opt_in: true } }));
    expect(await count(`select count(*) as n from public.customers where business_id = $1`, [biz.id])).toBe(before);
    expect(await orderByToken(r.order_token)).toMatchObject({ customer_id: null, customer_name: "Isha" });
  });
});

// ── the guest's order page ──────────────────────────────────────────────────

describe("order status for the guest", () => {
  it("shows what the guest needs, and nothing private", async () => {
    await setOutlet(biz.outletId, { qr_ordering: "staff_accept" });
    const r = await place(
      await atTable("T11", {
        items: [{ product_id: latteRegular, quantity: 1, modifier_ids: [oatMilk] }],
        guest: { name: "Neha", phone: "+919844444444" },
      }),
    );
    const s = await status(r.order_token);
    expect(s).toMatchObject({
      order_no: r.order_no,
      status: "pending",
      order_type: "dine_in",
      channel: "qr",
      table_name: "T11",
      // Waiting for the staff: the table takes no more dishes yet, so no "Order more".
      table_token: null,
      payment_claimed_at: null,
      settled_at: null,
      discount: null,
      paid_bill_nos: [],
      business: {
        name: "Brew & Bun",
        brand_color: "#191D3D",
        logo_path: null,
        upi_id: "brewbun@okhdfcbank",
        gst_scheme: "regular",
        round_off_enabled: true,
      },
      outlet: { name: "Main Shop", phone: "98765 43210", slug: SLUG, online_ordering: true },
    });
    expect(Number(s!.service_charge_percent)).toBe(5);
    expect(s!.items).toHaveLength(1);
    expect(s!.items[0]).toMatchObject({
      product_id: latteRegular,
      name: "Latte",
      variant_label: "Regular",
      food_type: "veg",
      status: "pending",
      unit_price_paise: 12000,
      price_includes_tax: true,
      unit_code: "NOS",
      hsn_code: "996331",
      is_comp: false,
      bill_no: 1,
    });
    expect(s!.items[0].modifiers).toEqual([expect.objectContaining({ name: "Oat milk", price_paise: 3000 })]);
    const text = JSON.stringify(s);
    expect(text).not.toContain("+919844444444");
    expect(text).not.toContain(biz.id);
  });

  it("is null for an unknown or malformed token", async () => {
    expect(await status("0".repeat(64))).toBeNull();
    expect(await status("nope")).toBeNull();
    expect(await status("A".repeat(64))).toBeNull();
  });

  it("offers 'order more' at the table only while the accepted order runs", async () => {
    const r = await place(await atTable("T12"));
    expect((await status(r.order_token))!.table_token).toBeNull(); // waiting for the staff
    await staff("accept_order", { p_order_id: (await orderByToken(r.order_token)).id });
    expect((await status(r.order_token))!.table_token).toBe(await tokenOf(tables.T12));

    // Table ordering switched off, or the menu taken down: no way back to the table.
    await setOutlet(biz.outletId, { qr_ordering: "off" });
    expect((await status(r.order_token))!.table_token).toBeNull();
    await setOutlet(biz.outletId, { qr_ordering: "staff_accept", menu_public: false });
    expect(await status(r.order_token)).toMatchObject({ table_token: null, outlet: { slug: null, online_ordering: false } });
    await setOutlet(biz.outletId, { menu_public: true });

    await db.query(`update public.orders set status = 'cancelled', cancelled_at = now() where public_token = $1`, [r.order_token]);
    const s = await status(r.order_token);
    expect(s).toMatchObject({ status: "cancelled", table_name: "T12", table_token: null });
  });
});

// ── "I have paid" ───────────────────────────────────────────────────────────

describe("claiming a UPI payment", () => {
  it("waits until the staff accept the order", async () => {
    const r = await place(body());
    await expectHint(claim(r.order_token), "not_accepted");
  });

  it("records the claim once", async () => {
    const r = await place(body());
    await staff("accept_order", { p_order_id: (await orderByToken(r.order_token)).id });
    const first = await claim(r.order_token);
    expect(first.payment_claimed_at).toBeTruthy();
    const again = await claim(r.order_token);
    expect(again.payment_claimed_at).toBe(first.payment_claimed_at);
    expect((await status(r.order_token))!.payment_claimed_at).toBe(first.payment_claimed_at);
  });

  it("refuses paid, cancelled and unknown orders", async () => {
    const paid = await place(body());
    await db.query(`update public.orders set status = 'settled', settled_at = now() where public_token = $1`, [paid.order_token]);
    await expectHint(claim(paid.order_token), "order_settled");

    const cancelled = await place(body());
    await db.query(`update public.orders set status = 'cancelled', cancelled_at = now() where public_token = $1`, [cancelled.order_token]);
    await expectHint(claim(cancelled.order_token), "order_closed");
    expect((await orderByToken(cancelled.order_token)).payment_claimed_at).toBeNull();

    await expectHint(claim("0".repeat(64)), "not_found");
    await expectHint(claim("junk"), "not_found");
  });

  it("is refused when the restaurant shows no UPI ID", async () => {
    const r = await place(body());
    await staff("accept_order", { p_order_id: (await orderByToken(r.order_token)).id });
    await db.query(`update public.businesses set upi_id = null where id = $1`, [biz.id]);
    try {
      await expectHint(claim(r.order_token), "upi_off");
      expect((await orderByToken(r.order_token)).payment_claimed_at).toBeNull();
    } finally {
      await db.query(`update public.businesses set upi_id = 'brewbun@okhdfcbank' where id = $1`, [biz.id]);
    }
  });
});
