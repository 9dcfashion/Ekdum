import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import {
  addMember,
  asAnon,
  asService,
  asUser,
  createBusiness,
  createDb,
  createProduct,
  createUser,
  expectError,
  stockOf,
  type Db,
  type TestBusiness,
} from "./harness";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let db: Db;
let owner: string, manager: string, cafeManager: string, shopManager: string, cashier: string, outsider: string;
let biz: TestBusiness, other: TestBusiness;
let mainShop: string, kitchen: string, cafe: string, closed: string;
let otherSecond: string;
let untracked: string, otherProduct: string;

// ── helpers ─────────────────────────────────────────────────────────────────

function rpc<T = any>(user: string, fn: string, args: Record<string, unknown>): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  return asUser(db, user, (s) => s.rpc<T>(fn, args));
}

function post(user: string, over: Record<string, unknown> = {}) {
  return rpc<{ id: string; transfer_no: number }>(user, "post_stock_transfer", {
    p: JSON.stringify({ client_uuid: randomUUID(), from_outlet_id: kitchen, to_outlet_id: cafe, items: [], ...over }),
  });
}

function cancel(user: string, transferId: string, reason = "Sent by mistake") {
  return rpc(user, "cancel_stock_transfer", { p_transfer_id: transferId, p_reason: reason });
}

/** A stock-tracked product with opening stock at the central kitchen. */
async function stocked(qty: number, name?: string): Promise<string> {
  const id = await createProduct(db, biz, { name, track_inventory: true });
  await db.query(
    `insert into public.stock_movements (business_id, outlet_id, product_id, quantity_delta, movement_type)
     values ($1, $2, $3, $4, 'opening')`,
    [biz.id, kitchen, id, qty],
  );
  return id;
}

async function transferRow(id: string): Promise<Row> {
  return (await db.query<Row>(`select * from public.stock_transfers where id = $1`, [id])).rows[0];
}

async function movementsOf(transferId: string): Promise<Row[]> {
  return (
    await db.query<Row>(
      `select outlet_id, product_id, quantity_delta::float8 as qty, movement_type, source_table, note, created_by
       from public.stock_movements where source_table = 'stock_transfers' and source_id = $1
       order by created_at, quantity_delta`,
      [transferId],
    )
  ).rows;
}

async function audits(action: string, entityId: string): Promise<Row[]> {
  return (await db.query<Row>(`select * from public.audit_log where action = $1 and entity_id = $2`, [action, entityId])).rows;
}

async function transferCount(): Promise<number> {
  return (await db.query<{ n: number }>(`select count(*)::int as n from public.stock_transfers`)).rows[0].n;
}

async function setNegativeStock(allowed: boolean) {
  await db.query(`update public.businesses set allow_negative_stock = $2 where id = $1`, [biz.id, allowed]);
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

// ── setup ───────────────────────────────────────────────────────────────────

beforeAll(async () => {
  db = await createDb();
  owner = await createUser(db, "owner@bakery.in", "Owner");
  manager = await createUser(db, "manager@bakery.in");
  cafeManager = await createUser(db, "cafe@bakery.in");
  shopManager = await createUser(db, "shop@bakery.in");
  cashier = await createUser(db, "cashier@bakery.in");
  outsider = await createUser(db, "outsider@other.in");

  biz = await createBusiness(db, owner, { name: "Bake House", prefix: "B" });
  other = await createBusiness(db, outsider, { name: "Other Bakery", prefix: "O" });
  mainShop = biz.outletId;

  [kitchen, cafe, closed] = await asUser(db, owner, async (s) => {
    const add = async (name: string, kind: string) =>
      (await s.one<{ id: string }>(
        `insert into public.outlets (business_id, name, state_code, kind) values ($1, $2, '27', $3) returning id`,
        [biz.id, name, kind],
      )).id;
    return [await add("Central Kitchen", "shop"), await add("Café", "restaurant"), await add("Old Counter", "shop")];
  });
  await db.query(`update public.outlets set is_active = false where id = $1`, [closed]);
  otherSecond = (await asUser(db, outsider, (s) =>
    s.one<{ id: string }>(`insert into public.outlets (business_id, name, state_code) values ($1, 'Other Two', '27') returning id`, [other.id]),
  )).id;

  await addMember(db, biz, manager, "manager");
  await addMember(db, biz, cafeManager, "manager", { outletIds: [cafe] });
  await addMember(db, biz, shopManager, "manager", { outletIds: [mainShop] });
  await addMember(db, biz, cashier, "cashier");

  untracked = await createProduct(db, biz, { name: "Gift wrap", track_inventory: false });
  otherProduct = await createProduct(db, other, { name: "Other flour", track_inventory: true });
});

// ── posting ─────────────────────────────────────────────────────────────────

describe("post_stock_transfer", () => {
  it("moves stock out of the source and into the destination", async () => {
    const milk = await stocked(10, "Milk");
    const bread = await stocked(20, "Bread");
    const r = await post(manager, {
      note: "  Morning dispatch  ",
      items: [
        { product_id: milk, quantity: "4" },
        { product_id: bread, quantity: 2.5 },
      ],
    });
    expect(r.transfer_no).toBeGreaterThan(0);

    expect(await stockOf(db, milk, kitchen)).toBe(6);
    expect(await stockOf(db, milk, cafe)).toBe(4);
    expect(await stockOf(db, bread, kitchen)).toBe(17.5);
    expect(await stockOf(db, bread, cafe)).toBe(2.5);

    const t = await transferRow(r.id);
    expect(t).toMatchObject({
      business_id: biz.id, transfer_no: r.transfer_no, from_outlet_id: kitchen, to_outlet_id: cafe,
      from_outlet_name: "Central Kitchen", to_outlet_name: "Café", status: "posted", note: "Morning dispatch",
      created_by: manager, cancelled_at: null,
    });

    const items = (await db.query<Row>(
      `select line_no, product_id, product_name, quantity::float8 as qty, unit_code from public.stock_transfer_items
       where transfer_id = $1 order by line_no`,
      [r.id],
    )).rows;
    expect(items).toEqual([
      { line_no: 1, product_id: milk, product_name: "Milk", qty: 4, unit_code: "PCS" },
      { line_no: 2, product_id: bread, product_name: "Bread", qty: 2.5, unit_code: "PCS" },
    ]);

    const moves = await movementsOf(r.id);
    expect(moves).toHaveLength(4);
    const milkOut = moves.find((m) => m.product_id === milk && m.movement_type === "transfer_out");
    const milkIn = moves.find((m) => m.product_id === milk && m.movement_type === "transfer_in");
    expect(milkOut).toMatchObject({ outlet_id: kitchen, qty: -4, created_by: manager, note: `Transfer #${r.transfer_no} to Café` });
    expect(milkIn).toMatchObject({ outlet_id: cafe, qty: 4, created_by: manager, note: `Transfer #${r.transfer_no} from Central Kitchen` });

    const [audit] = await audits("stock.transfer_posted", r.id);
    expect(audit).toMatchObject({ business_id: biz.id, actor_id: manager, entity: "stock_transfers" });
    expect(audit.after).toMatchObject({ transfer_no: r.transfer_no, from: "Central Kitchen", to: "Café" });
    expect(audit.after.items).toHaveLength(2);
  });

  it("numbers transfers per business and moves stock back the other way", async () => {
    const butter = await stocked(5, "Butter");
    const first = await post(owner, { items: [{ product_id: butter, quantity: 3 }] });
    const back = await post(owner, { from_outlet_id: cafe, to_outlet_id: kitchen, items: [{ product_id: butter, quantity: 1 }] });
    expect(back.transfer_no).toBe(first.transfer_no + 1);
    expect(await stockOf(db, butter, kitchen)).toBe(3);
    expect(await stockOf(db, butter, cafe)).toBe(2);

    // Another business counts from 1.
    const theirs = await createProduct(db, other, { name: "Their flour" });
    await db.query(
      `insert into public.stock_movements (business_id, outlet_id, product_id, quantity_delta, movement_type) values ($1, $2, $3, 9, 'opening')`,
      [other.id, other.outletId, theirs],
    );
    const r = await rpc(outsider, "post_stock_transfer", {
      p: JSON.stringify({ client_uuid: randomUUID(), from_outlet_id: other.outletId, to_outlet_id: otherSecond, items: [{ product_id: theirs, quantity: 2 }] }),
    });
    expect(r.transfer_no).toBe(1);
  });

  it("is safe to retry with the same request id", async () => {
    const jam = await stocked(10, "Jam");
    const clientUuid = randomUUID();
    const a = await post(manager, { client_uuid: clientUuid, items: [{ product_id: jam, quantity: 4 }] });
    const b = await post(manager, { client_uuid: clientUuid, items: [{ product_id: jam, quantity: 4 }] });
    expect(b).toEqual(a);
    expect(await stockOf(db, jam, kitchen)).toBe(6);
    expect(await stockOf(db, jam, cafe)).toBe(4);
    // The same id for another route is a client bug, not a retry.
    await expectHint(post(manager, { client_uuid: clientUuid, from_outlet_id: cafe, to_outlet_id: kitchen, items: [{ product_id: jam, quantity: 1 }] }), "invalid");
  });

  it("rejects bad input and writes nothing", async () => {
    const sugar = await stocked(10, "Sugar");
    const before = await transferCount();
    await expectHint(post(manager, { to_outlet_id: kitchen, items: [{ product_id: sugar, quantity: 1 }] }), "same_outlet");
    await expectHint(post(manager, { to_outlet_id: null, items: [{ product_id: sugar, quantity: 1 }] }), "invalid");
    await expectHint(post(manager, { items: [] }), "no_items");
    await expectHint(post(manager, { items: "milk" }), "no_items");
    await expectHint(post(manager, { to_outlet_id: closed, items: [{ product_id: sugar, quantity: 1 }] }), "outlet_inactive");
    await expectHint(post(manager, { from_outlet_id: closed, items: [{ product_id: sugar, quantity: 1 }] }), "outlet_inactive");
    for (const quantity of [0, "0", -1, "1.2345", "abc", "", null, "1e3"]) {
      await expectHint(post(manager, { items: [{ product_id: sugar, quantity }] }), "invalid_quantity");
    }
    await expectHint(
      post(manager, { items: [{ product_id: sugar, quantity: 1 }, { product_id: sugar, quantity: 2 }] }),
      "duplicate_item",
    );
    const many = Array.from({ length: 201 }, () => ({ product_id: sugar, quantity: 1 }));
    await expectHint(post(manager, { items: many }), "too_many_items");
    await expectHint(post(manager, { client_uuid: null, items: [{ product_id: sugar, quantity: 1 }] }), "invalid");
    await expectError(post(manager, { note: "x".repeat(301), items: [{ product_id: sugar, quantity: 1 }] }), /under 300/);

    expect(await transferCount()).toBe(before);
    expect(await stockOf(db, sugar, kitchen)).toBe(10);
    expect(await stockOf(db, sugar, cafe)).toBe(0);
  });

  it("rejects a product that does not track stock or belongs to another business", async () => {
    const flour = await stocked(10, "Flour");
    const before = await transferCount();
    await expectHint(
      post(manager, { items: [{ product_id: flour, quantity: 1 }, { product_id: untracked, quantity: 1 }] }),
      "not_tracked",
    );
    await expectError(post(manager, { items: [{ product_id: untracked, quantity: 1 }] }), /not tracked for "Gift wrap"/);
    await expectHint(post(manager, { items: [{ product_id: otherProduct, quantity: 1 }] }), "invalid");
    await expectHint(post(manager, { items: [{ product_id: randomUUID(), quantity: 1 }] }), "invalid");
    expect(await transferCount()).toBe(before);
    expect(await stockOf(db, flour, kitchen)).toBe(10);
  });

  it("follows the business's negative-stock rule at the source", async () => {
    const cream = await stocked(3, "Cream");
    await setNegativeStock(false);
    try {
      const before = await transferCount();
      await expectHint(post(manager, { items: [{ product_id: cream, quantity: 5 }] }), "insufficient_stock");
      await expectError(post(manager, { items: [{ product_id: cream, quantity: 5 }] }), /Not enough stock of "Cream" at Central Kitchen: 3 PCS there, 5 PCS needed/);
      // Several short lines: the first one in the user's order is reported, and nothing moves.
      const honey = await stocked(1, "Honey");
      await expectError(
        post(manager, { items: [{ product_id: honey, quantity: 2 }, { product_id: cream, quantity: 9 }] }),
        /Not enough stock of "Honey"/,
      );
      expect(await stockOf(db, honey, kitchen)).toBe(1);
      expect(await transferCount()).toBe(before);
      expect(await stockOf(db, cream, kitchen)).toBe(3);
      expect(await stockOf(db, cream, cafe)).toBe(0);

      // Exactly what is there is fine.
      await post(manager, { items: [{ product_id: cream, quantity: 3 }] });
      expect(await stockOf(db, cream, kitchen)).toBe(0);
    } finally {
      await setNegativeStock(true);
    }

    // When the business allows it, stock may go below zero (like sales).
    await post(manager, { items: [{ product_id: cream, quantity: 2 }] });
    expect(await stockOf(db, cream, kitchen)).toBe(-2);
    expect(await stockOf(db, cream, cafe)).toBe(5);
  });
});

// ── cancelling ──────────────────────────────────────────────────────────────

describe("cancel_stock_transfer", () => {
  it("puts the stock back with opposite movements", async () => {
    const eggs = await stocked(30, "Eggs");
    const t = await post(manager, { items: [{ product_id: eggs, quantity: 12 }] });
    expect(await stockOf(db, eggs, cafe)).toBe(12);

    await expectHint(cancel(manager, t.id, " x "), "reason_required");
    await cancel(manager, t.id, "  Wrong outlet  ");

    expect(await stockOf(db, eggs, kitchen)).toBe(30);
    expect(await stockOf(db, eggs, cafe)).toBe(0);
    const row = await transferRow(t.id);
    expect(row).toMatchObject({ status: "cancelled", cancelled_by: manager, cancel_reason: "Wrong outlet" });
    expect(row.cancelled_at).not.toBeNull();

    const moves = await movementsOf(t.id);
    expect(moves).toHaveLength(4);
    const reversal = moves.filter((m) => String(m.note).startsWith("Cancelled"));
    expect(reversal).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ outlet_id: cafe, qty: -12, movement_type: "transfer_out", note: `Cancelled transfer #${t.transfer_no}: sent back to Central Kitchen` }),
        expect.objectContaining({ outlet_id: kitchen, qty: 12, movement_type: "transfer_in", note: `Cancelled transfer #${t.transfer_no}: back from Café` }),
      ]),
    );
    expect(reversal).toHaveLength(2);

    const [audit] = await audits("stock.transfer_cancelled", t.id);
    expect(audit).toMatchObject({ actor_id: manager, entity: "stock_transfers" });
    expect(audit.after).toMatchObject({ status: "cancelled", reason: "Wrong outlet" });

    await expectHint(cancel(manager, t.id), "already_cancelled");
    expect(await stockOf(db, eggs, kitchen)).toBe(30);
  });

  it("refuses when the destination already used the stock and negative stock is off", async () => {
    const buns = await stocked(10, "Buns");
    const t = await post(manager, { items: [{ product_id: buns, quantity: 5 }] });
    // The café sells 3 of them.
    await db.query(
      `insert into public.stock_movements (business_id, outlet_id, product_id, quantity_delta, movement_type) values ($1, $2, $3, -3, 'adjustment')`,
      [biz.id, cafe, buns],
    );
    await setNegativeStock(false);
    try {
      await expectHint(cancel(manager, t.id), "insufficient_stock");
      await expectError(cancel(manager, t.id), /Not enough stock of "Buns" at Café: 2 PCS there, 5 PCS needed/);
      expect((await transferRow(t.id)).status).toBe("posted");
      expect(await stockOf(db, buns, cafe)).toBe(2);
    } finally {
      await setNegativeStock(true);
    }
    await cancel(manager, t.id);
    expect(await stockOf(db, buns, cafe)).toBe(-3);
    expect(await stockOf(db, buns, kitchen)).toBe(10);
  });
});

// ── who may do what ─────────────────────────────────────────────────────────

describe("access", () => {
  it("needs inventory.adjust and access to both outlets", async () => {
    const tea = await stocked(10, "Tea leaves");
    const items = [{ product_id: tea, quantity: 1 }];

    await expectError(post(cashier, { items }), /Not allowed/); // inventory.view only
    await expectError(post(cafeManager, { items }), /Not allowed/); // kitchen is not theirs
    await expectError(post(cafeManager, { from_outlet_id: cafe, to_outlet_id: kitchen, items }), /Not allowed/);
    await expectError(post(shopManager, { from_outlet_id: mainShop, to_outlet_id: cafe, items }), /Not allowed/);
    await expectError(post(manager, { from_outlet_id: randomUUID(), items }), /Not allowed/);
    expect(await stockOf(db, tea, kitchen)).toBe(10);

    const t = await post(manager, { items });
    await expectError(cancel(cafeManager, t.id), /Not allowed/);
    await expectError(cancel(cashier, t.id), /Not allowed/);
    await expectError(cancel(manager, randomUUID()), /Not allowed/);
    expect((await transferRow(t.id)).status).toBe("posted");
  });

  it("shows a transfer to anyone with inventory.view at either outlet", async () => {
    const salt = await stocked(10, "Salt");
    const t = await post(manager, { items: [{ product_id: salt, quantity: 2 }] });
    const visible = async (user: string) =>
      asUser(db, user, async (s) => ({
        transfers: (await s.query(`select id from public.stock_transfers where id = $1`, [t.id])).length,
        items: (await s.query(`select id from public.stock_transfer_items where transfer_id = $1`, [t.id])).length,
      }));

    expect(await visible(owner)).toEqual({ transfers: 1, items: 1 });
    expect(await visible(cashier)).toEqual({ transfers: 1, items: 1 });
    expect(await visible(cafeManager)).toEqual({ transfers: 1, items: 1 }); // the receiving outlet
    expect(await visible(shopManager)).toEqual({ transfers: 0, items: 0 }); // neither outlet
    expect(await visible(outsider)).toEqual({ transfers: 0, items: 0 });

    // The café manager sees the café side of the ledger only.
    const moves = await asUser(db, cafeManager, (s) =>
      s.query<Row>(`select outlet_id from public.stock_movements where source_table = 'stock_transfers' and source_id = $1`, [t.id]),
    );
    expect(moves.map((m) => m.outlet_id)).toEqual([cafe]);
  });

  it("keeps businesses apart", async () => {
    const oil = await stocked(10, "Oil");
    const t = await post(owner, { items: [{ product_id: oil, quantity: 1 }] });
    const items = [{ product_id: oil, quantity: 1 }];

    await expectError(post(outsider, { items }), /Not allowed/);
    await expectError(post(outsider, { from_outlet_id: other.outletId, to_outlet_id: cafe, items }), /Not allowed/);
    await expectError(post(owner, { from_outlet_id: kitchen, to_outlet_id: other.outletId, items }), /Not allowed/);
    await expectHint(
      rpc(outsider, "post_stock_transfer", {
        p: JSON.stringify({ client_uuid: randomUUID(), from_outlet_id: other.outletId, to_outlet_id: otherSecond, items }),
      }),
      "invalid",
    );
    await expectError(cancel(outsider, t.id), /Not allowed/);
    // Reusing another business's request id does not reveal its transfer.
    const [{ client_uuid }] = (await db.query<Row>(`select client_uuid from public.stock_transfers where id = $1`, [t.id])).rows;
    await expectHint(
      rpc(outsider, "post_stock_transfer", {
        p: JSON.stringify({ client_uuid, from_outlet_id: other.outletId, to_outlet_id: otherSecond, items: [] }),
      }),
      "invalid",
    );
    expect(await stockOf(db, oil, kitchen)).toBe(9);
    expect((await transferRow(t.id)).status).toBe("posted");
  });

  it("allows no direct writes, and keeps posted transfers locked", async () => {
    const rice = await stocked(10, "Rice");
    const t = await post(owner, { items: [{ product_id: rice, quantity: 1 }] });

    await expectError(
      asUser(db, owner, (s) =>
        s.query(
          `insert into public.stock_transfers (business_id, transfer_no, from_outlet_id, to_outlet_id, from_outlet_name, to_outlet_name, client_uuid)
           values ($1, 999, $2, $3, 'a', 'b', gen_random_uuid())`,
          [biz.id, kitchen, cafe],
        ),
      ),
      /permission denied/,
    );
    await expectError(asUser(db, owner, (s) => s.query(`update public.stock_transfers set note = 'x' where id = $1`, [t.id])), /permission denied/);
    await expectError(asUser(db, owner, (s) => s.query(`delete from public.stock_transfers where id = $1`, [t.id])), /permission denied/);
    await expectError(asUser(db, owner, (s) => s.query(`delete from public.stock_transfer_items where transfer_id = $1`, [t.id])), /permission denied/);
    await expectError(asUser(db, owner, (s) => s.query(`select * from public.stock_transfer_counters`)), /permission denied/);

    // Even the server cannot rewrite a posted transfer.
    await expectError(asService(db, (s) => s.query(`update public.stock_transfers set note = 'x' where id = $1`, [t.id])), /cannot be edited/);
    await expectError(asService(db, (s) => s.query(`update public.stock_transfers set to_outlet_id = $2 where id = $1`, [t.id, mainShop])), /cannot be edited/);
    await expectError(asService(db, (s) => s.query(`delete from public.stock_transfers where id = $1`, [t.id])), /cannot be deleted/);
    await expectError(asService(db, (s) => s.query(`update public.stock_transfer_items set quantity = 5 where transfer_id = $1`, [t.id])), /append-only/);
    await expectError(asService(db, (s) => s.query(`delete from public.stock_transfer_items where transfer_id = $1`, [t.id])), /append-only/);
    await cancel(owner, t.id);
    await expectError(asService(db, (s) => s.query(`update public.stock_transfers set note = 'x' where id = $1`, [t.id])), /cancelled stock transfer cannot be changed/);

    await expectError(
      asAnon(db, (s) => s.rpc("post_stock_transfer", { p: JSON.stringify({ from_outlet_id: kitchen, to_outlet_id: cafe }) })),
      /permission denied/,
    );
    const fns = await db.query<{ proname: string; auth: boolean }>(
      `select p.proname, has_function_privilege('authenticated', p.oid, 'execute') as auth
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname in ('post_stock_transfer', 'cancel_stock_transfer', 'transfer_stock_check',
                                                    'guard_stock_transfers', 'guard_stock_transfer_items')
       order by p.proname`,
    );
    expect(Object.fromEntries(fns.rows.map((f) => [f.proname, f.auth]))).toEqual({
      cancel_stock_transfer: true,
      guard_stock_transfer_items: false,
      guard_stock_transfers: false,
      post_stock_transfer: true,
      transfer_stock_check: false,
    });
  });
});
