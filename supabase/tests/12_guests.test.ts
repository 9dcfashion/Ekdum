import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { addDays } from "@/lib/dates";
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

/*
 * Guest list (docs/RESTAURANTS.md §2.3): visit stats and segments built from
 * real posted bills. Bills are posted through post_sales_invoice and then moved
 * back in time (invoice date and time) by the superuser, with the immutability
 * guard switched off for that one update.
 *
 * Every guest that must NOT be "new this month" has a first visit 32 or more days
 * ago, so the expectations hold whatever day of the month the tests run on.
 */

let db: Db;
let owner: string, manager: string, managerMain: string, captain: string, kitchen: string, messenger: string;
let outsider: string;
let biz: TestBusiness, other: TestBusiness;
let outlet2: string;
let today: string;
let coffee: string, coffeeRegular: string, coffeeLarge: string, sandwich: string, brownie: string, otherDish: string;
let rohan: string, priya: string, vikram: string, meera: string, neha: string, sunil: string, kavya: string;
let arjun: string, dev: string, asha: string, otherGuest: string;

const SEGMENTS = ["all", "slipping_away", "new_this_month", "regulars", "big_spenders", "birthdays_this_week"];

function rpc<T = any>(user: string, fn: string, args: Record<string, unknown>): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  return asUser(db, user, (s) => s.rpc<T>(fn, args));
}

/** Post a real bill for a guest, then date it `daysAgo` days back at `time` (IST). */
async function bill(
  business: TestBusiness,
  customerId: string,
  daysAgo: number,
  lines: PayloadLine[],
  opts: { outletId?: string; time?: string } = {},
): Promise<string> {
  const payload = buildInvoicePayload({
    businessId: business.id,
    outletId: opts.outletId ?? business.outletId,
    customerId,
    lines: lines.map((l) => ({ gstRate: 5, hsnCode: "996331", ...l })),
  });
  const r = await asService(db, (s) =>
    s.rpc<{ invoice_id: string }>("post_sales_invoice", { p_actor: business.ownerId, p: JSON.stringify(payload) }),
  );
  await db.exec(`alter table public.sales_invoices disable trigger sales_invoices_guard`);
  try {
    await db.query(
      `update public.sales_invoices
       set invoice_date = public.ist_today() - $2::int,
           created_at = ((public.ist_today() - $2::int) + $3::time) at time zone 'Asia/Kolkata'
       where id = $1`,
      [r.invoice_id, daysAgo, opts.time ?? "13:00"],
    );
  } finally {
    await db.exec(`alter table public.sales_invoices enable trigger sales_invoices_guard`);
  }
  return r.invoice_id;
}

/** A settled restaurant order whose split bills are these invoices (as the settle screen links them). */
async function splitOrder(business: TestBusiness, invoiceIds: string[]): Promise<string> {
  const orderId = randomUUID();
  await db.query(
    `insert into public.orders (id, business_id, outlet_id, order_no, order_type, channel, status, client_uuid)
     values ($1, $2, $3, public.next_restaurant_number($3, 'order'), 'dine_in', 'captain', 'settled', $4)`,
    [orderId, business.id, business.outletId, randomUUID()],
  );
  for (const [i, invoiceId] of invoiceIds.entries()) {
    await db.query(
      `insert into public.order_bills (business_id, outlet_id, order_id, bill_no, invoice_id) values ($1, $2, $3, $4, $5)`,
      [business.id, business.outletId, orderId, i + 1, invoiceId],
    );
  }
  return orderId;
}

async function guest(business: TestBusiness, name: string, phone: string | null, extra: Record<string, unknown> = {}) {
  const cols = ["business_id", "name", "phone", ...Object.keys(extra)];
  const values = [business.id, name, phone, ...Object.values(extra)];
  const r = await db.query<{ id: string }>(
    `insert into public.customers (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}) returning id`,
    values,
  );
  return r.rows[0].id;
}

/** A birthday `days` from today (year 2000, a leap year, so 29 February is valid). */
async function birthdayIn(days: number): Promise<string> {
  const r = await db.query<{ d: string }>(
    `select make_date(2000, extract(month from public.ist_today() + $1::int)::int,
                      extract(day from public.ist_today() + $1::int)::int)::text as d`,
    [days],
  );
  return r.rows[0].d;
}

async function spendOf(customerId: string, outletId?: string): Promise<number> {
  const r = await db.query<{ s: string }>(
    `select coalesce(sum(total_paise), 0)::text as s from public.sales_invoices
     where customer_id = $1 and status = 'posted' and ($2::uuid is null or outlet_id = $2)`,
    [customerId, outletId ?? null],
  );
  return Number(r.rows[0].s);
}

async function isoDow(daysAgo: number): Promise<number> {
  const r = await db.query<{ d: number }>(`select extract(isodow from public.ist_today() - $1::int)::int as d`, [daysAgo]);
  return r.rows[0].d;
}

function members(user: string, segment: string, outletId: string | null = null, limit = 500) {
  return asUser(db, user, (s) =>
    s.query<Row>(`select * from public.guest_segment_members($1, $2, $3, $4)`, [biz.id, segment, outletId, limit]),
  );
}

const names = (rows: Row[]) => rows.map((r) => r.name).sort();

beforeAll(async () => {
  db = await createDb();
  owner = await createUser(db, "owner@guests.in", "Owner");
  manager = await createUser(db, "manager@guests.in");
  managerMain = await createUser(db, "manager.main@guests.in");
  captain = await createUser(db, "captain@guests.in");
  kitchen = await createUser(db, "kitchen@guests.in");
  messenger = await createUser(db, "messenger@guests.in");
  outsider = await createUser(db, "outsider@guests.in");

  biz = await createBusiness(db, owner, { name: "Brew and Bun", prefix: "G" });
  other = await createBusiness(db, outsider, { name: "Other Cafe", prefix: "O" });
  await makeRestaurant(db, biz);
  await makeRestaurant(db, other);

  outlet2 = await asUser(db, owner, async (s) => {
    const o = await s.one<{ id: string }>(
      `insert into public.outlets (business_id, name, state_code, kind) values ($1, 'Cafe Two', '27', 'restaurant') returning id`,
      [biz.id],
    );
    await s.query(
      `insert into public.invoice_series (business_id, outlet_id, document_type, prefix, financial_year)
       values ($1, $2, 'invoice', 'G2', public.financial_year(public.ist_today())),
              ($1, $2, 'credit_note', 'G2CN', public.financial_year(public.ist_today()))`,
      [biz.id, o.id],
    );
    return o.id;
  });

  await addMember(db, biz, manager, "manager");
  await addMember(db, biz, managerMain, "manager", { outletIds: [biz.outletId] });
  await addMember(db, biz, captain, "captain");
  await addMember(db, biz, kitchen, "kitchen");
  const messengerRole = await asUser(db, owner, async (s) => {
    const role = await s.one<{ id: string }>(`insert into public.roles (business_id, name) values ($1, 'Marketing') returning id`, [
      biz.id,
    ]);
    await s.query(`insert into public.role_permissions (role_id, permission) values ($1, 'guests.message')`, [role.id]);
    return role.id;
  });
  await addMember(db, biz, messenger, messengerRole);

  today = (await db.query<{ d: string }>(`select public.ist_today()::text as d`)).rows[0].d;

  // Menu: a coffee with two sizes, a sandwich and a brownie.
  coffee = await createDish(db, biz, { name: "Coffee", has_variants: true, sale_price_paise: 150_00 });
  coffeeRegular = await createDish(db, biz, { name: "Coffee", variant_of: coffee, variant_label: "Regular", sale_price_paise: 150_00 });
  coffeeLarge = await createDish(db, biz, { name: "Coffee", variant_of: coffee, variant_label: "Large", sale_price_paise: 200_00 });
  sandwich = await createDish(db, biz, { name: "Sandwich", sale_price_paise: 250_00 });
  brownie = await createDish(db, biz, { name: "Brownie", sale_price_paise: 120_00 });
  otherDish = await createDish(db, other, { name: "Tea", sale_price_paise: 50_00 });

  // ── Guests ──
  rohan = await guest(biz, "Rohan Sharma", "+919829012345", {
    whatsapp_opt_in: true,
    marketing_opt_in: true,
    birthday: await birthdayIn(3),
    notes: "No peanuts",
  });
  priya = await guest(biz, "Priya Nair", "+919811100001");
  vikram = await guest(biz, "Vikram Rao", "+919811100002", { whatsapp_opt_in: true });
  meera = await guest(biz, "Meera Iyer", "+919811100003");
  neha = await guest(biz, "Neha Kapoor", "+919811100004", { marketing_opt_in: true });
  sunil = await guest(biz, "Sunil Jain", "+919811100005");
  kavya = await guest(biz, "Kavya Menon", null, { birthday: await birthdayIn(0) });
  arjun = await guest(biz, "Arjun Das", "+919811100006", { birthday: await birthdayIn(7) });
  dev = await guest(biz, "Dev Patel", "+919811100007");
  otherGuest = await guest(other, "Rohan Elsewhere", "+919829012345");

  const large = { productId: coffeeLarge, description: "Coffee (Large)", unitPricePaise: 200_00 };
  const regular = { productId: coffeeRegular, description: "Coffee (Regular)", unitPricePaise: 150_00 };
  const sandwichLine = { productId: sandwich, description: "Sandwich", unitPricePaise: 250_00 };
  const brownieLine = { productId: brownie, description: "Brownie", unitPricePaise: 120_00 };
  const small = (paise: number) => ({ description: "Open item", unitPricePaise: paise });

  // Rohan: 3 visits, the last 35 days ago (slipping away). Two on the same weekday, in the evening.
  await bill(biz, rohan, 42, [{ ...large, quantity: 2 }, brownieLine], { time: "19:30" });
  await bill(biz, rohan, 40, [regular, sandwichLine], { outletId: outlet2, time: "09:00" });
  await bill(
    biz,
    rohan,
    35,
    [
      large,
      // Not dishes: a priced add-on, the service charge and a free dish.
      { description: "+ Extra shot", unitPricePaise: 30_00, quantity: 5 },
      { description: "Service charge (5%)", unitPricePaise: 10_00, priceIncludesTax: false },
      { description: "Sandwich (complimentary)", unitPricePaise: 0, quantity: 9 },
    ],
    { time: "20:15" },
  );

  // Priya: first visit today (new this month). A second bill today is cancelled.
  await bill(biz, priya, 0, [small(300_00)]);
  const cancelled = await bill(biz, priya, 0, [small(5000_00)]);
  await asUser(db, owner, (s) => s.rpc("cancel_sales_invoice", { p_invoice_id: cancelled, p_reason: "Wrong guest" }));

  // Vikram: 5 visits in the last 60 days (regular).
  for (const d of [50, 20, 10, 5, 1]) await bill(biz, vikram, d, [small(150_00)]);

  // Meera: the visit 60 days ago is outside "the last 60 days": only 3 count (not a regular).
  for (const d of [60, 59, 30, 10]) await bill(biz, meera, d, [small(100_00)]);

  // Neha: exactly ₹2,000 in the last 30 days (day 29 counts): big spender.
  await bill(biz, neha, 100, [small(100_00)]);
  await bill(biz, neha, 29, [small(1200_00)]);
  await bill(biz, neha, 2, [small(800_00)]);

  // Sunil: ₹2,500 exactly 30 days ago (outside the 30 days) and nothing since: slipping away, not a big spender.
  await bill(biz, sunil, 90, [small(100_00)]);
  await bill(biz, sunil, 30, [small(2500_00)]);

  // Dev eats only at the second outlet.
  await bill(biz, dev, 40, [small(100_00)], { outletId: outlet2 });
  await bill(biz, dev, 3, [small(100_00)], { outletId: outlet2 });

  // Asha: one bill 40 days ago, then one table visit 5 days ago paid as three split bills.
  // That is 2 visits, not 4 bills, so she is not a regular.
  asha = await guest(biz, "Asha Pillai", "+919811100008");
  await bill(biz, asha, 40, [small(200_00)]);
  const splits: string[] = [];
  for (const paise of [300_00, 250_00, 150_00]) splits.push(await bill(biz, asha, 5, [small(paise)], { time: "20:00" }));
  await splitOrder(biz, splits);

  // Another business: its bills never count for Brew and Bun.
  await bill(other, otherGuest, 1, [{ productId: otherDish, description: "Tea", unitPricePaise: 50_00 }]);
});

describe("guest_stats", () => {
  it("adds up visits, spend, favourites, usual day and time, and outlets", async () => {
    const s = await rpc<Row>(owner, "guest_stats", { p_customer_id: rohan });
    const spend = await spendOf(rohan);
    expect(s.customer_id).toBe(rohan);
    expect(s.as_of).toBe(today);
    expect(s.visits).toBe(3);
    expect(s.spend_paise).toBe(spend);
    expect(s.avg_bill_paise).toBe(Math.round(spend / 3));
    expect(s.first_visit).toBe(addDays(today, -42));
    expect(s.last_visit).toBe(addDays(today, -35));
    expect(s.days_since_last_visit).toBe(35);
    expect(s.visits_last_60_days).toBe(3);
    expect(s.spend_last_30_days_paise).toBe(0);
    // Sizes count for the parent dish; add-ons, service charge and free dishes are not favourites.
    expect(s.favourites.map((f: Row) => [f.name, Number(f.quantity)])).toEqual([
      ["Coffee", 4],
      ["Brownie", 1],
      ["Sandwich", 1],
    ]);
    expect(s.favourites[0].product_id).toBe(coffee);
    expect(s.usual_weekdays).toEqual([await isoDow(35)]);
    expect(s.usual_time_band).toBe("evening");
    expect(s.outlets.map((o: Row) => [o.outlet_id, o.visits])).toEqual([
      [biz.outletId, 2],
      [outlet2, 1],
    ]);
    expect(s.segments).toEqual(["slipping_away", "birthdays_this_week"]);
    expect(s.next_birthday).toBe(addDays(today, 3));
    expect(s.next_anniversary).toBeNull();
  });

  it("leaves out cancelled bills and gives empty figures to a guest with no visits", async () => {
    const p = await rpc<Row>(owner, "guest_stats", { p_customer_id: priya });
    expect(p.visits).toBe(1);
    expect(p.spend_paise).toBe(await spendOf(priya));
    expect(p.spend_paise).toBeLessThan(5000_00);
    expect(p.days_since_last_visit).toBe(0);
    expect(p.segments).toEqual(["new_this_month"]);
    expect(p.usual_weekdays).toEqual([]);
    expect(p.usual_time_band).toBeNull();

    const k = await rpc<Row>(owner, "guest_stats", { p_customer_id: kavya });
    expect(k).toMatchObject({ visits: 0, spend_paise: 0, avg_bill_paise: 0, first_visit: null, last_visit: null });
    expect(k.days_since_last_visit).toBeNull();
    expect(k.favourites).toEqual([]);
    expect(k.outlets).toEqual([]);
    expect(k.segments).toEqual(["birthdays_this_week"]);
    expect(k.next_birthday).toBe(today);

    const v = await rpc<Row>(owner, "guest_stats", { p_customer_id: vikram });
    expect(v.segments).toEqual(["regulars"]);
    const n = await rpc<Row>(owner, "guest_stats", { p_customer_id: neha });
    expect(n.spend_last_30_days_paise).toBe(2000_00);
    expect(n.segments).toEqual(["big_spenders"]);
  });

  it("counts the split bills of one order as one visit", async () => {
    const spend = await spendOf(asha);
    const s = await rpc<Row>(owner, "guest_stats", { p_customer_id: asha });
    expect(s.visits).toBe(2);
    expect(s.spend_paise).toBe(spend);
    expect(s.avg_bill_paise).toBe(Math.round(spend / 2));
    expect(s.visits_last_60_days).toBe(2);
    expect(s.first_visit).toBe(addDays(today, -40));
    expect(s.last_visit).toBe(addDays(today, -5));
    expect(s.usual_time_band).toBeNull(); // one 13:00 visit and one 20:00 visit
    expect(s.outlets.map((o: Row) => [o.outlet_id, o.visits])).toEqual([[biz.outletId, 2]]);
    // Four bills in 60 days, but only two visits: not a regular.
    expect(s.segments).toEqual([]);
    const [row] = (await members(owner, "all")).filter((m) => m.customer_id === asha);
    expect(row.visits).toBe(2);
    expect(Number(row.spend_paise)).toBe(spend);
    const page = await rpc<Row>(owner, "guest_list", { p_business_id: biz.id, p_search: "asha" });
    expect(page.rows[0]).toMatchObject({ customer_id: asha, visits: 2 });
  });

  it("counts only the outlets the caller can open", async () => {
    const s = await rpc<Row>(managerMain, "guest_stats", { p_customer_id: rohan });
    expect(s.visits).toBe(2);
    expect(s.spend_paise).toBe(await spendOf(rohan, biz.outletId));
    expect(s.outlets.map((o: Row) => o.outlet_id)).toEqual([biz.outletId]);
    expect(s.favourites.map((f: Row) => [f.name, Number(f.quantity)])).toEqual([
      ["Coffee", 3],
      ["Brownie", 1],
    ]);
    const d = await rpc<Row>(managerMain, "guest_stats", { p_customer_id: dev });
    expect(d.visits).toBe(0);
  });

  it("is refused to the kitchen, other businesses and anonymous visitors", async () => {
    expect((await rpc<Row>(captain, "guest_stats", { p_customer_id: rohan })).visits).toBe(3);
    await expectError(rpc(kitchen, "guest_stats", { p_customer_id: rohan }), /not allowed/i);
    await expectError(rpc(messenger, "guest_stats", { p_customer_id: rohan }), /not allowed/i);
    await expectError(rpc(outsider, "guest_stats", { p_customer_id: rohan }), /not allowed/i);
    await expectError(rpc(owner, "guest_stats", { p_customer_id: otherGuest }), /not allowed/i);
    await expectError(rpc(owner, "guest_stats", { p_customer_id: "00000000-0000-4000-8000-000000000000" }), /Guest not found/);
    await expectError(asAnon(db, (s) => s.rpc("guest_stats", { p_customer_id: rohan })), /permission denied/);
  });
});

describe("guest segments", () => {
  it("counts every segment for the whole business", async () => {
    const c = await rpc<Row>(owner, "guest_segment_counts", { p_business_id: biz.id });
    expect(c).toEqual({
      all: 10,
      slipping_away: 2,
      new_this_month: 1,
      regulars: 1,
      big_spenders: 1,
      birthdays_this_week: 2,
    });
    // Counts and members agree for every segment.
    for (const seg of SEGMENTS) expect((await members(owner, seg)).length, seg).toBe(c[seg]);
  });

  it("lists the members of each segment", async () => {
    expect(names(await members(owner, "slipping_away"))).toEqual(["Rohan Sharma", "Sunil Jain"]);
    expect(names(await members(owner, "new_this_month"))).toEqual(["Priya Nair"]);
    expect(names(await members(owner, "regulars"))).toEqual(["Vikram Rao"]);
    expect(names(await members(owner, "big_spenders"))).toEqual(["Neha Kapoor"]);
    // Kavya today, Rohan in 3 days (in that order); Arjun in 7 days is next week.
    expect((await members(owner, "birthdays_this_week")).map((r) => r.name)).toEqual(["Kavya Menon", "Rohan Sharma"]);
    const a = await rpc<Row>(owner, "guest_stats", { p_customer_id: arjun });
    expect(a.next_birthday).toBe(addDays(today, 7));
    expect(a.segments).toEqual([]);

    const [r] = (await members(owner, "slipping_away")).filter((m) => m.customer_id === rohan);
    expect(Object.keys(r).sort()).toEqual(
      ["customer_id", "last_visit", "marketing_opt_in", "name", "phone", "spend_paise", "visits"].sort(),
    );
    expect(r).toMatchObject({ name: "Rohan Sharma", phone: "+919829012345", visits: 3, marketing_opt_in: true });
    expect(Number(r.spend_paise)).toBe(await spendOf(rohan));
    const lastVisit = await asUser(db, owner, (s) =>
      s.one<{ d: string }>(
        `select m.last_visit::text as d from public.guest_segment_members($1, 'slipping_away') m where m.customer_id = $2`,
        [biz.id, rohan],
      ),
    );
    expect(lastVisit.d).toBe(addDays(today, -35));
    // "all" is ordered by the latest visit; guests without a visit come last.
    const all = await members(owner, "all");
    expect(all[0].name).toBe("Priya Nair");
    expect(all.slice(-2).map((m) => m.name).sort()).toEqual(["Arjun Das", "Kavya Menon"]);
    expect(await members(owner, "all", null, 2)).toHaveLength(2);
  });

  it("filters by outlet: only guests who ate there, only bills from there", async () => {
    const c = await rpc<Row>(owner, "guest_segment_counts", { p_business_id: biz.id, p_outlet_id: biz.outletId });
    expect(c).toEqual({
      all: 7,
      slipping_away: 2,
      new_this_month: 1,
      regulars: 1,
      big_spenders: 1,
      birthdays_this_week: 1,
    });
    const atTwo = await members(owner, "all", outlet2);
    expect(names(atTwo)).toEqual(["Dev Patel", "Rohan Sharma"]);
    expect(atTwo.find((m) => m.customer_id === rohan)?.visits).toBe(1);
  });

  it("respects the caller's outlet access", async () => {
    // Limited to the main outlet: every guest is listed, but only main-outlet bills count.
    const c = await rpc<Row>(managerMain, "guest_segment_counts", { p_business_id: biz.id });
    expect(c).toMatchObject({ all: 10, slipping_away: 2, birthdays_this_week: 2 });
    const devRow = (await members(managerMain, "all")).find((m) => m.customer_id === dev);
    expect(devRow?.visits).toBe(0);
    await expectError(rpc(managerMain, "guest_segment_counts", { p_business_id: biz.id, p_outlet_id: outlet2 }), /not allowed/i);
    await expectError(members(managerMain, "all", outlet2), /not allowed/i);
    // An outlet of another business is refused too.
    await expectError(rpc(owner, "guest_segment_counts", { p_business_id: biz.id, p_outlet_id: other.outletId }), /not allowed/i);
    // A full manager sees the same as the owner.
    expect(await rpc<Row>(manager, "guest_segment_counts", { p_business_id: biz.id })).toMatchObject({ all: 10 });
  });

  it("keeps businesses apart and refuses roles without the permission", async () => {
    const theirs = await rpc<Row>(outsider, "guest_segment_counts", { p_business_id: other.id });
    expect(theirs).toMatchObject({ all: 1, slipping_away: 0 });
    expect((await asUser(db, outsider, (s) => s.query<Row>(`select * from public.guest_segment_members($1, 'all')`, [other.id]))).map((r) => r.name)).toEqual(["Rohan Elsewhere"]);
    await expectError(rpc(outsider, "guest_segment_counts", { p_business_id: biz.id }), /not allowed/i);
    await expectError(members(outsider, "all"), /not allowed/i);

    await expectError(rpc(kitchen, "guest_segment_counts", { p_business_id: biz.id }), /not allowed/i);
    await expectError(members(kitchen, "all"), /not allowed/i);
    // Captains look guests up. A role that only sends offers sees how big each group is,
    // but not the guests' names and numbers (that needs customers.view).
    expect(await rpc<Row>(captain, "guest_segment_counts", { p_business_id: biz.id })).toMatchObject({ all: 10 });
    expect(await rpc<Row>(messenger, "guest_segment_counts", { p_business_id: biz.id })).toMatchObject({ slipping_away: 2 });
    await expectError(members(messenger, "slipping_away"), /not allowed/i);
    await expectError(rpc(messenger, "guest_list", { p_business_id: biz.id }), /not allowed/i);

    await expectError(asAnon(db, (s) => s.rpc("guest_segment_counts", { p_business_id: biz.id })), /permission denied/);
    // Deactivated members lose access at once.
    await db.query(`update public.business_members set is_active = false where user_id = $1`, [captain]);
    await expectError(rpc(captain, "guest_segment_counts", { p_business_id: biz.id }), /not allowed/i);
    await db.query(`update public.business_members set is_active = true where user_id = $1`, [captain]);
  });

  it("rejects an unknown segment or a bad limit", async () => {
    await expectError(members(owner, "vip"), /Unknown guest group/);
    await expectError(members(owner, "all", null, 0), /between 1 and 10,000/);
  });
});

describe("guest_list", () => {
  it("pages, searches by name or phone and shows consent", async () => {
    const first = await rpc<Row>(owner, "guest_list", { p_business_id: biz.id, p_segment: "all", p_limit: 4 });
    expect(first.total).toBe(10);
    expect(first.rows).toHaveLength(4);
    const second = await rpc<Row>(owner, "guest_list", { p_business_id: biz.id, p_segment: "all", p_offset: 8, p_limit: 4 });
    expect(second.total).toBe(10);
    expect(second.rows).toHaveLength(2);
    const past = await rpc<Row>(owner, "guest_list", { p_business_id: biz.id, p_segment: "all", p_offset: 40, p_limit: 4 });
    expect(past).toEqual({ total: 10, rows: [] });

    const byName = await rpc<Row>(owner, "guest_list", { p_business_id: biz.id, p_search: "rOhAn" });
    expect(byName.rows.map((r: Row) => r.customer_id)).toEqual([rohan]);
    expect(byName.rows[0]).toMatchObject({ whatsapp_opt_in: true, marketing_opt_in: true, visits: 3 });
    const byPhone = await rpc<Row>(owner, "guest_list", { p_business_id: biz.id, p_search: "98290 12" });
    expect(byPhone.rows.map((r: Row) => r.customer_id)).toEqual([rohan]);
    // LIKE wildcards are matched literally.
    expect((await rpc<Row>(owner, "guest_list", { p_business_id: biz.id, p_search: "%" })).total).toBe(0);

    const slipping = await rpc<Row>(owner, "guest_list", { p_business_id: biz.id, p_segment: "slipping_away", p_search: "sunil" });
    expect(slipping.rows.map((r: Row) => r.name)).toEqual(["Sunil Jain"]);
    await expectError(rpc(owner, "guest_list", { p_business_id: biz.id, p_limit: 500 }), /Invalid page/);
    await expectError(rpc(kitchen, "guest_list", { p_business_id: biz.id }), /not allowed/i);
  });
});

describe("helpers and grants", () => {
  it("finds the next birthday across the year end and for 29 February", async () => {
    const next = async (b: string, t: string) =>
      (await db.query<{ d: string | null }>(`select public.guest_next_birthday($1::date, $2::date)::text as d`, [b, t])).rows[0].d;
    expect(await next("2000-02-29", "2027-02-25")).toBe("2027-02-28");
    expect(await next("2000-02-29", "2028-02-25")).toBe("2028-02-29");
    expect(await next("1990-01-02", "2026-12-30")).toBe("2027-01-02");
    expect(await next("1990-12-30", "2026-12-30")).toBe("2026-12-30");
    expect(await next("1990-12-29", "2026-12-30")).toBe("2027-12-29");
    const band = async (ts: string) => (await db.query<{ b: string }>(`select public.guest_time_band($1::timestamptz) as b`, [ts])).rows[0].b;
    expect(await band("2026-12-08T04:59:00+05:30")).toBe("night");
    expect(await band("2026-12-08T05:00:00+05:30")).toBe("morning");
    expect(await band("2026-12-08T12:00:00+05:30")).toBe("afternoon");
    expect(await band("2026-12-08T17:00:00+05:30")).toBe("evening");
    expect(await band("2026-12-08T22:00:00+05:30")).toBe("night");
  });

  it("keeps the internal functions away from signed-in users", async () => {
    const r = await db.query<{ proname: string; auth: boolean; service: boolean }>(
      `select p.proname, has_function_privilege('authenticated', p.oid, 'execute') as auth,
              has_function_privilege('service_role', p.oid, 'execute') as service
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname like 'guest\\_%' order by p.proname`,
    );
    const byName = Object.fromEntries(r.rows.map((x) => [x.proname, x.auth]));
    expect(byName).toEqual({
      guest_check_segment: false,
      guest_date_in_year: false,
      guest_list: true,
      guest_next_birthday: false,
      guest_rollup: false,
      guest_scope_for: false,
      guest_segment_counts: true,
      guest_segment_match: false,
      guest_segment_members: true,
      guest_segment_members_for: false,
      guest_segment_rows: false,
      guest_stats: true,
      guest_time_band: false,
    });
    expect(r.rows.find((x) => x.proname === "guest_segment_members_for")?.service).toBe(true);
    await expectError(
      asUser(db, owner, (s) => s.query(`select * from public.guest_rollup($1, null, public.ist_today())`, [biz.id])),
      /permission denied/,
    );
    await expectError(
      asUser(db, owner, (s) =>
        s.query(`select * from public.guest_segment_members_for($1, $2, 'all')`, [owner, biz.id]),
      ),
      /permission denied/,
    );
  });

  it("lets server code read a segment for a user, with that user's rights", async () => {
    const rows = await asService(db, (s) =>
      s.query<Row>(`select * from public.guest_segment_members_for($1, $2, 'regulars')`, [owner, biz.id]),
    );
    expect(rows.map((r) => r.name)).toEqual(["Vikram Rao"]);
    // Sending an offer for a role that only sends offers resolves the group on the server.
    const forMessenger = await asService(db, (s) =>
      s.query<Row>(`select * from public.guest_segment_members_for($1, $2, 'slipping_away')`, [messenger, biz.id]),
    );
    expect(names(forMessenger)).toEqual(["Rohan Sharma", "Sunil Jain"]);
    await expectError(
      asService(db, (s) => s.query(`select * from public.guest_segment_members_for($1, $2, 'all')`, [kitchen, biz.id])),
      /not allowed/i,
    );
    await expectError(
      asService(db, (s) => s.query(`select * from public.guest_segment_members_for(null, $1, 'all')`, [biz.id])),
      /not allowed/i,
    );
  });
});
