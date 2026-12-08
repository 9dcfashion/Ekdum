import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import {
  addMember,
  asAnon,
  asService,
  asUser,
  createBusiness,
  createDb,
  createDish,
  createUser,
  expectError,
  makeRestaurant,
  type Db,
  type TestBusiness,
} from "./harness";
import { buildInvoicePayload, type PayloadLine } from "./payload";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let db: Db;
let owner: string, manager: string, managerOut1: string, cashier: string, captain: string, kitchen: string, outsider: string;
let biz: TestBusiness, other: TestBusiness;
let outlet2: string;
let chai: string, sandwich: string, brownie: string, otherDish: string, extraShot: string;
let t1: string, t2: string, t3: string;
let asha: string, ravi: string;
let today: string, lastWeek: string, yesterday: string;
// Orders of "today" (see the scenario in beforeAll).
let orderA: string, orderB: string, orderC: string, orderD: string, orderE: string;
let orderCNo: number;
let voidedSandwich: string, compedChai: string;

// ── helpers ─────────────────────────────────────────────────────────────────

function rpc<T = any>(user: string, fn: string, args: Record<string, unknown>): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  return asUser(db, user, (s) => s.rpc<T>(fn, args));
}

function dashboard(user: string, outletId: string, date: string | null = null): Promise<Row> {
  return rpc<Row>(user, "restaurant_dashboard", { p_outlet_id: outletId, p_date: date });
}

async function openOrder(user: string, over: Record<string, unknown>) {
  return rpc<{ id: string; order_no: number }>(user, "open_order", {
    p: JSON.stringify({ client_uuid: randomUUID(), outlet_id: biz.outletId, order_type: "takeaway", channel: "counter", ...over }),
  });
}

async function addItems(user: string, orderId: string, items: Record<string, unknown>[]): Promise<string[]> {
  const r = await rpc<{ item_ids: string[] }>(user, "add_order_items", { p_order_id: orderId, p_items: JSON.stringify(items) });
  return r.item_ids;
}

/** Post a bill as the cashier (service role, like the app server) and return its id. */
async function post(lines: PayloadLine[], over: Partial<Parameters<typeof buildInvoicePayload>[0]> = {}): Promise<string> {
  const payload = buildInvoicePayload({ businessId: biz.id, outletId: biz.outletId, lines, ...over });
  const r = await asService(db, (s) => s.rpc("post_sales_invoice", { p_actor: cashier, p: JSON.stringify(payload) }));
  return r.invoice_id as string;
}

/** Settle an order the way the settle screen does: bill key → posted invoice with that key → link. */
async function settle(orderId: string, lines: PayloadLine[], over: Partial<Parameters<typeof buildInvoicePayload>[0]> = {}) {
  const key = await rpc<string>(cashier, "ensure_order_bill", { p_order_id: orderId, p_bill_no: 1 });
  const invoiceId = await post(lines, { clientUuid: key, ...over });
  const linked = await rpc(cashier, "link_order_bill", { p_order_id: orderId, p_bill_no: 1, p_invoice_id: invoiceId });
  expect(linked).toEqual({ settled: true });
  return invoiceId;
}

/** Kitchen times are set by hand so the minutes are exact. */
async function setKitchenTimes(orderId: string, sentAgo: number, readyAgo: number | null) {
  await db.query(
    `update public.order_items
     set sent_at = now() - make_interval(mins => $2),
         ready_at = case when $3::int is null then null else now() - make_interval(mins => $3::int) end
     where order_id = $1 and status <> 'void' and sent_at is not null`,
    [orderId, sentAgo, readyAgo],
  );
  await db.query(`update public.kots set created_at = now() - make_interval(mins => $2) where order_id = $1`, [orderId, sentAgo]);
}

const chaiLine = (quantity = 1): PayloadLine => ({ productId: chai, description: "Masala chai", quantity, unitPricePaise: 3000, gstRate: 5, hsnCode: "996331" });
const sandwichLine = (quantity = 1): PayloadLine => ({
  productId: sandwich, description: "Chicken sandwich", quantity, unitPricePaise: 15000, gstRate: 5, hsnCode: "996331",
});
const brownieLine = (quantity = 1): PayloadLine => ({
  productId: brownie, description: "Brownie", quantity, unitPricePaise: 10000, priceIncludesTax: false, gstRate: 5, hsnCode: "996331",
});

// ── setup: one day at "Chai Point" ──────────────────────────────────────────

beforeAll(async () => {
  db = await createDb();
  owner = await createUser(db, "owner@dash.in", "Owner");
  manager = await createUser(db, "manager@dash.in", "Kiran");
  managerOut1 = await createUser(db, "manager1@dash.in", "Neha");
  cashier = await createUser(db, "cashier@dash.in", "Priya");
  captain = await createUser(db, "captain@dash.in", "Aman");
  kitchen = await createUser(db, "kitchen@dash.in", "Ravi Cook");
  outsider = await createUser(db, "outsider@dash.in", "Outsider");

  biz = await createBusiness(db, owner, { name: "Chai Point", prefix: "DB" });
  other = await createBusiness(db, outsider, { name: "Other Cafe", prefix: "DX" });
  await makeRestaurant(db, biz);
  await makeRestaurant(db, other);

  outlet2 = await asUser(db, owner, async (s) => {
    const two = await s.one<{ id: string }>(
      `insert into public.outlets (business_id, name, state_code, kind) values ($1, 'Chai Point Two', '27', 'restaurant') returning id`,
      [biz.id],
    );
    await s.query(
      `insert into public.invoice_series (business_id, outlet_id, document_type, prefix, financial_year)
       values ($1, $2, 'invoice', 'DB2', public.financial_year(public.ist_today()))`,
      [biz.id, two.id],
    );
    return two.id;
  });

  await addMember(db, biz, manager, "manager");
  await addMember(db, biz, managerOut1, "manager", { outletIds: [biz.outletId] });
  await addMember(db, biz, cashier, "cashier");
  await addMember(db, biz, captain, "captain");
  await addMember(db, biz, kitchen, "kitchen");

  const dates = await db.query<{ today: string; last_week: string; yesterday: string }>(
    `select public.ist_today()::text as today, (public.ist_today() - 7)::text as last_week, (public.ist_today() - 1)::text as yesterday`,
  );
  ({ today, last_week: lastWeek, yesterday } = dates.rows[0]);

  // Menu: chai (veg, with an "Extra shot" add-on), sandwich (non-veg), brownie (egg, priced before tax).
  chai = await createDish(db, biz, { name: "Masala chai", sale_price_paise: 3000 });
  sandwich = await createDish(db, biz, { name: "Chicken sandwich", sale_price_paise: 15000, food_type: "non_veg" });
  brownie = await createDish(db, biz, { name: "Brownie", sale_price_paise: 10000, price_includes_tax: false, food_type: "egg" });
  otherDish = await createDish(db, other, { name: "Other tea", sale_price_paise: 5000 });
  await asUser(db, manager, async (s) => {
    const group = await s.one<{ id: string }>(
      `insert into public.modifier_groups (business_id, name, min_select, max_select) values ($1, 'Extras', 0, null) returning id`,
      [biz.id],
    );
    extraShot = (await s.one<{ id: string }>(
      `insert into public.modifiers (business_id, group_id, name, price_paise) values ($1, $2, 'Extra shot', 3000) returning id`,
      [biz.id, group.id],
    )).id;
    await s.query(`insert into public.product_modifier_groups (product_id, group_id, business_id) values ($1, $2, $3)`, [chai, group.id, biz.id]);
    const table = `insert into public.dining_tables (business_id, outlet_id, name, is_active) values ($1, $2, $3, $4) returning id`;
    t1 = (await s.one<{ id: string }>(table, [biz.id, biz.outletId, "T1", true])).id;
    t2 = (await s.one<{ id: string }>(table, [biz.id, biz.outletId, "T2", true])).id;
    t3 = (await s.one<{ id: string }>(table, [biz.id, biz.outletId, "T3", true])).id;
    await s.one(table, [biz.id, biz.outletId, "Old", false]);
    await s.one(table, [biz.id, outlet2, "A1", true]);
    asha = (await s.one<{ id: string }>(`insert into public.customers (business_id, name) values ($1, 'Asha') returning id`, [biz.id])).id;
    ravi = (await s.one<{ id: string }>(`insert into public.customers (business_id, name) values ($1, 'Ravi') returning id`, [biz.id])).id;
  });

  // Last week (same weekday): Asha's first visit, ₹210.
  const old = await post([sandwichLine(), chaiLine(2)], { customerId: asha, customer: { name: "Asha" } });
  await db.exec(`alter table public.sales_invoices disable trigger sales_invoices_guard;
                 alter table public.sales_payments disable trigger sales_payments_immutable;`);
  await db.query(
    `update public.sales_invoices set invoice_date = invoice_date - 7, created_at = created_at - interval '7 days' where id = $1`,
    [old],
  );
  await db.query(`update public.sales_payments set received_on = received_on - 7 where invoice_id = $1`, [old]);
  await db.exec(`alter table public.sales_invoices enable trigger sales_invoices_guard;
                 alter table public.sales_payments enable trigger sales_payments_immutable;`);

  // A: dine-in at T1 by the captain, 2 guests: 2 chai with an extra shot + a sandwich. Ready in 12 min (late). Paid cash ₹270.
  const a = await openOrder(captain, { order_type: "dine_in", channel: "captain", table_id: t1, guests: 2 });
  orderA = a.id;
  await addItems(captain, orderA, [
    { product_id: chai, quantity: 2, modifier_ids: [extraShot] },
    { product_id: sandwich, quantity: 1 },
  ]);
  await rpc(captain, "send_kot", { p_order_id: orderA });
  const aItems = (await db.query<{ id: string }>(`select id from public.order_items where order_id = $1`, [orderA])).rows.map((r) => r.id);
  await rpc(kitchen, "set_item_status", { p_item_ids: aItems, p_status: "ready" });
  await setKitchenTimes(orderA, 20, 8);
  await settle(orderA, [
    chaiLine(2),
    { productId: null, description: "+ Extra shot", quantity: 2, unitPricePaise: 3000, gstRate: 5, hsnCode: "996331" },
    sandwichLine(),
  ]);

  // B: takeaway at the counter for Asha: a chai given free (birthday) + a brownie. Ready in 4 min. Paid by UPI ₹105.
  const b = await openOrder(cashier, { order_type: "takeaway", channel: "counter", customer_id: asha });
  orderB = b.id;
  [compedChai] = await addItems(cashier, orderB, [{ product_id: chai, quantity: 1 }, { product_id: brownie, quantity: 1 }]);
  await rpc(cashier, "send_kot", { p_order_id: orderB });
  await rpc(manager, "comp_order_item", { p_item_id: compedChai, p_comp: true, p_reason: "birthday guest" });
  const bItems = (await db.query<{ id: string }>(`select id from public.order_items where order_id = $1`, [orderB])).rows.map((r) => r.id);
  await rpc(kitchen, "set_item_status", { p_item_ids: bItems, p_status: "ready" });
  await setKitchenTimes(orderB, 10, 6);
  await settle(
    orderB,
    [{ productId: null, description: "Masala chai (complimentary)", unitPricePaise: 0, gstRate: 5, hsnCode: "996331" }, brownieLine()],
    { customerId: asha, customer: { name: "Asha" }, payments: [{ mode: "upi", amount_paise: 10500 }] },
  );

  // C: dine-in at T2, 3 guests: a sandwich (cancelled after the KOT) and a chai still cooking after 15 min.
  const c = await openOrder(captain, { order_type: "dine_in", channel: "captain", table_id: t2, guests: 3 });
  orderC = c.id;
  orderCNo = c.order_no;
  [voidedSandwich] = await addItems(captain, orderC, [{ product_id: sandwich, quantity: 1 }, { product_id: chai, quantity: 1 }]);
  await rpc(captain, "send_kot", { p_order_id: orderC });
  await setKitchenTimes(orderC, 15, null);
  await rpc(manager, "void_order_item", { p_item_id: voidedSandwich, p_reason: "guest changed mind" });

  // D: phone order, chai sent to the kitchen, then the whole order cancelled.
  const d = await openOrder(cashier, { order_type: "takeaway", channel: "phone" });
  orderD = d.id;
  await addItems(cashier, orderD, [{ product_id: chai, quantity: 1 }]);
  await rpc(cashier, "send_kot", { p_order_id: orderD });
  await rpc(manager, "cancel_order", { p_order_id: orderD, p_reason: "guest left" });

  // E: dine-in at T3, 1 guest, 2 brownies not sent yet.
  const e = await openOrder(cashier, { order_type: "dine_in", channel: "counter", table_id: t3, guests: 1 });
  orderE = e.id;
  await addItems(cashier, orderE, [{ product_id: brownie, quantity: 2 }]);

  // A bill from the shop billing screen (no order) for Ravi, by card: 3 chai, ₹90.
  await post([chaiLine(3)], { customerId: ravi, customer: { name: "Ravi" }, payments: [{ mode: "card", amount_paise: 9000 }] });

  // A cancelled bill (not counted), a bill of the second outlet and one of another business (not counted).
  const cancelled = await post([chaiLine(1)]);
  await rpc(owner, "cancel_sales_invoice", { p_invoice_id: cancelled, p_reason: "wrong bill" });
  await post([chaiLine(5)], { outletId: outlet2 });
  const theirs = buildInvoicePayload({ businessId: other.id, outletId: other.outletId, lines: [{ productId: otherDish, unitPricePaise: 5000, gstRate: 5 }] });
  await asService(db, (s) => s.rpc("post_sales_invoice", { p_actor: outsider, p: JSON.stringify(theirs) }));
});

// ── the numbers ─────────────────────────────────────────────────────────────

describe("restaurant_dashboard numbers", () => {
  let d: Row;
  beforeAll(async () => {
    d = await dashboard(owner, biz.outletId);
  });

  it("sales of the day, the same weekday last week and the hours", async () => {
    expect(d.outlet).toMatchObject({ id: biz.outletId, name: "Main Shop", kind: "restaurant" });
    expect(d.date).toBe(today);
    expect(d.is_today).toBe(true);
    // A ₹270 + B ₹105 + shop bill ₹90. Not the cancelled bill, outlet two or the other business.
    expect(d.sales).toEqual({ total_paise: 46500, bill_count: 3, average_paise: 15500, discount_paise: 0, cancelled_count: 1 });
    expect(d.last_week).toEqual({ date: lastWeek, total_paise: 21000, bill_count: 1, same_time_paise: 21000, same_time_bill_count: 1 });

    expect(d.by_hour).toHaveLength(24);
    expect(d.by_hour.map((h: Row) => h.hour)).toEqual(Array.from({ length: 24 }, (_, i) => i));
    const expected = await db.query<{ h: number; total: string; n: number; last: string }>(
      `select extract(hour from created_at at time zone 'Asia/Kolkata')::int as h,
              coalesce(sum(total_paise) filter (where invoice_date = public.ist_today()), 0)::text as total,
              (count(*) filter (where invoice_date = public.ist_today()))::int as n,
              coalesce(sum(total_paise) filter (where invoice_date = public.ist_today() - 7), 0)::text as last
       from public.sales_invoices where outlet_id = $1 and status = 'posted' group by 1`,
      [biz.outletId],
    );
    for (const row of expected.rows) {
      expect(d.by_hour[row.h]).toEqual({ hour: row.h, total_paise: Number(row.total), bill_count: row.n, last_week_paise: Number(row.last) });
    }
    const sum = (key: string) => d.by_hour.reduce((s: number, h: Row) => s + Number(h[key]), 0);
    expect(sum("total_paise")).toBe(46500);
    expect(sum("bill_count")).toBe(3);
    expect(sum("last_week_paise")).toBe(21000);
  });

  it("payment mix of money received that day", () => {
    expect(d.payment_modes).toEqual([
      { mode: "cash", amount_paise: 27000, payment_count: 1 },
      { mode: "upi", amount_paise: 10500, payment_count: 1 },
      { mode: "card", amount_paise: 9000, payment_count: 1 },
    ]);
  });

  it("orders by type and channel, covers, and what is running now", () => {
    expect(d.orders.count).toBe(4); // A, B, C, E — D was cancelled
    expect(d.orders.covers).toBe(6); // 2 + 3 + 1
    expect(d.orders.by_type).toEqual([
      { key: "dine_in", count: 3, sales_paise: 27000 },
      { key: "takeaway", count: 1, sales_paise: 10500 },
      { key: "delivery", count: 0, sales_paise: 0 },
    ]);
    expect(d.orders.by_channel).toEqual([
      { key: "counter", count: 2, sales_paise: 10500 },
      { key: "captain", count: 2, sales_paise: 27000 },
      { key: "qr", count: 0, sales_paise: 0 },
      { key: "online", count: 0, sales_paise: 0 },
      { key: "phone", count: 0, sales_paise: 0 },
    ]);
    // C and E are running on T2 and T3; T1 was freed when A was paid; "Old" is switched off.
    expect(d.running).toMatchObject({ orders: 2, pending: 0, open: 2, billed: 0, tables_busy: 2, tables_total: 3 });
    // Menu value, as on Day close: C's chai ₹30 (the sandwich was cancelled) + E's 2 brownies at ₹100.
    expect(d.running.value_paise).toBe(3000 + 20000);
    expect(d.running.oldest_minutes).toBeGreaterThanOrEqual(0);
  });

  it("kitchen speed and late tickets", () => {
    expect(d.kitchen).toEqual({
      alert_minutes: 10,
      tickets: 3, // A, B, C (everything on D was cancelled)
      timed_items: 4, // A: chai + sandwich (12 min), B: chai + brownie (4 min)
      avg_minutes: 8,
      slowest_ticket_minutes: 12,
      late_tickets: 2, // A took 12 min; C is still cooking after 15 min
      cooking_now: 1,
      late_now: 1,
    });
  });

  it("top dishes by quantity, with the veg mark type", () => {
    expect(d.top_dishes).toEqual([
      // A 2 (₹120 with the shot) + B 1 (free) + C 1 + shop bill 3 (₹90). D's cancelled chai is not counted.
      { product_id: chai, name: "Masala chai", variant_label: null, food_type: "veg", quantity: 7, value_paise: 24000 },
      // B 1 + E 2 at the menu price (₹100 before tax).
      { product_id: brownie, name: "Brownie", variant_label: null, food_type: "egg", quantity: 3, value_paise: 30000 },
      { product_id: sandwich, name: "Chicken sandwich", variant_label: null, food_type: "non_veg", quantity: 1, value_paise: 15000 },
    ]);
  });

  it("guests: new and returning", () => {
    // Asha came last week (returning), Ravi is new, A was a walk-in.
    expect(d.guests).toEqual({ new: 1, returning: 1, walk_in_bills: 1 });
  });

  it("cancellations after the KOT and free dishes, with who and why", () => {
    expect(d.cancellations).toMatchObject({ count: 1, quantity: 1, value_paise: 15000, orders_count: 1, orders_value_paise: 3000 });
    expect(d.cancellations.recent).toHaveLength(1);
    expect(d.cancellations.recent[0]).toMatchObject({
      id: voidedSandwich, order_id: orderC, order_no: orderCNo, name: "Chicken sandwich", quantity: 1,
      value_paise: 15000, reason: "guest changed mind", by_name: "Kiran",
    });
    expect(d.free_dishes).toMatchObject({ count: 1, quantity: 1, value_paise: 3000 });
    expect(d.free_dishes.recent[0]).toMatchObject({
      id: compedChai, order_id: orderB, name: "Masala chai", value_paise: 3000, reason: "birthday guest", by_name: "Kiran",
    });
  });
});

describe("other days", () => {
  it("yesterday is quiet; the running orders and kitchen queue are still 'now'", async () => {
    const d = await dashboard(manager, biz.outletId, yesterday);
    expect(d.date).toBe(yesterday);
    expect(d.is_today).toBe(false);
    expect(d.sales).toMatchObject({ total_paise: 0, bill_count: 0, average_paise: 0 });
    expect(d.last_week.same_time_paise).toBeNull();
    expect(d.orders.count).toBe(0);
    expect(d.top_dishes).toEqual([]);
    expect(d.payment_modes).toEqual([]);
    expect(d.kitchen).toMatchObject({ tickets: 0, avg_minutes: null, late_tickets: 0, cooking_now: 1, late_now: 1 });
    expect(d.running).toMatchObject({ orders: 2, tables_busy: 2 });
    expect(d.cancellations).toMatchObject({ count: 0, orders_count: 0, recent: [] });
    expect(d.free_dishes).toMatchObject({ count: 0, recent: [] });
  });

  it("last week's day shows that bill, and Asha as a new guest then", async () => {
    const d = await dashboard(owner, biz.outletId, lastWeek);
    expect(d.sales).toMatchObject({ total_paise: 21000, bill_count: 1 });
    expect(d.payment_modes).toEqual([{ mode: "cash", amount_paise: 21000, payment_count: 1 }]);
    expect(d.guests).toEqual({ new: 1, returning: 0, walk_in_bills: 0 });
    expect(d.top_dishes.map((x: Row) => [x.name, x.quantity])).toEqual([["Masala chai", 2], ["Chicken sandwich", 1]]);
  });

  it("refuses a day in the future", async () => {
    let error: (Error & { hint?: string }) | null = null;
    try {
      const tomorrow = (await db.query<{ d: string }>(`select (public.ist_today() + 1)::text as d`)).rows[0].d;
      await dashboard(owner, biz.outletId, tomorrow);
    } catch (e) {
      error = e as Error & { hint?: string };
    }
    expect(error?.hint).toBe("invalid_date");
  });

  it("the second outlet has its own numbers", async () => {
    const d = await dashboard(owner, outlet2);
    expect(d.sales).toMatchObject({ total_paise: 15000, bill_count: 1 });
    expect(d.running).toMatchObject({ orders: 0, tables_busy: 0, tables_total: 1, oldest_minutes: null, value_paise: 0 });
    expect(d.orders.count).toBe(0);
  });
});

describe("who may see it", () => {
  it("needs dashboard.view: captains, the kitchen and cashiers are refused", async () => {
    for (const user of [captain, kitchen, cashier]) {
      await expectError(dashboard(user, biz.outletId), /not allowed/i);
    }
    expect((await dashboard(manager, biz.outletId)).sales.total_paise).toBe(46500);
  });

  it("a manager limited to one outlet sees only that outlet", async () => {
    expect((await dashboard(managerOut1, biz.outletId)).sales.total_paise).toBe(46500);
    await expectError(dashboard(managerOut1, outlet2), /not allowed/i);
  });

  it("another business sees nothing of this one, and only its own", async () => {
    await expectError(dashboard(outsider, biz.outletId), /not allowed/i);
    await expectError(dashboard(owner, other.outletId), /not allowed/i);
    const theirs = await dashboard(outsider, other.outletId);
    expect(theirs.sales).toMatchObject({ total_paise: 5000, bill_count: 1 });
    expect(theirs.orders.count).toBe(0);
    expect(theirs.top_dishes).toEqual([{ product_id: otherDish, name: "Other tea", variant_label: null, food_type: "veg", quantity: 1, value_paise: 5000 }]);
  });

  it("an unknown or missing outlet is refused the same way", async () => {
    await expectError(dashboard(owner, randomUUID()), /not allowed/i);
    await expectError(rpc(owner, "restaurant_dashboard", { p_outlet_id: null, p_date: null }), /not allowed/i);
  });

  it("anon cannot call it; the line-value helper is internal", async () => {
    await expectError(asAnon(db, (s) => s.rpc("restaurant_dashboard", { p_outlet_id: biz.outletId, p_date: null })), /permission denied/);
    const can = async (role: string, sig: string) =>
      (await db.query<{ ok: boolean }>(`select has_function_privilege($1, $2, 'execute') as ok`, [role, `public.${sig}`])).rows[0].ok;
    const helper = "restaurant_dashboard_item_paise(numeric, bigint, jsonb)";
    expect(await can("anon", "restaurant_dashboard(uuid, date)")).toBe(false);
    expect(await can("authenticated", "restaurant_dashboard(uuid, date)")).toBe(true);
    expect(await can("anon", helper)).toBe(false);
    expect(await can("authenticated", helper)).toBe(false);
    await expectError(
      rpc(owner, "restaurant_dashboard_item_paise", { p_quantity: 1, p_unit_price_paise: 100, p_modifiers: "[]" }),
      /permission denied/,
    );
  });

  it("values an item at (price + add-ons) × quantity, like Day close", async () => {
    const r = await db.query<{ a: number; b: number; c: number; e: number }>(
      `select public.restaurant_dashboard_item_paise(2, 3000, '[{"price_paise": 3000}, {"price_paise": 500}]')::int as a,
              public.restaurant_dashboard_item_paise(1.5, 10000, '[]')::int as b,
              public.restaurant_dashboard_item_paise(1, 999, null)::int as c,
              public.restaurant_dashboard_item_paise(1, 100, '[{"price_paise": "x"}, {"name": "no price"}]')::int as e`,
    );
    expect(r.rows[0]).toEqual({ a: 13000, b: 15000, c: 999, e: 100 });
  });

  it("gives the same cancellation and free-dish figures as Day close", async () => {
    const exists = await db.query(`select 1 from pg_proc where proname = 'day_close_summary'`);
    if (exists.rows.length === 0) return; // Day close (18) not in this build: nothing to compare.
    const mine = await dashboard(owner, biz.outletId);
    const close = await rpc<Row>(owner, "day_close_summary", { p_outlet_id: biz.outletId, p_date: today });
    expect(mine.sales.total_paise).toBe(Number(close.sales.total_paise));
    expect(mine.sales.bill_count).toBe(Number(close.sales.bill_count));
    expect(mine.cancellations.count).toBe(Number(close.voids.count));
    expect(mine.cancellations.value_paise).toBe(Number(close.voids.amount_paise));
    expect(mine.free_dishes.count).toBe(Number(close.comps.count));
    expect(mine.free_dishes.value_paise).toBe(Number(close.comps.amount_paise));
    expect(mine.cancellations.orders_count).toBe(Number(close.orders.cancelled.after_kot));
    expect(mine.orders.count).toBe(Number(close.orders.count));
    expect(mine.orders.covers).toBe(Number(close.orders.guests));
    expect(mine.running.value_paise).toBe(Number(close.orders.running.amount_paise));
  });
});

// Runs last: it adds orders at the second outlet, which the tests above expect to be empty.
describe("an item cancelled, then the whole order", () => {
  it("counts the item once, and names staff without a name by their email's first part", async () => {
    const nameless = await createUser(db, "nameless.cook@dash.in", "");
    await addMember(db, biz, nameless, "manager");

    // F at the second outlet: a sandwich and a chai sent; the sandwich is cancelled, then the whole order.
    const f = await openOrder(cashier, { outlet_id: outlet2, order_type: "takeaway", channel: "counter" });
    const [fSandwich] = await addItems(cashier, f.id, [{ product_id: sandwich, quantity: 1 }, { product_id: chai, quantity: 1 }]);
    await rpc(cashier, "send_kot", { p_order_id: f.id });
    await rpc(nameless, "void_order_item", { p_item_id: fSandwich, p_reason: "dropped it" });
    await rpc(manager, "cancel_order", { p_order_id: f.id, p_reason: "guest left" });

    const d = await dashboard(owner, outlet2);
    // ₹150 for the sandwich as an item, ₹30 for the chai with the whole order: ₹180 lost, not ₹330.
    expect(d.cancellations).toMatchObject({ count: 1, quantity: 1, value_paise: 15000, orders_count: 1, orders_value_paise: 3000 });
    expect(d.cancellations.recent[0]).toMatchObject({ id: fSandwich, order_id: f.id, reason: "dropped it", by_name: "nameless.cook" });
    // A cancelled order is not an order of the day, nothing is left in the kitchen, nothing is running.
    expect(d.orders.count).toBe(0);
    expect(d.kitchen).toMatchObject({ tickets: 0, cooking_now: 0, late_tickets: 0 });
    expect(d.running).toMatchObject({ orders: 0, value_paise: 0 });
    expect(d.top_dishes.map((x: Row) => x.name)).toEqual(["Masala chai"]); // only the posted bill of 5 chai

    const exists = await db.query(`select 1 from pg_proc where proname = 'day_close_summary'`);
    if (exists.rows.length === 0) return;
    const close = await rpc<Row>(owner, "day_close_summary", { p_outlet_id: outlet2, p_date: today });
    expect(d.cancellations.count).toBe(Number(close.voids.count));
    expect(d.cancellations.value_paise).toBe(Number(close.voids.amount_paise));
    expect(d.cancellations.orders_count).toBe(Number(close.orders.cancelled.after_kot));
  });
});
