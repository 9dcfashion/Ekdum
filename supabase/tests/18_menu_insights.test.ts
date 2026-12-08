import { beforeAll, describe, expect, it } from "vitest";
import { addDays } from "@/lib/dates";
import {
  addMember,
  asService,
  asUser,
  createBusiness,
  createDb,
  createDish,
  createProduct,
  createUser,
  expectError,
  makeRestaurant,
  type Db,
  type TestBusiness,
} from "./harness";
import { buildInvoicePayload, type PayloadLine } from "./payload";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let db: Db;
let owner: string, manager: string, accounts: string, kitchenUser: string, outsider: string;
let biz: TestBusiness, other: TestBusiness;
let kiosk: string;
let today: string;
let coldCoffee: string, cappuccino: string, regular: string, large: string, water: string, sandwich: string, toast: string, soda: string;
let beans: string, theirDish: string;

// ── helpers ─────────────────────────────────────────────────────────────────

function insights(user: string, args: { business?: string; outlet?: string | null; from?: string; to?: string } = {}): Promise<Row> {
  return asUser(db, user, (s) =>
    s.rpc<Row>("menu_insights", {
      p_business_id: args.business ?? biz.id,
      p_outlet_id: args.outlet === undefined ? biz.outletId : args.outlet,
      p_from: args.from ?? addDays(today, -29),
      p_to: args.to ?? today,
    }),
  );
}

function dish(report: Row, name: string): Row {
  const found = (report.dishes as Row[]).find((d) => d.name === name);
  if (!found) throw new Error(`${name} is not in the report: ${(report.dishes as Row[]).map((d) => d.name).join(", ")}`);
  return found;
}

/** A stock item with a unit and (optionally) a purchase price. */
async function ingredient(name: string, unit: string, costPaise?: number): Promise<string> {
  const id = await createProduct(db, biz, { name, track_inventory: true, gst_rate: 5, sale_price_paise: 0 });
  await db.query(`update public.products set unit_code = $2 where id = $1`, [id, unit]);
  if (costPaise !== undefined) await setCost(biz, id, costPaise);
  return id;
}

async function setCost(b: TestBusiness, productId: string, paise: number): Promise<void> {
  await db.query(`insert into public.product_costs (product_id, business_id, purchase_price_paise) values ($1, $2, $3)`, [productId, b.id, paise]);
}

function line(productId: string | null, description: string, pricePaise: number, quantity: number = 1, over: Partial<PayloadLine> = {}): PayloadLine {
  return { productId, description, quantity, unitPricePaise: pricePaise, priceIncludesTax: true, gstRate: 5, hsnCode: "996331", ...over };
}

/** Post a bill the way the app server does (service role) and return its id. */
async function post(b: TestBusiness, actor: string, lines: PayloadLine[], outletId = b.outletId): Promise<string> {
  const payload = buildInvoicePayload({ businessId: b.id, outletId, lines });
  const r = await asService(db, (s) => s.rpc("post_sales_invoice", { p_actor: actor, p: JSON.stringify(payload) }));
  return r.invoice_id as string;
}

/** Move a posted bill back in time (the guard triggers normally forbid it). */
async function backdate(invoiceId: string, days: number): Promise<void> {
  await db.exec(`alter table public.sales_invoices disable trigger sales_invoices_guard;`);
  await db.query(`update public.sales_invoices set invoice_date = invoice_date - $2::int, created_at = created_at - make_interval(days => $2::int) where id = $1`, [
    invoiceId,
    days,
  ]);
  await db.exec(`alter table public.sales_invoices enable trigger sales_invoices_guard;`);
}

// ── setup ───────────────────────────────────────────────────────────────────
//
// Prices include 5 % GST and are chosen so the value before GST is round:
// ₹147 → ₹140, ₹105 → ₹100, ₹21 → ₹20, ₹63 → ₹60, ₹42 → ₹40.
//
// Main outlet, today (all inside the last 30 days):
//   Cold coffee    8 × ₹140  recipe ₹30 (200 ml milk + 18 g coffee + a straw with no price) → 78.6 %
//   Cappuccino    Regular 6 × ₹100 (main recipe ₹60) + Large 4 × ₹140 (own recipe ₹85) → 39.7 %
//   Bottled water  2 × ₹20   bought in at ₹8 → 60 %
//   Club sandwich  1 × ₹140  bought in at ₹120 → 14.3 %
//   Butter toast   3 × ₹60   no cost at all → unknown
//   Lemon soda     1 × ₹40   recipe whose only ingredient has no price → unknown
// Average sold: 25 / 6 dishes. Average margin of the 4 costed dishes: 48.1 %.

beforeAll(async () => {
  db = await createDb();
  today = (await db.query<{ d: string }>(`select public.ist_today()::text as d`)).rows[0].d;

  owner = await createUser(db, "owner@cafe.in", "Owner");
  manager = await createUser(db, "manager@cafe.in");
  accounts = await createUser(db, "accounts@cafe.in");
  kitchenUser = await createUser(db, "kitchen@cafe.in");
  outsider = await createUser(db, "owner@other.in");

  biz = await createBusiness(db, owner, { name: "Brew Bar", prefix: "B" });
  other = await createBusiness(db, outsider, { name: "Other Cafe", prefix: "O" });
  await makeRestaurant(db, biz);
  await makeRestaurant(db, other);

  kiosk = await asUser(db, owner, async (s) =>
    (await s.one<{ id: string }>(
      `insert into public.outlets (business_id, name, state_code, kind) values ($1, 'Airport kiosk', '27', 'restaurant') returning id`,
      [biz.id],
    )).id,
  );
  await db.query(
    `insert into public.invoice_series (business_id, outlet_id, document_type, prefix, financial_year)
     values ($1, $2, 'invoice', 'K', public.financial_year(public.ist_today()))`,
    [biz.id, kiosk],
  );

  // Accounts read reports but not cost prices; the manager only works at the main outlet.
  const accountsRole = await asUser(db, owner, async (s) => {
    const role = await s.one<{ id: string }>(`insert into public.roles (business_id, name) values ($1, 'Accounts') returning id`, [biz.id]);
    await s.query(`insert into public.role_permissions (role_id, permission) values ($1, 'reports.view')`, [role.id]);
    return role.id;
  });
  await addMember(db, biz, manager, "manager", { outletIds: [biz.outletId] });
  await addMember(db, biz, accounts, accountsRole);
  await addMember(db, biz, kitchenUser, "kitchen");

  const milk = await ingredient("Milk", "LTR", 60_00); // ₹60 a litre
  const coffee = await ingredient("Coffee powder", "KGS", 1000_00); // ₹1 a gram
  const straw = await ingredient("Paper straw", "PCS");
  const lemon = await ingredient("Lemon", "PCS");

  coldCoffee = await createDish(db, biz, { name: "Cold coffee", sale_price_paise: 147_00 });
  cappuccino = await createDish(db, biz, { name: "Cappuccino", sale_price_paise: 0, has_variants: true });
  regular = await createDish(db, biz, { name: "Cappuccino", sale_price_paise: 105_00, variant_of: cappuccino, variant_label: "Regular" });
  large = await createDish(db, biz, { name: "Cappuccino", sale_price_paise: 147_00, variant_of: cappuccino, variant_label: "Large" });
  water = await createDish(db, biz, { name: "Bottled water", sale_price_paise: 21_00 });
  sandwich = await createDish(db, biz, { name: "Club sandwich", sale_price_paise: 147_00, food_type: "non_veg" });
  toast = await createDish(db, biz, { name: "Butter toast", sale_price_paise: 63_00 });
  soda = await createDish(db, biz, { name: "Lemon soda", sale_price_paise: 42_00 });
  // A shop item (not on the menu): never part of menu insights.
  beans = await createProduct(db, biz, { name: "Coffee beans 250 g", gst_rate: 5, sale_price_paise: 420_00, track_inventory: false });

  const saveRecipe = (productId: string, items: unknown[]) =>
    asUser(db, owner, (s) => s.rpc("save_recipe", { p_product_id: productId, p_items: JSON.stringify(items) }));
  await saveRecipe(coldCoffee, [
    { ingredient_id: milk, quantity: "200", unit_code: "MLT" },
    { ingredient_id: coffee, quantity: "18", unit_code: "GMS" },
    { ingredient_id: straw, quantity: "1" },
  ]);
  await saveRecipe(cappuccino, [
    { ingredient_id: milk, quantity: "150", unit_code: "MLT" }, // ₹9
    { ingredient_id: coffee, quantity: "51", unit_code: "GMS" }, // ₹51
  ]);
  await saveRecipe(large, [
    { ingredient_id: milk, quantity: "250", unit_code: "MLT" }, // ₹15
    { ingredient_id: coffee, quantity: "70", unit_code: "GMS" }, // ₹70
  ]);
  await saveRecipe(soda, [{ ingredient_id: lemon, quantity: "1" }]);

  await setCost(biz, coldCoffee, 1_00); // ignored: the recipe wins
  await setCost(biz, water, 8_00);
  await setCost(biz, sandwich, 120_00);

  // Today's bills at the main outlet.
  await post(biz, owner, [
    line(coldCoffee, "Cold coffee", 147_00, 5),
    line(regular, "Cappuccino (Regular)", 105_00, 6),
    // Lines that are not dishes sold:
    line(null, "+ Extra shot", 21_00, 2),
    line(null, "Cold coffee (complimentary)", 0, 1),
    line(null, "Service charge", 10_00, 1, { priceIncludesTax: false }),
    line(beans, "Coffee beans 250 g", 420_00, 5),
  ]);
  await post(biz, owner, [
    line(coldCoffee, "Cold coffee", 147_00, 3),
    line(large, "Cappuccino (Large)", 147_00, 4),
    line(water, "Bottled water", 21_00, 2),
    line(sandwich, "Club sandwich", 147_00, 1),
    line(toast, "Butter toast", 63_00, 3),
    line(soda, "Lemon soda", 42_00, 1),
    // Discounted to ₹0: given away, not sold.
    line(toast, "Butter toast", 63_00, 1, { discountPaise: 63_00 }),
  ]);

  // A cancelled bill never counts.
  const cancelled = await post(biz, owner, [line(coldCoffee, "Cold coffee", 147_00, 5), line(toast, "Butter toast", 63_00, 9)]);
  await asUser(db, owner, (s) => s.rpc("cancel_sales_invoice", { p_invoice_id: cancelled, p_reason: "Wrong table" }));

  // 40 days ago: outside the last 30 days, inside the last 90.
  const old = await post(biz, owner, [line(regular, "Cappuccino (Regular)", 105_00, 20)]);
  await backdate(old, 40);

  // The kiosk sold a lot of sandwiches.
  await post(biz, owner, [line(sandwich, "Club sandwich", 147_00, 30)], kiosk);

  // Another business.
  theirDish = await createDish(db, other, { name: "Their filter coffee", sale_price_paise: 42_00 });
  await setCost(other, theirDish, 10_00);
  await post(other, outsider, [line(theirDish, "Their filter coffee", 42_00, 4)]);
});

// ── tests ───────────────────────────────────────────────────────────────────

describe("menu_insights", () => {
  it("groups sizes under their main dish and leaves out add-ons, service charge, free dishes, shop items and cancelled bills", async () => {
    const r = await insights(owner);
    expect(r.from).toBe(addDays(today, -29));
    expect(r.to).toBe(today);
    expect(r.days).toBe(30); // the first bill was 40 days ago
    expect(r.can_view_cost).toBe(true);
    expect((r.dishes as Row[]).map((d) => d.name)).toEqual([
      "Cappuccino", // ₹1,160
      "Cold coffee", // ₹1,120
      "Butter toast", // ₹180
      "Club sandwich", // ₹140
      "Bottled water", // ₹40
      "Lemon soda", // ₹40
    ]);

    const capp = dish(r, "Cappuccino");
    expect(capp).toMatchObject({ product_id: cappuccino, quantity: 10, sales_paise: 1160_00, avg_price_paise: 116_00, per_day: 0.33 });
    expect(capp.sizes).toEqual([
      { product_id: regular, label: "Regular", quantity: 6, sales_paise: 600_00, avg_price_paise: 100_00, cost_per_portion_paise: 60_00, margin_percent: 40 },
      { product_id: large, label: "Large", quantity: 4, sales_paise: 560_00, avg_price_paise: 140_00, cost_per_portion_paise: 85_00, margin_percent: 39.3 },
    ]);

    // The lines left out really are on the posted bills.
    const skipped = await db.query<Row>(
      `select l.description, l.product_id is null as manual, l.taxable_paise::int as taxable
       from public.sales_invoice_items l join public.sales_invoices s on s.id = l.invoice_id
       where s.business_id = $1 and s.status = 'posted' and (l.product_id is null or l.taxable_paise = 0 or l.product_id = $2)
       order by l.description`,
      [biz.id, beans],
    );
    expect(skipped.rows).toEqual([
      { description: "+ Extra shot", manual: true, taxable: 40_00 },
      { description: "Butter toast", manual: false, taxable: 0 },
      { description: "Coffee beans 250 g", manual: false, taxable: 2000_00 },
      { description: "Cold coffee (complimentary)", manual: true, taxable: 0 },
      { description: "Service charge", manual: true, taxable: 10_00 },
    ]);
    // Cancelled cold coffees, the comp and the add-on lines are not counted.
    expect(dish(r, "Cold coffee")).toMatchObject({ quantity: 8, sales_paise: 1120_00, avg_price_paise: 140_00, sizes: [] });
    // The toast given away at ₹0 is not a sale.
    expect(dish(r, "Butter toast")).toMatchObject({ quantity: 3, sales_paise: 180_00 });

    expect(r.totals).toMatchObject({ dishes: 6, quantity: 25, sales_paise: 2680_00, per_day: 0.83 });
  });

  it("prices a portion from its recipe, else from its own purchase price, else leaves it unknown", async () => {
    const r = await insights(owner);
    // Recipe ₹30 (the straw has no price, so it is flagged); the dish's own purchase price is ignored.
    expect(dish(r, "Cold coffee")).toMatchObject({
      cost_source: "recipe",
      cost_per_portion_paise: 30_00,
      margin_percent: 78.6,
      missing_prices: true,
      partly_costed: false,
    });
    // Regular uses the main dish's recipe (₹60), Large its own (₹85): ₹700 for 10.
    expect(dish(r, "Cappuccino")).toMatchObject({ cost_source: "recipe", cost_per_portion_paise: 70_00, margin_percent: 39.7, missing_prices: false });
    expect(dish(r, "Bottled water")).toMatchObject({ cost_source: "purchase", cost_per_portion_paise: 8_00, margin_percent: 60 });
    expect(dish(r, "Club sandwich")).toMatchObject({ cost_source: "purchase", cost_per_portion_paise: 120_00, margin_percent: 14.3 });
    // No cost at all, or a recipe whose ingredients have no price (not ₹0, so not a 100 % margin).
    expect(dish(r, "Butter toast")).toMatchObject({
      cost_source: null,
      cost_per_portion_paise: null,
      margin_percent: null,
      partly_costed: false,
      has_recipe: false,
    });
    expect(dish(r, "Lemon soda")).toMatchObject({
      cost_source: null,
      cost_per_portion_paise: null,
      margin_percent: null,
      partly_costed: false,
      has_recipe: true,
    });
    // A size priced from the main dish's recipe counts as having one.
    expect(dish(r, "Cappuccino").has_recipe).toBe(true);
    expect(dish(r, "Bottled water").has_recipe).toBe(false);

    expect(r.totals).toMatchObject({
      costed_sales_paise: 2460_00,
      cost_paise: 1076_00,
      margin_percent: 56.3,
      dishes_with_cost: 4,
      dishes_without_cost: 2,
      dishes_missing_prices: 1,
    });
  });

  it("sorts dishes against the menu's averages", async () => {
    const r = await insights(owner);
    expect(r.averages).toEqual({ per_day: 0.14, margin_percent: 48.1 });
    const classes = Object.fromEntries((r.dishes as Row[]).map((d) => [d.name, [d.class, d.popular, d.high_margin]]));
    expect(classes).toEqual({
      "Cold coffee": ["star", true, true],
      Cappuccino: ["popular_low_profit", true, false],
      "Bottled water": ["profitable_slow", false, true],
      "Club sandwich": ["neither", false, false],
      "Butter toast": ["unknown", false, null],
      "Lemon soda": ["unknown", false, null],
    });
    expect(r.groups).toEqual({ star: 1, profitable_slow: 1, popular_low_profit: 1, neither: 1, unknown: 2 });
  });

  it("follows the period", async () => {
    const r = await insights(owner, { from: addDays(today, -89) });
    expect(r.days).toBe(41);
    const capp = dish(r, "Cappuccino");
    expect(capp.quantity).toBe(30);
    expect(capp.sizes[0]).toMatchObject({ label: "Regular", quantity: 26 });

    const yesterday = await insights(owner, { from: addDays(today, -1), to: addDays(today, -1) });
    expect(yesterday.dishes).toEqual([]);
    expect(yesterday.totals).toMatchObject({ dishes: 0, quantity: 0, sales_paise: 0, margin_percent: null });
    expect(yesterday.averages).toEqual({ per_day: null, margin_percent: null });
  });

  it("refuses a reversed or too long period", async () => {
    await expectError(insights(owner, { from: today, to: addDays(today, -1) }), /start date is after the end date/);
    await expectError(insights(owner, { from: addDays(today, -400) }), /one year or less/);
  });

  it("hides costs and margins without products.view_cost", async () => {
    const r = await insights(accounts);
    expect(r.can_view_cost).toBe(false);
    expect(r.dishes).toHaveLength(6);
    for (const d of r.dishes as Row[]) {
      expect(d).toMatchObject({
        cost_source: null,
        cost_per_portion_paise: null,
        margin_percent: null,
        high_margin: null,
        partly_costed: false,
        missing_prices: false,
        class: "unknown",
      });
      for (const s of d.sizes as Row[]) expect(s).toMatchObject({ cost_per_portion_paise: null, margin_percent: null });
    }
    // Popularity is still there.
    expect(dish(r, "Cold coffee").popular).toBe(true);
    expect(dish(r, "Club sandwich").popular).toBe(false);
    expect(r.totals).toMatchObject({ sales_paise: 2680_00, cost_paise: null, costed_sales_paise: null, margin_percent: null, dishes_with_cost: 0 });
    expect(r.averages.margin_percent).toBeNull();
    expect(r.groups).toEqual({ star: 0, profitable_slow: 0, popular_low_profit: 0, neither: 0, unknown: 6 });
  });

  it("needs reports.view", async () => {
    await expectError(insights(kitchenUser), /Not allowed/);
  });

  it("covers every outlet the user can see, and refuses an outlet they cannot", async () => {
    const all = await insights(owner, { outlet: null });
    expect(dish(all, "Club sandwich").quantity).toBe(31);
    const kioskOnly = await insights(owner, { outlet: kiosk });
    expect((kioskOnly.dishes as Row[]).map((d) => [d.name, d.quantity])).toEqual([["Club sandwich", 30]]);
    expect(kioskOnly.days).toBe(1); // the kiosk opened today

    // The manager works at the main outlet only.
    const mine = await insights(manager, { outlet: null });
    expect(dish(mine, "Club sandwich").quantity).toBe(1);
    expect(mine.totals.quantity).toBe(25);
    await expectError(insights(manager, { outlet: kiosk }), /Not allowed/);
  });

  it("keeps businesses apart", async () => {
    await expectError(insights(outsider), /Not allowed/);
    await expectError(insights(owner, { business: other.id, outlet: other.outletId }), /Not allowed/);
    // Another business's outlet under your own business id.
    await expectError(insights(owner, { outlet: other.outletId }), /Not allowed/);

    const theirs = await insights(outsider, { business: other.id, outlet: null });
    expect((theirs.dishes as Row[]).map((d) => d.product_id)).toEqual([theirDish]);
    expect(theirs.days).toBe(1);
    expect(dish(theirs, "Their filter coffee")).toMatchObject({ quantity: 4, per_day: 4, margin_percent: 75, class: "star" });
  });

  it("is not callable by anonymous visitors", async () => {
    const r = await db.query<{ ok: boolean }>(
      `select has_function_privilege('anon', 'public.menu_insights(uuid, uuid, date, date)', 'execute') as ok`,
    );
    expect(r.rows[0].ok).toBe(false);
  });
});
