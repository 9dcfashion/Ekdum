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
import { buildInvoicePayload } from "./payload";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/*
 * Reward points (docs/RESTAURANTS.md §2, W2-LOYALTY), through the real order →
 * settle flow: open_order → add_order_items → ensure_order_bill →
 * post_sales_invoice → link_order_bill (the trigger earns the points).
 */

let db: Db;
let owner: string, cashier: string, captain: string, kitchen: string, outsider: string;
let biz: TestBusiness, other: TestBusiness;
let latte: string, brownie: string, coffee: string, coffeeLarge: string, otherDish: string;
let brownieReward: string;

// ── helpers ─────────────────────────────────────────────────────────────────

function rpc<T = any>(user: string, fn: string, args: Record<string, unknown>): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  return asUser(db, user, (s) => s.rpc<T>(fn, args));
}

async function expectHint(promise: Promise<unknown>, hint: string): Promise<void> {
  let error: (Error & { hint?: string }) | null = null;
  try {
    await promise;
  } catch (e) {
    error = e as Error & { hint?: string };
  }
  if (!error) throw new Error(`Expected an error with hint "${hint}", but the call succeeded`);
  expect(error.hint, error.message).toBe(hint);
}

let phoneSeq = 0;
async function guest(business: TestBusiness, name: string, whatsapp = true): Promise<{ id: string; phone: string }> {
  phoneSeq += 1;
  const phone = `+9198${String(76543000 + phoneSeq).padStart(8, "0")}`;
  const r = await db.query<{ id: string }>(
    `insert into public.customers (business_id, name, phone, whatsapp_opt_in) values ($1, $2, $3, $4) returning id`,
    [business.id, name, phone, whatsapp],
  );
  return { id: r.rows[0].id, phone };
}

function openOrder(user: string, over: Record<string, unknown> = {}) {
  return rpc<{ id: string; order_no: number }>(user, "open_order", {
    p: JSON.stringify({ client_uuid: randomUUID(), outlet_id: biz.outletId, order_type: "takeaway", channel: "counter", ...over }),
  });
}

function addItems(user: string, orderId: string, items: Record<string, unknown>[]) {
  return rpc<{ item_ids: string[] }>(user, "add_order_items", { p_order_id: orderId, p_items: JSON.stringify(items) });
}

/** Post a bill of an order the way the settle screen does (free dishes as ₹0 lines) and link it. */
async function settle(orderId: string, customerId: string | null = null, billNo = 1): Promise<string> {
  const key = await rpc<string>(cashier, "ensure_order_bill", { p_order_id: orderId, p_bill_no: billNo });
  const items = (await db.query<Row>(
    `select * from public.order_items where order_id = $1 and bill_no = $2 and status <> 'void' order by created_at, id`,
    [orderId, billNo],
  )).rows;
  const payload = buildInvoicePayload({
    businessId: biz.id,
    outletId: biz.outletId,
    clientUuid: key,
    customerId,
    lines: items.map((i) => ({
      productId: i.is_comp ? null : i.product_id,
      description: i.is_comp ? `${i.name} (complimentary)` : i.name,
      quantity: i.quantity,
      unitPricePaise: i.is_comp ? 0 : Number(i.unit_price_paise),
      priceIncludesTax: i.price_includes_tax,
      gstRate: Number(i.gst_rate),
      hsnCode: i.hsn_code ?? "996331",
    })),
  });
  const posted = await asService(db, (s) =>
    s.rpc<{ invoice_id: string }>("post_sales_invoice", { p_actor: cashier, p: JSON.stringify(payload) }),
  );
  await rpc(cashier, "link_order_bill", { p_order_id: orderId, p_bill_no: billNo, p_invoice_id: posted.invoice_id });
  return posted.invoice_id;
}

/** A paid order for a guest: n lattes at ₹206. */
async function visit(customerId: string | null, lattes = 2, opts: { billCustomer?: string | null } = {}) {
  const order = await openOrder(captain, customerId ? { customer_id: customerId } : {});
  await addItems(captain, order.id, [{ product_id: latte, quantity: lattes }]);
  const invoiceId = await settle(order.id, opts.billCustomer === undefined ? customerId : opts.billCustomer);
  return { orderId: order.id, invoiceId };
}

async function ledger(customerId: string): Promise<Row[]> {
  return (await db.query<Row>(
    `select * from public.loyalty_ledger where customer_id = $1 order by created_at, id`,
    [customerId],
  )).rows.map((r) => ({ ...r, delta: Number(r.delta) }));
}

async function balanceOf(customerId: string): Promise<number> {
  const r = await db.query<{ b: string }>(
    `select coalesce(sum(delta), 0)::text as b from public.loyalty_ledger where customer_id = $1`,
    [customerId],
  );
  return Number(r.rows[0].b);
}

async function give(customerId: string, points: number) {
  return rpc(owner, "adjust_points", { p_customer_id: customerId, p_delta: points, p_note: "Welcome points" });
}

async function redeem(user: string, orderId: string, rewardId = brownieReward) {
  return rpc<{ item_id: string; bill_no: number; points: number; balance: number }>(user, "redeem_reward", {
    p_order_id: orderId,
    p_reward_id: rewardId,
  });
}

async function setProgramme(enabled: boolean, over: { points_per_100?: number; expiry_months?: number } = {}) {
  await db.query(
    `update public.loyalty_programs set enabled = $2, points_per_100 = $3, expiry_months = $4 where business_id = $1`,
    [biz.id, enabled, over.points_per_100 ?? 20, over.expiry_months ?? 12],
  );
}

/** Move a guest's whole points history back in time (superuser, guard off for this one update). */
async function age(customerId: string, interval: string) {
  await db.exec(`alter table public.loyalty_ledger disable trigger loyalty_ledger_guard`);
  try {
    await db.query(
      `update public.loyalty_ledger set created_at = created_at - $2::interval where customer_id = $1`,
      [customerId, interval],
    );
  } finally {
    await db.exec(`alter table public.loyalty_ledger enable trigger loyalty_ledger_guard`);
  }
}

// ── setup ───────────────────────────────────────────────────────────────────

beforeAll(async () => {
  db = await createDb();
  owner = await createUser(db, "owner@points.in", "Owner");
  cashier = await createUser(db, "cashier@points.in");
  captain = await createUser(db, "captain@points.in");
  kitchen = await createUser(db, "kitchen@points.in");
  outsider = await createUser(db, "outsider@points.in");

  biz = await createBusiness(db, owner, { name: "Brew and Bun", prefix: "L" });
  other = await createBusiness(db, outsider, { name: "Other Cafe", prefix: "M" });
  await makeRestaurant(db, biz);
  await makeRestaurant(db, other);
  await addMember(db, biz, cashier, "cashier");
  await addMember(db, biz, captain, "captain");
  await addMember(db, biz, kitchen, "kitchen");

  latte = await createDish(db, biz, { name: "Latte", sale_price_paise: 206_00 });
  brownie = await createDish(db, biz, { name: "Brownie", sale_price_paise: 120_00, food_type: "egg" });
  coffee = await createDish(db, biz, { name: "Cold Coffee", has_variants: true });
  coffeeLarge = await createDish(db, biz, { name: "Cold Coffee", variant_of: coffee, variant_label: "Large", sale_price_paise: 180_00 });
  otherDish = await createDish(db, other, { name: "Their Brownie" });
});

// ── programme and rewards ───────────────────────────────────────────────────

describe("programme and rewards", () => {
  it("only loyalty.manage changes them; every member can read them; other businesses see nothing", async () => {
    await expectError(
      asUser(db, cashier, (s) => s.query(`insert into public.loyalty_programs (business_id, enabled) values ($1, true)`, [biz.id])),
      /row-level security/,
    );
    await asUser(db, owner, (s) =>
      s.query(`insert into public.loyalty_programs (business_id, enabled, points_per_100, expiry_months) values ($1, true, 20, 12)`, [biz.id]),
    );
    const prog = (await db.query<Row>(`select * from public.loyalty_programs where business_id = $1`, [biz.id])).rows[0];
    expect(prog).toMatchObject({ enabled: true, points_per_100: 20, expiry_months: 12, updated_by: owner });
    const audit = await db.query(`select 1 from public.audit_log where action = 'loyalty.programme_saved' and entity_id = $1`, [biz.id]);
    expect(audit.rows).toHaveLength(1);

    await expectError(
      asUser(db, owner, (s) => s.query(`update public.loyalty_programs set points_per_100 = 0 where business_id = $1`, [biz.id])),
      /check constraint/,
    );

    const reward = await asUser(db, owner, (s) =>
      s.one<{ id: string }>(
        `insert into public.loyalty_rewards (business_id, name, points, product_id) values ($1, ' Brownie ', 500, $2) returning id`,
        [biz.id, brownie],
      ),
    );
    brownieReward = reward.id;
    expect((await db.query<Row>(`select name, created_by from public.loyalty_rewards where id = $1`, [brownieReward])).rows[0]).toEqual({
      name: "Brownie",
      created_by: owner,
    });
    // Who added a reward is the signed-in user, whatever the browser sends.
    await asUser(db, owner, (s) => s.query(`update public.loyalty_rewards set created_by = $2 where id = $1`, [brownieReward, cashier]));
    expect((await db.query<Row>(`select created_by from public.loyalty_rewards where id = $1`, [brownieReward])).rows[0].created_by).toBe(owner);

    await expectError(
      asUser(db, cashier, (s) =>
        s.query(`insert into public.loyalty_rewards (business_id, name, points, product_id) values ($1, 'Latte', 100, $2)`, [biz.id, latte]),
      ),
      /row-level security/,
    );
    await asUser(db, cashier, async (s) => {
      expect(await s.query(`update public.loyalty_rewards set points = 1 returning id`)).toHaveLength(0);
      expect(await s.query(`delete from public.loyalty_rewards returning id`)).toHaveLength(0);
      expect(await s.query(`update public.loyalty_programs set enabled = false returning business_id`)).toHaveLength(0);
    });
    await asUser(db, kitchen, async (s) => {
      expect(await s.query(`select id from public.loyalty_rewards`)).toHaveLength(1);
      expect(await s.query(`select business_id from public.loyalty_programs`)).toHaveLength(1);
    });
    await asUser(db, outsider, async (s) => {
      expect(await s.query(`select 1 from public.loyalty_rewards`)).toHaveLength(0);
      expect(await s.query(`select 1 from public.loyalty_programs`)).toHaveLength(0);
      expect(await s.query(`update public.loyalty_rewards set points = 1 returning id`)).toHaveLength(0);
    });
    await expectError(asUser(db, owner, (s) => s.query(`truncate public.loyalty_rewards`)), /permission denied/);
    await expectError(asUser(db, owner, (s) => s.query(`delete from public.loyalty_programs`)), /permission denied/);
  });

  it("a reward is a dish of this business that can be sold as it is", async () => {
    const add = (product: string, business = biz.id) =>
      asUser(db, owner, (s) =>
        s.query(`insert into public.loyalty_rewards (business_id, name, points, product_id) values ($1, 'Large Cold Coffee', 1000, $2)`, [business, product]),
      );
    await expectHint(add(coffee), "choose_variant");
    await expectHint(add(otherDish), "reward_dish_invalid");
    await add(coffeeLarge);
    await expectError(add(coffeeLarge), /loyalty_rewards_product_uniq/);
    const audit = await db.query(`select 1 from public.audit_log where action = 'loyalty.reward_added' and business_id = $1`, [biz.id]);
    expect(audit.rows.length).toBeGreaterThanOrEqual(2);
  });
});

// ── earning ─────────────────────────────────────────────────────────────────

describe("earning", () => {
  it("a paid bill earns points and the guest gets one WhatsApp message", async () => {
    const rohan = await guest(biz, "rohan sharma");
    const { orderId, invoiceId } = await visit(rohan.id);

    const total = Number((await db.query<Row>(`select total_paise from public.sales_invoices where id = $1`, [invoiceId])).rows[0].total_paise);
    expect(total).toBe(412_00);
    const rows = await ledger(rohan.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "earn", delta: 82, invoice_id: invoiceId, order_id: orderId, created_by: cashier });

    const jobs = (await db.query<Row>(`select * from public.notification_jobs where dedupe_key = $1`, [`loyalty:${invoiceId}`])).rows;
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ channel: "whatsapp", template: "message", recipient: rohan.phone });
    expect(jobs[0].payload).toMatchObject({ kind: "loyalty", consent: "transactional", customer_id: rohan.id });
    expect(jobs[0].payload.text).toBe(
      "Thanks for coming in, Rohan! You earned 82 points on today's bill of ₹412 at Brew and Bun. Balance: 82 points — only 418 more for a free Brownie.",
    );
    expect(jobs[0].payload.meta_template).toEqual({
      name_env: "META_WA_LOYALTY_TEMPLATE_NAME",
      params: ["Rohan", "Brew and Bun", "82", "₹412", "82", "Only 418 more for a free Brownie."],
    });

    // Linking again (a retried settle) earns nothing more and sends nothing more.
    expect(await rpc(cashier, "link_order_bill", { p_order_id: orderId, p_bill_no: 1, p_invoice_id: invoiceId })).toEqual({ settled: true });
    expect(await ledger(rohan.id)).toHaveLength(1);
    expect((await db.query(`select 1 from public.notification_jobs where dedupe_key like 'loyalty:%' and recipient = $1`, [rohan.phone])).rows).toHaveLength(1);
  });

  it("says which reward the balance gets, and sends nothing to a guest who did not say yes to WhatsApp", async () => {
    const asha = await guest(biz, "Asha", true);
    await give(asha.id, 450);
    const first = await visit(asha.id);
    const text = (await db.query<Row>(`select payload from public.notification_jobs where dedupe_key = $1`, [`loyalty:${first.invoiceId}`])).rows[0]
      .payload.text as string;
    expect(text).toContain("Balance: 532 points — that's a free Brownie.");

    const priya = await guest(biz, "Priya", false);
    const second = await visit(priya.id);
    expect(await balanceOf(priya.id)).toBe(82);
    expect((await db.query(`select 1 from public.notification_jobs where dedupe_key = $1`, [`loyalty:${second.invoiceId}`])).rows).toHaveLength(0);
  });

  it("earns nothing when the programme is off or nobody is on the bill; the guest on the bill earns otherwise", async () => {
    const vikram = await guest(biz, "Vikram");
    await setProgramme(false);
    try {
      await visit(vikram.id);
    } finally {
      await setProgramme(true);
    }
    expect(await ledger(vikram.id)).toHaveLength(0);

    const before = Number((await db.query<Row>(`select count(*) from public.loyalty_ledger where business_id = $1`, [biz.id])).rows[0].count);
    await visit(null);
    const after = Number((await db.query<Row>(`select count(*) from public.loyalty_ledger where business_id = $1`, [biz.id])).rows[0].count);
    expect(after).toBe(before);

    // No guest on the order, but the cashier put Vikram on the bill.
    await visit(null, 1, { billCustomer: vikram.id });
    expect(await balanceOf(vikram.id)).toBe(41); // ₹206 at 20 per ₹100
  });

  it("points expire when the guest has not been in for the expiry months", async () => {
    const meera = await guest(biz, "Meera");
    await visit(meera.id); // 82
    await age(meera.id, "13 months");

    const lapsed = await rpc<Row>(captain, "loyalty_balance", { p_customer_id: meera.id });
    expect(lapsed).toMatchObject({ points: 0, expired_points: 82, expires_on: null, enabled: true, expiry_months: 12 });

    await visit(meera.id, 1); // 41
    const rows = await ledger(meera.id);
    // The expiry and the new points are written in the same moment: compare without order.
    expect(rows.map((r) => `${r.kind}:${r.delta}`).sort()).toEqual(["earn:41", "earn:82", "expire:-82"]);
    expect(rows.find((r) => r.kind === "expire")?.note).toBe("No visit for 12 months");
    const fresh = await rpc<Row>(captain, "loyalty_balance", { p_customer_id: meera.id });
    expect(fresh).toMatchObject({ points: 41, expired_points: 0, expiring_soon: false });
    expect(fresh.expires_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(fresh.next_reward).toMatchObject({ name: "Brownie", points: 500, short_by: 459 });
  });

  it("cancelling the bill takes its points back", async () => {
    const neha = await guest(biz, "Neha");
    const { invoiceId } = await visit(neha.id);
    await rpc(owner, "cancel_sales_invoice", { p_invoice_id: invoiceId, p_reason: "Wrong table billed" });
    const rows = await ledger(neha.id);
    expect(rows.map((r) => [r.kind, r.delta])).toEqual([
      ["earn", 82],
      ["reverse", -82],
    ]);
    expect(rows[1].invoice_id).toBe(invoiceId);
    expect(await balanceOf(neha.id)).toBe(0);
  });

  it("a split bill with the same guest on every part earns on each part but sends one message", async () => {
    const ravi = await guest(biz, "Ravi");
    const order = await openOrder(captain, { customer_id: ravi.id });
    const { item_ids } = await addItems(captain, order.id, [
      { product_id: latte, quantity: 1 },
      { product_id: latte, quantity: 1 },
    ]);
    await rpc(cashier, "set_item_bill", { p_item_ids: [item_ids[1]], p_bill_no: 2 });
    const first = await settle(order.id, ravi.id, 1);
    const second = await settle(order.id, ravi.id, 2);

    expect((await ledger(ravi.id)).map((r) => [r.kind, r.delta, r.invoice_id])).toEqual([
      ["earn", 41, first],
      ["earn", 41, second],
    ]);
    const jobs = (await db.query<Row>(`select dedupe_key from public.notification_jobs where recipient = $1`, [ravi.phone])).rows;
    expect(jobs.map((j) => j.dedupe_key).filter((k: string) => k.startsWith("loyalty:"))).toEqual([`loyalty:${first}`]);
  });
});

// ── redeeming ───────────────────────────────────────────────────────────────

describe("redeeming", () => {
  it("puts the reward dish on the order for free and takes the points", async () => {
    const kavya = await guest(biz, "Kavya");
    await give(kavya.id, 600);
    const order = await openOrder(captain, { customer_id: kavya.id });
    await addItems(captain, order.id, [{ product_id: latte, quantity: 1 }]);

    const r = await redeem(captain, order.id);
    expect(r).toMatchObject({ bill_no: 1, points: 500, balance: 100 });
    const item = (await db.query<Row>(`select * from public.order_items where id = $1`, [r.item_id])).rows[0];
    expect(item).toMatchObject({
      product_id: brownie, name: "Brownie", is_comp: true, comp_reason: "Reward: Brownie (500 pts)", status: "new",
      bill_no: 1, gst_rate: "5.00", hsn_code: "996331", unit_code: "NOS", created_by: captain,
    });
    expect(Number(item.unit_price_paise)).toBe(120_00);
    expect(Number(item.quantity)).toBe(1);
    const rows = await ledger(kavya.id);
    expect(rows.find((x) => x.kind === "redeem")).toMatchObject({ kind: "redeem", delta: -500, order_id: order.id, order_item_id: r.item_id, reward_id: brownieReward });
    expect((await db.query(`select 1 from public.audit_log where action = 'loyalty.redeemed' and entity_id = $1`, [r.item_id])).rows).toHaveLength(1);

    // Not enough left for another; the quantity of the free dish is fixed (the note is not).
    await expectHint(redeem(captain, order.id), "not_enough_points");
    await expectHint(rpc(captain, "update_order_item", { p_item_id: r.item_id, p_quantity: 2, p_note: null }), "reward_item");
    await rpc(captain, "update_order_item", { p_item_id: r.item_id, p_quantity: null, p_note: "Warm it up" });

    // Paid: the free dish posts at ₹0 and only the latte earns points. The redeem is final.
    const invoiceId = await settle(order.id, kavya.id);
    const inv = (await db.query<Row>(`select total_paise from public.sales_invoices where id = $1`, [invoiceId])).rows[0];
    expect(Number(inv.total_paise)).toBe(206_00);
    expect(await balanceOf(kavya.id)).toBe(100 + 41);
    expect((await db.query<Row>(`select status from public.orders where id = $1`, [order.id])).rows[0].status).toBe("settled");
  });

  it("gives the points back when the dish is removed, cancelled or charged, or the order is cancelled — once", async () => {
    const dev = await guest(biz, "Dev");
    await give(dev.id, 2000);

    // Removed before it went to the kitchen.
    const a = await openOrder(captain, { customer_id: dev.id });
    const ra = await redeem(captain, a.id);
    await rpc(captain, "remove_order_item", { p_item_id: ra.item_id });
    expect(await balanceOf(dev.id)).toBe(2000);

    // Cancelled after the KOT.
    const rb = await redeem(captain, a.id);
    await rpc(captain, "send_kot", { p_order_id: a.id });
    await rpc(owner, "void_order_item", { p_item_id: rb.item_id, p_reason: "Guest changed mind" });
    expect(await balanceOf(dev.id)).toBe(2000);

    // Charged after all.
    const rc = await redeem(captain, a.id);
    await rpc(owner, "comp_order_item", { p_item_id: rc.item_id, p_comp: false, p_reason: null });
    expect(await balanceOf(dev.id)).toBe(2000);
    // Comped again by hand: that is a normal free dish now, not a reward.
    await rpc(owner, "comp_order_item", { p_item_id: rc.item_id, p_comp: true, p_reason: "Birthday" });
    expect(await balanceOf(dev.id)).toBe(2000);

    // The whole order cancelled (the dish is voided and the order cancelled: one refund).
    const rd = await redeem(captain, a.id);
    expect(await balanceOf(dev.id)).toBe(1500);
    await rpc(owner, "cancel_order", { p_order_id: a.id, p_reason: "Guest left" });
    expect(await balanceOf(dev.id)).toBe(2000);

    const refunds = (await ledger(dev.id)).filter((r) => r.kind === "refund");
    expect(refunds.map((r) => r.order_item_id).sort()).toEqual([ra.item_id, rb.item_id, rc.item_id, rd.item_id].sort());
    expect(refunds.map((r) => r.note).sort()).toEqual([
      "Points back: reward dish cancelled",
      "Points back: reward dish cancelled",
      "Points back: reward dish charged",
      "Points back: reward dish removed",
    ]);
    // A cancelled order that is cancelled again gives nothing more.
    await rpc(owner, "cancel_order", { p_order_id: a.id, p_reason: "Again" });
    expect(await balanceOf(dev.id)).toBe(2000);
  });

  it("a retried tap (same request id) gives the reward once", async () => {
    const ira = await guest(biz, "Ira");
    await give(ira.id, 1200);
    const order = await openOrder(captain, { customer_id: ira.id });
    const id = randomUUID();
    const tap = (orderId = order.id, rewardId = brownieReward) =>
      rpc<Row>(captain, "redeem_reward", { p_order_id: orderId, p_reward_id: rewardId, p_client_uuid: id });

    const first = await tap();
    expect(first).toMatchObject({ points: 500, balance: 700, duplicate: false });
    const again = await tap();
    expect(again).toEqual({ item_id: first.item_id, bill_no: 1, points: 500, balance: 700, name: "Brownie", duplicate: true });
    expect(await balanceOf(ira.id)).toBe(700);
    expect((await db.query(`select 1 from public.order_items where order_id = $1`, [order.id])).rows).toHaveLength(1);

    // The same id for another reward or another order is refused; a new id gives another one.
    const coffeeReward = (await db.query<Row>(`select id from public.loyalty_rewards where product_id = $1`, [coffeeLarge])).rows[0].id;
    await expectHint(tap(order.id, coffeeReward), "invalid");
    const elsewhere = await openOrder(captain, { customer_id: ira.id });
    await expectHint(tap(elsewhere.id), "invalid");
    await rpc(captain, "redeem_reward", { p_order_id: order.id, p_reward_id: brownieReward, p_client_uuid: randomUUID() });
    expect(await balanceOf(ira.id)).toBe(200);

    // Cancelling the order gives both back.
    await rpc(captain, "cancel_order", { p_order_id: order.id, p_reason: "Test over" });
    expect(await balanceOf(ira.id)).toBe(1200);
  });

  it("finds the guest from the phone on the order, and explains what is missing", async () => {
    const sunil = await guest(biz, "Sunil");
    await give(sunil.id, 500);
    const byPhone = await openOrder(captain, { customer_phone: sunil.phone });
    expect((await db.query<Row>(`select customer_id from public.orders where id = $1`, [byPhone.id])).rows[0].customer_id).toBeNull();
    await redeem(captain, byPhone.id);
    expect((await db.query<Row>(`select customer_id from public.orders where id = $1`, [byPhone.id])).rows[0].customer_id).toBe(sunil.id);
    expect(await balanceOf(sunil.id)).toBe(0);

    const nobody = await openOrder(captain);
    await expectHint(redeem(captain, nobody.id), "no_guest");

    const arjun = await guest(biz, "Arjun");
    await give(arjun.id, 5000);
    const order = await openOrder(captain, { customer_id: arjun.id });

    await setProgramme(false);
    try {
      await expectHint(redeem(captain, order.id), "loyalty_off");
    } finally {
      await setProgramme(true);
    }

    await db.query(`update public.products set sold_out_on = public.ist_today() where id = $1`, [brownie]);
    try {
      await expectHint(redeem(captain, order.id), "sold_out");
    } finally {
      await db.query(`update public.products set sold_out_on = null where id = $1`, [brownie]);
    }

    await db.query(`update public.loyalty_rewards set is_active = false where id = $1`, [brownieReward]);
    try {
      await expectHint(redeem(captain, order.id), "reward_unavailable");
    } finally {
      await db.query(`update public.loyalty_rewards set is_active = true where id = $1`, [brownieReward]);
    }

    await rpc(captain, "cancel_order", { p_order_id: order.id, p_reason: "Test over" });
    await expectHint(redeem(captain, order.id), "order_closed");
    expect(await balanceOf(arjun.id)).toBe(5000);
  });
});

// ── permissions, isolation, history ─────────────────────────────────────────

describe("permissions and isolation", () => {
  it("each function checks its permission, and other businesses get nothing", async () => {
    const tara = await guest(biz, "Tara");
    const theirs = await guest(other, "Their guest");
    await give(tara.id, 800);
    const order = await openOrder(captain, { customer_id: tara.id });

    // Captain (orders.take, customers.view) reads balances and gives rewards; the kitchen does neither.
    const bal = await rpc<Row>(captain, "loyalty_balance", { p_customer_id: tara.id });
    expect(bal).toMatchObject({ points: 800, enabled: true, points_per_100: 20 });
    expect(bal.available_rewards.map((r: Row) => [r.name, r.can_afford, r.available])).toEqual([
      ["Brownie", true, true],
      ["Large Cold Coffee", false, true],
    ]);
    await expectError(rpc(kitchen, "loyalty_balance", { p_customer_id: tara.id }), /not allowed/i);
    await expectError(redeem(kitchen, order.id), /not allowed/i);

    // Only loyalty.manage adjusts points or sees the overview.
    await expectError(rpc(cashier, "adjust_points", { p_customer_id: tara.id, p_delta: 10, p_note: "Nice guest" }), /not allowed/i);
    await expectError(rpc(cashier, "loyalty_overview", { p_business_id: biz.id }), /not allowed/i);
    await expectHint(rpc(owner, "adjust_points", { p_customer_id: tara.id, p_delta: -801, p_note: "Too many" }), "not_enough_points");
    await expectHint(rpc(owner, "adjust_points", { p_customer_id: tara.id, p_delta: 10, p_note: " " }), "reason_required");
    await expectHint(rpc(owner, "adjust_points", { p_customer_id: tara.id, p_delta: 0, p_note: "Nothing" }), "invalid");
    expect(await rpc(owner, "adjust_points", { p_customer_id: tara.id, p_delta: -300, p_note: "Typed twice" })).toEqual({ points: 500 });
    const audit = (await db.query<Row>(`select * from public.audit_log where action = 'loyalty.points_adjusted' and entity_id = $1 order by created_at`, [tara.id])).rows;
    expect(audit.at(-1)?.after).toMatchObject({ points: 500, delta: -300, note: "Typed twice" });

    // Other businesses.
    await expectError(rpc(outsider, "loyalty_balance", { p_customer_id: tara.id }), /not allowed/i);
    await expectError(redeem(outsider, order.id), /not allowed/i);
    await expectError(rpc(outsider, "adjust_points", { p_customer_id: tara.id, p_delta: 10, p_note: "Hello there" }), /not allowed/i);
    await expectError(rpc(outsider, "loyalty_overview", { p_business_id: biz.id }), /not allowed/i);
    await expectError(rpc(owner, "loyalty_balance", { p_customer_id: theirs.id }), /not allowed/i);
    await expectError(rpc(owner, "adjust_points", { p_customer_id: theirs.id, p_delta: 10, p_note: "Not mine" }), /not allowed/i);
    await asUser(db, outsider, async (s) => {
      expect(await s.query(`select 1 from public.loyalty_ledger`)).toHaveLength(0);
    });
    // A reward of another business cannot be used on this order.
    const theirReward = await asUser(db, outsider, async (s) => {
      await s.query(`insert into public.loyalty_programs (business_id, enabled) values ($1, true)`, [other.id]);
      return s.one<{ id: string }>(
        `insert into public.loyalty_rewards (business_id, name, points, product_id) values ($1, 'Theirs', 1, $2) returning id`,
        [other.id, otherDish],
      );
    });
    await expectHint(redeem(captain, order.id, theirReward.id), "reward_unavailable");

    // The kitchen cannot read the points history; captains (customers.view) can.
    await asUser(db, kitchen, async (s) => expect(await s.query(`select 1 from public.loyalty_ledger`)).toHaveLength(0));
    await asUser(db, captain, async (s) =>
      expect((await s.query(`select 1 from public.loyalty_ledger where customer_id = $1`, [tara.id])).length).toBeGreaterThan(0),
    );

    // Anonymous visitors: nothing at all.
    await expectError(asAnon(db, (s) => s.query(`select 1 from public.loyalty_ledger`)), /permission denied/);
    await expectError(asAnon(db, (s) => s.query(`select 1 from public.loyalty_rewards`)), /permission denied/);
    await expectError(asAnon(db, (s) => s.rpc("loyalty_balance", { p_customer_id: tara.id })), /permission denied/);
    await expectError(asAnon(db, (s) => s.rpc("redeem_reward", { p_order_id: order.id, p_reward_id: brownieReward })), /permission denied/);

    // Internal helpers are not callable by signed-in users.
    await expectError(rpc(owner, "loyalty_earn", { p_invoice_id: randomUUID(), p_order_id: order.id }), /permission denied/);
    await expectError(rpc(owner, "loyalty_refund_item", { p_item_id: randomUUID(), p_note: "x" }), /permission denied/);
  });

  it("the points history is append-only", async () => {
    const zoya = await guest(biz, "Zoya");
    const { invoiceId } = await visit(zoya.id);
    const row = (await ledger(zoya.id))[0];

    await expectError(
      asUser(db, owner, (s) =>
        s.query(`insert into public.loyalty_ledger (business_id, customer_id, delta, kind, note) values ($1, $2, 1000, 'adjust', 'x')`, [biz.id, zoya.id]),
      ),
      /permission denied/,
    );
    await expectError(asUser(db, owner, (s) => s.query(`update public.loyalty_ledger set delta = 9999`)), /permission denied/);
    await expectError(asUser(db, owner, (s) => s.query(`delete from public.loyalty_ledger`)), /permission denied/);
    await expectError(asService(db, (s) => s.query(`update public.loyalty_ledger set delta = 9999 where id = $1`, [row.id])), /cannot be changed/);
    await expectError(asService(db, (s) => s.query(`delete from public.loyalty_ledger where id = $1`, [row.id])), /cannot be deleted/);
    await expectError(
      db.query(`insert into public.loyalty_ledger (business_id, customer_id, delta, kind, invoice_id) values ($1, $2, 82, 'earn', $3)`, [biz.id, zoya.id, invoiceId]),
      /loyalty_ledger_earn_uniq/,
    );
    await expectError(
      db.query(`insert into public.loyalty_ledger (business_id, customer_id, delta, kind, note) values ($1, $2, 5, 'adjust', 'x')`, [other.id, zoya.id]),
      /does not belong/,
    );
    await expectError(
      db.query(`insert into public.loyalty_ledger (business_id, customer_id, delta, kind, invoice_id) values ($1, $2, -5, 'earn', $3)`, [biz.id, zoya.id, invoiceId]),
      /check constraint/,
    );
    // Deleting the guest takes the history with it.
    await db.query(`delete from public.customers where id = $1`, [zoya.id]);
    expect(await ledger(zoya.id)).toHaveLength(0);
  });

  it("the overview shows who holds points and what happened lately", async () => {
    const o = await rpc<Row>(owner, "loyalty_overview", { p_business_id: biz.id });
    expect(o.members).toBeGreaterThan(0);
    expect(Number(o.points_out)).toBeGreaterThan(0);
    expect(o.top_guests[0]).toMatchObject({ name: "Arjun", points: 5000 });
    expect(o.recent.length).toBeGreaterThan(0);
    expect(o.recent.length).toBeLessThanOrEqual(20);
    expect(o.last_30_days.earned).toBeGreaterThan(0);
    expect(o.last_30_days.redeemed).toBeGreaterThan(0);

    // Someone who manages rewards but may not see guests gets the figures, not the names.
    const rewardsOnly = await createUser(db, "rewards@points.in");
    const role = (await db.query<{ id: string }>(`insert into public.roles (business_id, name) values ($1, 'Rewards only') returning id`, [biz.id])).rows[0].id;
    await db.query(`insert into public.role_permissions (role_id, permission) values ($1, 'loyalty.manage')`, [role]);
    await addMember(db, biz, rewardsOnly, role);
    const limited = await rpc<Row>(rewardsOnly, "loyalty_overview", { p_business_id: biz.id });
    expect(limited.members).toBe(o.members);
    expect(limited.top_guests).toEqual([]);
    expect(limited.recent).toEqual([]);
  });
});
