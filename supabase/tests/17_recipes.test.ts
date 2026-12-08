import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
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
  stockOf,
  type Db,
  type TestBusiness,
} from "./harness";
import { buildInvoicePayload, type PayloadLine } from "./payload";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let db: Db;
let owner: string, manager: string, cashier: string, kitchenUser: string, reporter: string, outsider: string;
let otherCafe: string;
let biz: TestBusiness, other: TestBusiness;
let milk: string, coffee: string, syrup: string, cup: string, ice: string, giftWrap: string, theirMilk: string;
let coldCoffee: string, cappuccino: string, regular: string, large: string, toast: string;

// ── helpers ─────────────────────────────────────────────────────────────────

function rpc<T = any>(user: string, fn: string, args: Record<string, unknown>): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  return asUser(db, user, (s) => s.rpc<T>(fn, args));
}

function saveRecipe(user: string, productId: string, items: unknown[]) {
  return rpc<number>(user, "save_recipe", { p_product_id: productId, p_items: JSON.stringify(items) });
}

function wastage(user: string, args: { outlet?: string; product: string; quantity: number | string; reason: string; note?: string | null }) {
  return rpc<string>(user, "log_wastage", {
    p_outlet_id: args.outlet ?? biz.outletId,
    p_product_id: args.product,
    p_quantity: args.quantity,
    p_reason: args.reason,
    p_note: args.note ?? null,
  });
}

/** A stock item with a unit, a purchase price and opening stock at the business's main outlet. */
async function ingredient(
  b: TestBusiness,
  name: string,
  unit: string,
  opts: { costPaise?: number; opening?: number; tracked?: boolean } = {},
): Promise<string> {
  const id = await createProduct(db, b, { name, track_inventory: opts.tracked ?? true, gst_rate: 5, sale_price_paise: 0 });
  await db.query(`update public.products set unit_code = $2 where id = $1`, [id, unit]);
  if (opts.costPaise !== undefined) {
    await db.query(`insert into public.product_costs (product_id, business_id, purchase_price_paise) values ($1, $2, $3)`, [
      id,
      b.id,
      opts.costPaise,
    ]);
  }
  if (opts.opening) {
    await db.query(
      `insert into public.stock_movements (business_id, outlet_id, product_id, quantity_delta, movement_type)
       values ($1, $2, $3, $4, 'opening')`,
      [b.id, b.outletId, id, opts.opening],
    );
  }
  return id;
}

/** Post a bill the way the app server does (service role) and return {id, number}. */
async function post(b: TestBusiness, actor: string, lines: PayloadLine[]): Promise<{ id: string; number: string }> {
  const payload = buildInvoicePayload({ businessId: b.id, outletId: b.outletId, lines });
  const r = await asService(db, (s) => s.rpc("post_sales_invoice", { p_actor: actor, p: JSON.stringify(payload) }));
  return { id: r.invoice_id as string, number: r.invoice_number as string };
}

function dishLine(productId: string, description: string, pricePaise: number, quantity: number | string = 1): PayloadLine {
  return { productId, description, quantity, unitPricePaise: pricePaise, priceIncludesTax: true, gstRate: 5, hsnCode: "996331" };
}

async function movementsOf(invoiceId: string, type: string): Promise<Row[]> {
  return (
    await db.query<Row>(
      `select outlet_id, product_id, quantity_delta::float8 as qty, note, created_by from public.stock_movements
       where source_table = 'sales_invoices' and source_id = $1 and movement_type = $2 order by product_id, quantity_delta`,
      [invoiceId, type],
    )
  ).rows;
}

async function recipeOf(productId: string): Promise<Row[]> {
  return (
    await db.query<Row>(
      `select ingredient_id, quantity::float8 as quantity, unit_code, created_by from public.recipe_items
       where product_id = $1 order by unit_code, quantity`,
      [productId],
    )
  ).rows;
}

/** Assert that a call fails with this hint (the code the app turns into a friendly message). */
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

const close = (a: number, b: number) => expect(Math.round(a * 1000)).toBe(Math.round(b * 1000));

// ── setup ───────────────────────────────────────────────────────────────────

beforeAll(async () => {
  db = await createDb();
  owner = await createUser(db, "owner@cafe.in", "Owner");
  manager = await createUser(db, "manager@cafe.in");
  cashier = await createUser(db, "cashier@cafe.in");
  kitchenUser = await createUser(db, "kitchen@cafe.in");
  reporter = await createUser(db, "accounts@cafe.in");
  outsider = await createUser(db, "outsider@other.in");

  biz = await createBusiness(db, owner, { name: "Brew Bar", prefix: "B" });
  other = await createBusiness(db, outsider, { name: "Other Cafe", prefix: "O" });
  await makeRestaurant(db, biz);

  otherCafe = await asUser(db, owner, async (s) =>
    (await s.one<{ id: string }>(
      `insert into public.outlets (business_id, name, state_code, kind) values ($1, 'Airport kiosk', '27', 'restaurant') returning id`,
      [biz.id],
    )).id,
  );
  // Accounts can read reports but not cost prices.
  const accounts = await asUser(db, owner, async (s) => {
    const role = await s.one<{ id: string }>(`insert into public.roles (business_id, name) values ($1, 'Accounts') returning id`, [biz.id]);
    await s.query(`insert into public.role_permissions (role_id, permission) values ($1, 'reports.view'), ($1, 'inventory.view')`, [role.id]);
    return role.id;
  });
  await addMember(db, biz, manager, "manager", { outletIds: [biz.outletId] });
  await addMember(db, biz, cashier, "cashier");
  await addMember(db, biz, kitchenUser, "kitchen");
  await addMember(db, biz, reporter, accounts);

  milk = await ingredient(biz, "Milk", "LTR", { costPaise: 60_00, opening: 10 });
  coffee = await ingredient(biz, "Coffee powder", "KGS", { costPaise: 1000_00, opening: 1 });
  syrup = await ingredient(biz, "Sugar syrup", "LTR", { costPaise: 200_00, opening: 2 });
  cup = await ingredient(biz, "Takeaway cup", "PCS", { costPaise: 3_00, opening: 100 });
  ice = await ingredient(biz, "Ice", "KGS", { costPaise: 20_00 }); // no stock at all
  giftWrap = await ingredient(biz, "Gift wrap", "PCS", { tracked: false });
  theirMilk = await ingredient(other, "Their milk", "LTR", { costPaise: 50_00, opening: 5 });

  coldCoffee = await createDish(db, biz, { name: "Cold coffee", sale_price_paise: 140_00 });
  cappuccino = await createDish(db, biz, { name: "Cappuccino", sale_price_paise: 0, has_variants: true });
  regular = await createDish(db, biz, { name: "Cappuccino", sale_price_paise: 120_00, variant_of: cappuccino, variant_label: "Regular" });
  large = await createDish(db, biz, { name: "Cappuccino", sale_price_paise: 160_00, variant_of: cappuccino, variant_label: "Large" });
  toast = await createDish(db, biz, { name: "Butter toast", sale_price_paise: 60_00 });
});

// ── recipes ─────────────────────────────────────────────────────────────────

describe("save_recipe", () => {
  it("saves a recipe in the ingredient's unit or in g / ml, and audits it", async () => {
    const n = await saveRecipe(manager, coldCoffee, [
      { ingredient_id: milk, quantity: "200", unit_code: "MLT" },
      { ingredient_id: coffee, quantity: "18", unit_code: "gms" },
      { ingredient_id: syrup, quantity: 15, unit_code: "MLT" },
      { ingredient_id: cup, quantity: "1" },
    ]);
    expect(n).toBe(4);
    expect(await recipeOf(coldCoffee)).toEqual([
      { ingredient_id: coffee, quantity: 18, unit_code: "GMS", created_by: manager },
      { ingredient_id: syrup, quantity: 15, unit_code: "MLT", created_by: manager },
      { ingredient_id: milk, quantity: 200, unit_code: "MLT", created_by: manager },
      { ingredient_id: cup, quantity: 1, unit_code: "PCS", created_by: manager },
    ]);

    const audit = (await db.query<Row>(`select * from public.audit_log where action = 'menu.recipe_saved' and entity_id = $1`, [coldCoffee])).rows;
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ business_id: biz.id, actor_id: manager, entity: "products" });
    expect(audit[0].after.items).toHaveLength(4);
  });

  it("replaces the whole recipe and does not audit a save that changed nothing", async () => {
    await saveRecipe(owner, toast, [
      { ingredient_id: milk, quantity: "10", unit_code: "MLT" },
      { ingredient_id: coffee, quantity: "1", unit_code: "GMS" },
    ]);
    await saveRecipe(owner, toast, [{ ingredient_id: milk, quantity: "0.02", unit_code: "LTR" }]);
    expect(await recipeOf(toast)).toEqual([{ ingredient_id: milk, quantity: 0.02, unit_code: "LTR", created_by: owner }]);
    await saveRecipe(owner, toast, [{ ingredient_id: milk, quantity: "0.0200", unit_code: "LTR" }]);
    const audits = (await db.query<Row>(`select count(*)::int as n from public.audit_log where action = 'menu.recipe_saved' and entity_id = $1`, [toast])).rows;
    expect(audits[0].n).toBe(2);
    // An empty list removes the recipe.
    expect(await saveRecipe(owner, toast, [])).toBe(0);
    expect(await recipeOf(toast)).toEqual([]);
  });

  it("refuses lines that are not stock items in the right unit", async () => {
    await expectHint(saveRecipe(manager, toast, [{ ingredient_id: giftWrap, quantity: 1 }]), "not_tracked");
    await expectHint(saveRecipe(manager, toast, [{ ingredient_id: milk, quantity: 1, unit_code: "GMS" }]), "invalid_unit");
    await expectHint(saveRecipe(manager, toast, [{ ingredient_id: coffee, quantity: 1, unit_code: "LTR" }]), "invalid_unit");
    await expectHint(saveRecipe(manager, toast, [{ ingredient_id: cup, quantity: 1, unit_code: "GMS" }]), "invalid_unit");
    await expectHint(saveRecipe(manager, toast, [{ ingredient_id: cappuccino, quantity: 1 }]), "not_ingredient");
    await expectHint(
      saveRecipe(manager, toast, [
        { ingredient_id: milk, quantity: 1, unit_code: "MLT" },
        { ingredient_id: milk, quantity: 2, unit_code: "MLT" },
      ]),
      "duplicate_ingredient",
    );
    await expectHint(saveRecipe(manager, toast, [{ ingredient_id: milk, quantity: "0", unit_code: "MLT" }]), "invalid_quantity");
    await expectHint(saveRecipe(manager, toast, [{ ingredient_id: milk, quantity: "1.23456", unit_code: "MLT" }]), "invalid_quantity");
    await expectHint(saveRecipe(manager, toast, [{ ingredient_id: milk, quantity: "-5", unit_code: "MLT" }]), "invalid_quantity");
    // Another business's stock item is simply not found.
    await expectHint(saveRecipe(manager, toast, [{ ingredient_id: theirMilk, quantity: 1 }]), "invalid");
    // A broken id is a plain "not valid", not a database error.
    await expectHint(saveRecipe(manager, toast, [{ ingredient_id: "milk", quantity: 1 }]), "invalid");
    await expectHint(saveRecipe(manager, toast, [{ quantity: 1 }]), "invalid");
    await expectHint(saveRecipe(manager, toast, ["milk"]), "invalid");
    expect(await recipeOf(toast)).toEqual([]);
  });

  it("needs menu.manage", async () => {
    await expectError(saveRecipe(cashier, toast, [{ ingredient_id: milk, quantity: 1, unit_code: "MLT" }]), /Not allowed/);
    await expectError(saveRecipe(kitchenUser, toast, [{ ingredient_id: milk, quantity: 1, unit_code: "MLT" }]), /Not allowed/);
    await expectError(saveRecipe(outsider, toast, [{ ingredient_id: theirMilk, quantity: 1 }]), /Not allowed/);
  });

  it("lets every member read recipes, only menu.manage write them, and keeps businesses apart", async () => {
    const seen = await asUser(db, kitchenUser, (s) => s.query(`select id from public.recipe_items where product_id = $1`, [coldCoffee]));
    expect(seen).toHaveLength(4);
    const theirs = await asUser(db, outsider, (s) => s.query(`select id from public.recipe_items`));
    expect(theirs).toHaveLength(0);

    await expectError(
      asUser(db, cashier, (s) =>
        s.query(`insert into public.recipe_items (business_id, product_id, ingredient_id, quantity, unit_code) values ($1, $2, $3, 1, 'MLT')`, [
          biz.id,
          toast,
          milk,
        ]),
      ),
      /row-level security/,
    );
    // Direct writes go through the same guard: no ingredient from another business.
    await expectError(
      asUser(db, manager, (s) =>
        s.query(`insert into public.recipe_items (business_id, product_id, ingredient_id, quantity, unit_code) values ($1, $2, $3, 1, 'LTR')`, [
          biz.id,
          toast,
          theirMilk,
        ]),
      ),
      /ingredient must belong to this business/,
    );
    // …and no writing into another business at all.
    await expectError(
      asUser(db, outsider, (s) =>
        s.query(`insert into public.recipe_items (business_id, product_id, ingredient_id, quantity, unit_code) values ($1, $2, $3, 1, 'LTR')`, [
          biz.id,
          toast,
          milk,
        ]),
      ),
      /row-level security/,
    );
    const deleted = await asUser(db, outsider, (s) => s.query(`delete from public.recipe_items where product_id = $1 returning id`, [coldCoffee]));
    expect(deleted).toHaveLength(0);
  });

  it("keeps a stock item that a recipe uses from being deleted, and drops the recipe with its dish", async () => {
    const saffron = await ingredient(biz, "Saffron", "GMS", { costPaise: 300_00 });
    const kesarMilk = await createDish(db, biz, { name: "Kesar milk", sale_price_paise: 80_00 });
    await saveRecipe(owner, kesarMilk, [{ ingredient_id: saffron, quantity: "0.05", unit_code: "GMS" }]);
    await expectError(db.query(`delete from public.products where id = $1`, [saffron]), /recipe_items/);
    await db.query(`delete from public.products where id = $1`, [kesarMilk]);
    expect(await recipeOf(kesarMilk)).toEqual([]);
    await db.query(`delete from public.products where id = $1`, [saffron]);
  });
});

// ── consumption ─────────────────────────────────────────────────────────────

describe("ingredients used by a sale", () => {
  it("takes the recipe × quantity out of stock at the bill's outlet, converting g and ml", async () => {
    const bill = await post(biz, cashier, [dishLine(coldCoffee, "Cold coffee", 140_00, 2)]);

    close(await stockOf(db, milk, biz.outletId), 9.6);
    close(await stockOf(db, coffee, biz.outletId), 0.964);
    close(await stockOf(db, syrup, biz.outletId), 1.97);
    close(await stockOf(db, cup, biz.outletId), 98);

    const moves = await movementsOf(bill.id, "consumption");
    expect(moves).toHaveLength(4);
    const byProduct = Object.fromEntries(moves.map((m) => [m.product_id, m]));
    expect(byProduct[milk]).toMatchObject({ outlet_id: biz.outletId, created_by: cashier, note: `Used in Cold coffee · ${bill.number}` });
    close(byProduct[milk].qty, -0.4);
    close(byProduct[coffee].qty, -0.036);
    close(byProduct[syrup].qty, -0.03);
    close(byProduct[cup].qty, -2);
  });

  it("uses the main dish's recipe for a size without its own", async () => {
    await saveRecipe(owner, cappuccino, [
      { ingredient_id: milk, quantity: "150", unit_code: "MLT" },
      { ingredient_id: coffee, quantity: "18", unit_code: "GMS" },
    ]);
    await saveRecipe(owner, large, [
      { ingredient_id: milk, quantity: "250", unit_code: "MLT" },
      { ingredient_id: coffee, quantity: "20", unit_code: "GMS" },
    ]);
    const milkBefore = await stockOf(db, milk, biz.outletId);
    const coffeeBefore = await stockOf(db, coffee, biz.outletId);

    const regularBill = await post(biz, cashier, [dishLine(regular, "Cappuccino (Regular)", 120_00, 2)]);
    const regularMoves = await movementsOf(regularBill.id, "consumption");
    expect(regularMoves.map((m) => [m.product_id, m.qty]).sort()).toEqual([[coffee, -0.036], [milk, -0.3]].sort());
    expect(regularMoves[0].note).toBe(`Used in Cappuccino (Regular) · ${regularBill.number}`);

    const largeBill = await post(biz, cashier, [dishLine(large, "Cappuccino (Large)", 160_00, 1)]);
    const largeMoves = await movementsOf(largeBill.id, "consumption");
    expect(largeMoves.map((m) => [m.product_id, m.qty]).sort()).toEqual([[coffee, -0.02], [milk, -0.25]].sort());

    close(await stockOf(db, milk, biz.outletId), milkBefore - 0.55);
    close(await stockOf(db, coffee, biz.outletId), coffeeBefore - 0.056);

    // Remove the size's own recipe: it goes back to the main recipe.
    await saveRecipe(owner, large, []);
    const again = await post(biz, cashier, [dishLine(large, "Cappuccino (Large)", 160_00, 1)]);
    expect((await movementsOf(again.id, "consumption")).map((m) => [m.product_id, m.qty]).sort()).toEqual(
      [[coffee, -0.018], [milk, -0.15]].sort(),
    );
  });

  it("uses nothing for comps, add-ons and dishes without a recipe", async () => {
    const before = await stockOf(db, milk, biz.outletId);
    const bill = await post(biz, cashier, [
      dishLine(toast, "Butter toast", 60_00, 1),
      { productId: null, description: "Cold coffee (complimentary)", unitPricePaise: 0, gstRate: 5, hsnCode: "996331" },
      { productId: null, description: "+ Extra shot", unitPricePaise: 30_00, gstRate: 5, hsnCode: "996331" },
    ]);
    expect(await movementsOf(bill.id, "consumption")).toEqual([]);
    expect(await stockOf(db, milk, biz.outletId)).toBe(before);
  });

  it("never blocks a sale, even with no stock and negative stock switched off", async () => {
    await db.query(`update public.businesses set allow_negative_stock = false where id = $1`, [biz.id]);
    try {
      const icedTea = await createDish(db, biz, { name: "Iced tea", sale_price_paise: 90_00 });
      await saveRecipe(owner, icedTea, [{ ingredient_id: ice, quantity: "150", unit_code: "GMS" }]);
      const bill = await post(biz, cashier, [dishLine(icedTea, "Iced tea", 90_00, 2)]);
      close(await stockOf(db, ice, biz.outletId), -0.3);
      expect(await movementsOf(bill.id, "consumption")).toHaveLength(1);
    } finally {
      await db.query(`update public.businesses set allow_negative_stock = true where id = $1`, [biz.id]);
    }
  });

  it("skips an ingredient whose stock tracking was switched off", async () => {
    const sandwich = await createDish(db, biz, { name: "Sandwich", sale_price_paise: 80_00 });
    const bread = await ingredient(biz, "Bread", "PCS", { costPaise: 5_00, opening: 10 });
    await saveRecipe(owner, sandwich, [
      { ingredient_id: bread, quantity: "2" },
      { ingredient_id: cup, quantity: "1" },
    ]);
    await db.query(`update public.products set track_inventory = false where id = $1`, [bread]);
    const bill = await post(biz, cashier, [dishLine(sandwich, "Sandwich", 80_00, 1)]);
    expect((await movementsOf(bill.id, "consumption")).map((m) => m.product_id)).toEqual([cup]);
    expect(await stockOf(db, bread, biz.outletId)).toBe(10);
  });

  it("gives the ingredients back when the bill is cancelled", async () => {
    const milkBefore = await stockOf(db, milk, biz.outletId);
    const cupsBefore = await stockOf(db, cup, biz.outletId);
    const bill = await post(biz, cashier, [
      dishLine(coldCoffee, "Cold coffee", 140_00, 1),
      dishLine(coldCoffee, "Cold coffee", 140_00, 2),
    ]);
    close(await stockOf(db, milk, biz.outletId), milkBefore - 0.6);

    await rpc(owner, "cancel_sales_invoice", { p_invoice_id: bill.id, p_reason: "Wrong table" });
    const back = await movementsOf(bill.id, "consumption_reversal");
    expect(back).toHaveLength(4);
    const milkBack = back.find((m) => m.product_id === milk)!;
    close(milkBack.qty, 0.6);
    expect(milkBack).toMatchObject({ created_by: owner, note: `Cancelled ${bill.number}`, outlet_id: biz.outletId });
    close(await stockOf(db, milk, biz.outletId), milkBefore);
    close(await stockOf(db, cup, biz.outletId), cupsBefore);
  });

  it("takes the ingredients out at the bill's own outlet", async () => {
    const mainMilk = await stockOf(db, milk, biz.outletId);
    await db.query(
      `insert into public.invoice_series (business_id, outlet_id, document_type, prefix, financial_year)
       values ($1, $2, 'invoice', 'K', public.financial_year(public.ist_today()))`,
      [biz.id, otherCafe],
    );
    const payload = buildInvoicePayload({ businessId: biz.id, outletId: otherCafe, lines: [dishLine(coldCoffee, "Cold coffee", 140_00, 1)] });
    const r = await asService(db, (s) => s.rpc("post_sales_invoice", { p_actor: owner, p: JSON.stringify(payload) }));
    const moves = await movementsOf(r.invoice_id as string, "consumption");
    expect(moves).toHaveLength(4);
    expect(moves.every((m) => m.outlet_id === otherCafe)).toBe(true);
    close(await stockOf(db, milk, otherCafe), -0.2);
    expect(await stockOf(db, milk, biz.outletId)).toBe(mainMilk);
  });

  it("leaves bills of businesses without recipes exactly as before", async () => {
    const theirDish = await createDish(db, other, { name: "Their dish", sale_price_paise: 50_00 });
    const bill = await post(other, outsider, [dishLine(theirDish, "Their dish", 50_00, 1)]);
    const moves = (await db.query(`select id from public.stock_movements where source_id = $1`, [bill.id])).rows;
    expect(moves).toHaveLength(0);
    expect(await stockOf(db, theirMilk, other.outletId)).toBe(5);
  });
});

// ── wastage ─────────────────────────────────────────────────────────────────

describe("log_wastage", () => {
  it("takes the stock out with a reason and audits it", async () => {
    const before = await stockOf(db, milk, biz.outletId);
    const id = await wastage(manager, { product: milk, quantity: "0.5", reason: "Spilled", note: "  Jug dropped  " });
    close(await stockOf(db, milk, biz.outletId), before - 0.5);

    const m = (await db.query<Row>(`select *, quantity_delta::float8 as qty from public.stock_movements where id = $1`, [id])).rows[0];
    expect(m).toMatchObject({
      business_id: biz.id, outlet_id: biz.outletId, product_id: milk, movement_type: "wastage", source_table: "wastage",
      reason: "spilled", note: "Jug dropped", created_by: manager,
    });
    close(m.qty, -0.5);

    const [audit] = (await db.query<Row>(`select * from public.audit_log where action = 'stock.wastage' and entity_id = $1`, [id])).rows;
    expect(audit).toMatchObject({ business_id: biz.id, actor_id: manager, entity: "stock_movements" });
    expect(audit.after).toMatchObject({ product: "Milk", unit: "LTR", reason: "spilled", note: "Jug dropped" });
    expect(Number(audit.after.wasted)).toBe(0.5);
  });

  it("is not blocked by low stock", async () => {
    await wastage(owner, { product: coffee, quantity: 50, reason: "expired" });
    expect(await stockOf(db, coffee, biz.outletId)).toBeLessThan(0);
  });

  it("checks the reason, note, quantity and item", async () => {
    await expectHint(wastage(owner, { product: milk, quantity: 1, reason: "stolen" }), "reason_required");
    await expectHint(wastage(owner, { product: milk, quantity: 1, reason: "" }), "reason_required");
    await expectHint(wastage(owner, { product: milk, quantity: 1, reason: "other" }), "note_required");
    await expectHint(wastage(owner, { product: milk, quantity: 1, reason: "other", note: "x".repeat(201) }), "invalid");
    await expectHint(wastage(owner, { product: milk, quantity: 0, reason: "burnt" }), "invalid_quantity");
    await expectHint(wastage(owner, { product: milk, quantity: -1, reason: "burnt" }), "invalid_quantity");
    await expectHint(wastage(owner, { product: milk, quantity: "0.0004", reason: "burnt" }), "invalid_quantity");
    await expectHint(wastage(owner, { product: giftWrap, quantity: 1, reason: "over-prepared" }), "not_tracked");
    expect(await wastage(owner, { product: cup, quantity: 2, reason: "other", note: "Torn" })).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("needs inventory.adjust and access to the outlet", async () => {
    await expectError(wastage(cashier, { product: milk, quantity: 1, reason: "burnt" }), /Not allowed/);
    await expectError(wastage(kitchenUser, { product: milk, quantity: 1, reason: "burnt" }), /Not allowed/);
    // The manager works only at the main outlet.
    await expectError(wastage(manager, { outlet: otherCafe, product: milk, quantity: 1, reason: "burnt" }), /Not allowed/);
    // Another business: neither our product nor our outlet.
    await expectError(wastage(outsider, { product: milk, quantity: 1, reason: "burnt" }), /Not allowed/);
    await expectError(wastage(outsider, { outlet: biz.outletId, product: theirMilk, quantity: 1, reason: "burnt" }), /Not allowed/);
    await expectError(wastage(owner, { outlet: other.outletId, product: milk, quantity: 1, reason: "burnt" }), /Not allowed/);
  });
});

// ── food cost ───────────────────────────────────────────────────────────────

describe("food_cost_report", () => {
  let fc: TestBusiness;
  let fcOwner: string;
  let fMilk: string, fCoffee: string, fSyrup: string, fCup: string, fTea: string;
  let fCold: string, fCapp: string, fRegular: string, fLarge: string, fWater: string, fCroissant: string, fChai: string, fSoap: string;
  const taxable: Record<string, number> = {};

  beforeAll(async () => {
    fcOwner = await createUser(db, "owner@foodcost.in", "FC Owner");
    fc = await createBusiness(db, fcOwner, { name: "Food Cost Cafe", prefix: "F" });
    await makeRestaurant(db, fc);

    fMilk = await ingredient(fc, "Milk", "LTR", { costPaise: 60_00, opening: 20 });
    fCoffee = await ingredient(fc, "Coffee", "KGS", { costPaise: 1000_00, opening: 2 });
    fSyrup = await ingredient(fc, "Syrup", "LTR", { costPaise: 200_00, opening: 2 });
    fCup = await ingredient(fc, "Cup", "PCS", { costPaise: 3_00, opening: 100 });
    fTea = await ingredient(fc, "Tea leaves", "KGS", { opening: 1 }); // no purchase price yet

    fCold = await createDish(db, fc, { name: "Cold coffee", sale_price_paise: 140_00 });
    fCapp = await createDish(db, fc, { name: "Cappuccino", sale_price_paise: 0, has_variants: true });
    fRegular = await createDish(db, fc, { name: "Cappuccino", sale_price_paise: 120_00, variant_of: fCapp, variant_label: "Regular" });
    fLarge = await createDish(db, fc, { name: "Cappuccino", sale_price_paise: 160_00, variant_of: fCapp, variant_label: "Large" });
    fWater = await createDish(db, fc, { name: "Bottled water", sale_price_paise: 20_00, track_inventory: true });
    await db.query(`insert into public.product_costs (product_id, business_id, purchase_price_paise) values ($1, $2, 1000)`, [fWater, fc.id]);
    fCroissant = await createDish(db, fc, { name: "Croissant", sale_price_paise: 90_00 });
    fChai = await createDish(db, fc, { name: "Masala chai", sale_price_paise: 40_00 });
    fSoap = await createProduct(db, fc, { name: "Hand wash", track_inventory: false, sale_price_paise: 99_00 });

    // Cold coffee: 200 ml milk (₹12) + 18 g coffee (₹18) + 15 ml syrup (₹3) + 1 cup (₹3) = ₹36.
    await saveRecipe(fcOwner, fCold, [
      { ingredient_id: fMilk, quantity: "200", unit_code: "MLT" },
      { ingredient_id: fCoffee, quantity: "18", unit_code: "GMS" },
      { ingredient_id: fSyrup, quantity: "15", unit_code: "MLT" },
      { ingredient_id: fCup, quantity: "1", unit_code: "PCS" },
    ]);
    // Cappuccino for every size: 150 ml milk (₹9) + 18 g coffee (₹18) = ₹27. Large: 250 ml (₹15) + 20 g (₹20) = ₹35.
    await saveRecipe(fcOwner, fCapp, [
      { ingredient_id: fMilk, quantity: "150", unit_code: "MLT" },
      { ingredient_id: fCoffee, quantity: "18", unit_code: "GMS" },
    ]);
    await saveRecipe(fcOwner, fLarge, [
      { ingredient_id: fMilk, quantity: "0.25", unit_code: "LTR" },
      { ingredient_id: fCoffee, quantity: "20", unit_code: "GMS" },
    ]);
    // Chai: 100 ml milk (₹6) + 5 g tea with no price yet.
    await saveRecipe(fcOwner, fChai, [
      { ingredient_id: fMilk, quantity: "100", unit_code: "MLT" },
      { ingredient_id: fTea, quantity: "5", unit_code: "GMS" },
    ]);

    const bill = await post(fc, fcOwner, [
      dishLine(fCold, "Cold coffee", 140_00, 3),
      dishLine(fRegular, "Cappuccino (Regular)", 120_00, 2),
      dishLine(fLarge, "Cappuccino (Large)", 160_00, 1),
      dishLine(fWater, "Bottled water", 20_00, 1),
      dishLine(fCroissant, "Croissant", 90_00, 1),
      dishLine(fChai, "Masala chai", 40_00, 1),
      { productId: fSoap, description: "Hand wash", unitPricePaise: 99_00, gstRate: 18 },
      { productId: null, description: "Croissant (complimentary)", unitPricePaise: 0, gstRate: 5, hsnCode: "996331" },
    ]);
    const lines = (await db.query<Row>(`select product_id, taxable_paise::int as t from public.sales_invoice_items where invoice_id = $1`, [bill.id])).rows;
    for (const l of lines) if (l.product_id) taxable[l.product_id] = (taxable[l.product_id] ?? 0) + l.t;

    // A cancelled bill does not count.
    const cancelled = await post(fc, fcOwner, [dishLine(fCold, "Cold coffee", 140_00, 5)]);
    await rpc(fcOwner, "cancel_sales_invoice", { p_invoice_id: cancelled.id, p_reason: "Test bill" });

    // Wastage: 0.5 L milk = ₹30, 2 cups = ₹6.
    await rpc(fcOwner, "log_wastage", { p_outlet_id: fc.outletId, p_product_id: fMilk, p_quantity: 0.5, p_reason: "spilled", p_note: null });
    await rpc(fcOwner, "log_wastage", { p_outlet_id: fc.outletId, p_product_id: fCup, p_quantity: 2, p_reason: "other", p_note: "Torn" });
  });

  function report(user: string, over: { business?: string; outlet?: string | null; from?: string | null; to?: string | null } = {}) {
    return rpc<Row>(user, "food_cost_report", {
      p_business_id: over.business ?? fc.id,
      p_outlet_id: over.outlet === undefined ? null : over.outlet,
      p_from: over.from === undefined ? null : over.from,
      p_to: over.to === undefined ? null : over.to,
    });
  }

  it("costs each dish from its recipe and today's purchase prices", async () => {
    const r = await report(fcOwner);
    const byId = Object.fromEntries((r.dishes as Row[]).map((d) => [d.product_id, d]));
    expect(Object.keys(byId).sort()).toEqual([fCold, fCapp, fWater, fCroissant, fChai].sort());

    expect(byId[fCold]).toMatchObject({
      name: "Cold coffee", food_type: "veg", quantity: 3, sales_paise: taxable[fCold], cost_source: "recipe",
      cost_per_portion_paise: 3600, cost_paise: 10800, partly_costed: false, missing_prices: false, sizes: [],
    });
    expect(byId[fCold].food_cost_percent).toBe(Math.round((10800 * 1000) / taxable[fCold]) / 10);

    // Sizes are grouped under the main dish; Regular uses the main recipe, Large its own.
    const capp = byId[fCapp];
    const cappSales = taxable[fRegular] + taxable[fLarge];
    expect(capp).toMatchObject({ name: "Cappuccino", quantity: 3, sales_paise: cappSales, cost_source: "sizes", cost_paise: 2 * 2700 + 3500 });
    expect(capp.cost_per_portion_paise).toBe(Math.round(8900 / 3));
    expect(capp.food_cost_percent).toBe(Math.round((8900 * 1000) / cappSales) / 10);
    const sizes = Object.fromEntries((capp.sizes as Row[]).map((s) => [s.label, s]));
    expect(sizes.Regular).toMatchObject({ product_id: fRegular, quantity: 2, cost_source: "main_recipe", cost_per_portion_paise: 2700, cost_paise: 5400 });
    expect(sizes.Large).toMatchObject({ product_id: fLarge, quantity: 1, cost_source: "recipe", cost_per_portion_paise: 3500, cost_paise: 3500 });

    // A bought-in item is costed at its purchase price; a dish with no recipe has no cost.
    expect(byId[fWater]).toMatchObject({ cost_source: "purchase", cost_per_portion_paise: 1000, cost_paise: 1000 });
    expect(byId[fCroissant]).toMatchObject({ cost_source: null, cost_per_portion_paise: null, cost_paise: null, food_cost_percent: null });
    // An ingredient without a purchase price counts as ₹0 and is flagged.
    expect(byId[fChai]).toMatchObject({ cost_per_portion_paise: 600, cost_paise: 600, missing_prices: true });
  });

  it("adds up the totals, leaving dishes without a cost out of the food cost %, and values the wastage", async () => {
    const r = await report(fcOwner);
    const costed = taxable[fCold] + taxable[fRegular] + taxable[fLarge] + taxable[fWater] + taxable[fChai];
    const cost = 10800 + 8900 + 1000 + 600;
    expect(r.totals).toMatchObject({
      dishes: 5,
      quantity: 9,
      sales_paise: costed + taxable[fCroissant],
      costed_sales_paise: costed,
      cost_paise: cost,
      dishes_without_cost: 1,
      dishes_missing_prices: 1,
      wastage_paise: 30_00 + 6_00,
      wastage_count: 2,
    });
    expect(r.totals.food_cost_percent).toBe(Math.round((cost * 1000) / costed) / 10);
    expect(r.from).toBe(r.to);
  });

  it("looks only at the period and outlet asked for", async () => {
    const empty = await report(fcOwner, { from: "2020-01-01", to: "2020-01-31" });
    expect(empty.dishes).toEqual([]);
    expect(empty.totals).toMatchObject({ dishes: 0, sales_paise: 0, cost_paise: 0, food_cost_percent: null, wastage_paise: 0 });
    const outlet = await report(fcOwner, { outlet: fc.outletId });
    expect(outlet.totals.cost_paise).toBe(10800 + 8900 + 1000 + 600);
    await expectHint(report(fcOwner, { from: "2026-02-01", to: "2026-01-01" }), "invalid_range");
    await expectHint(report(fcOwner, { from: "2024-01-01", to: "2026-01-01" }), "range_too_long");
  });

  it("needs reports.view and cost prices, and stays inside the business", async () => {
    // The main business: manager and owner may; cashier, kitchen and accounts (no cost prices) may not.
    await expect(report(owner, { business: biz.id })).resolves.toBeTruthy();
    await expect(report(manager, { business: biz.id })).resolves.toBeTruthy();
    await expectError(report(cashier, { business: biz.id }), /Not allowed/);
    await expectError(report(kitchenUser, { business: biz.id }), /Not allowed/);
    await expectError(report(reporter, { business: biz.id }), /Not allowed/);
    // The manager works only at the main outlet.
    await expectError(report(manager, { business: biz.id, outlet: otherCafe }), /Not allowed/);
    // Other businesses.
    await expectError(report(outsider), /Not allowed/);
    await expectError(report(fcOwner, { business: biz.id }), /Not allowed/);
    await expectError(report(fcOwner, { outlet: biz.outletId }), /Not allowed/);
    await expectError(report(owner, { business: biz.id, outlet: randomUUID() }), /Not allowed/);
  });

  it("keeps the sales of a size taken off the menu", async () => {
    const before = await report(fcOwner);
    const mini = await createDish(db, fc, { name: "Cappuccino", sale_price_paise: 80_00, variant_of: fCapp, variant_label: "Mini" });
    await post(fc, fcOwner, [dishLine(mini, "Cappuccino (Mini)", 80_00, 1)]);
    // What the menu does when a size used on old bills is removed.
    await db.query(`update public.products set is_menu_item = false, is_active = false where id = $1`, [mini]);

    const after = await report(fcOwner);
    const capp = (after.dishes as Row[]).find((d) => d.product_id === fCapp)!;
    const sizes = Object.fromEntries((capp.sizes as Row[]).map((s) => [s.label, s]));
    expect(sizes.Mini).toMatchObject({ product_id: mini, quantity: 1, cost_source: "main_recipe", cost_per_portion_paise: 2700, cost_paise: 2700 });
    expect(capp.quantity).toBe(4);
    expect(after.totals.quantity).toBe(before.totals.quantity + 1);
    expect(after.totals.cost_paise).toBe(before.totals.cost_paise + 2700);

    // A size with no recipe anywhere still counts in sales (and as a dish without a cost).
    const juice = await createDish(db, fc, { name: "Fresh juice", sale_price_paise: 0, has_variants: true });
    const small = await createDish(db, fc, { name: "Fresh juice", sale_price_paise: 70_00, variant_of: juice, variant_label: "Small" });
    const juiceBill = await post(fc, fcOwner, [dishLine(small, "Fresh juice (Small)", 70_00, 1)]);
    await db.query(`update public.products set is_menu_item = false, is_active = false where id = $1`, [small]);
    const juiceSales = (
      await db.query<Row>(`select taxable_paise::int as t from public.sales_invoice_items where invoice_id = $1`, [juiceBill.id])
    ).rows[0].t;

    const last = await report(fcOwner);
    const juiceRow = (last.dishes as Row[]).find((d) => d.product_id === juice);
    expect(juiceRow).toMatchObject({ name: "Fresh juice", quantity: 1, sales_paise: juiceSales, cost_paise: null, food_cost_percent: null });
    expect(last.totals.sales_paise).toBe(after.totals.sales_paise + juiceSales);
    expect(last.totals.dishes_without_cost).toBe(after.totals.dishes_without_cost + 1);
  });
});
