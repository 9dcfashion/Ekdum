import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { addMember, asUser, createBusiness, createDb, createUser, expectError, type Db, type TestBusiness } from "./harness";

let db: Db;
let owner: string, manager: string, cashier: string, outsider: string;
let biz: TestBusiness, other: TestBusiness;

/** Independent EAN-13 check digit, to compare with the database's. */
function ean13Check(digits12: string): number {
  const sum = [...digits12].reduce((acc, d, i) => acc + Number(d) * (i % 2 === 0 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10;
}

async function insertProduct(user: string, business: TestBusiness, fields: { name: string; sku?: string | null; barcode?: string | null }) {
  return asUser(db, user, (s) =>
    s.one<{ id: string; sku: string; barcode: string }>(
      `insert into public.products (business_id, name, sku, barcode) values ($1, $2, $3, $4) returning id, sku, barcode`,
      [business.id, fields.name, fields.sku ?? null, fields.barcode ?? null],
    ),
  );
}

beforeAll(async () => {
  db = await createDb();
  owner = await createUser(db, "owner@codes.in");
  manager = await createUser(db, "manager@codes.in");
  cashier = await createUser(db, "cashier@codes.in");
  outsider = await createUser(db, "outsider@codes.in");
  biz = await createBusiness(db, owner, { prefix: "K" });
  other = await createBusiness(db, outsider, { prefix: "L" });
  await addMember(db, biz, manager, "manager");
  await addMember(db, biz, cashier, "cashier");
});

describe("EAN-13 check digit", () => {
  it("matches known barcodes and an independent implementation", async () => {
    const cases = ["400638133393", "590123412345", "200000000001", "200000012345"];
    for (const digits of cases) {
      const r = await db.query<{ d: number }>(`select public.ean13_check_digit($1) as d`, [digits]);
      expect(r.rows[0].d).toBe(ean13Check(digits));
    }
    // Published examples: 4006381333931 and 5901234123457.
    expect(ean13Check("400638133393")).toBe(1);
    expect(ean13Check("590123412345")).toBe(7);
  });
});

describe("automatic SKU and barcode", () => {
  it("fills both when they are left blank, counting per business", async () => {
    const a = await insertProduct(owner, biz, { name: "Kurta" });
    const b = await insertProduct(manager, biz, { name: "Dupatta" });
    expect(a.sku).toBe("P0001");
    expect(b.sku).toBe("P0002");
    expect(a.barcode).toBe(`200000000001${ean13Check("200000000001")}`);
    expect(b.barcode).toBe(`200000000002${ean13Check("200000000002")}`);
    expect(a.barcode).toMatch(/^20\d{11}$/);

    // Another business starts from its own first number.
    const c = await insertProduct(outsider, other, { name: "Lamp" });
    expect(c.sku).toBe("P0001");
  });

  it("keeps codes the user typed, and fills only the missing one", async () => {
    const typed = await insertProduct(owner, biz, { name: "Saree", sku: "SAREE-RED", barcode: "8901234567890" });
    expect(typed).toMatchObject({ sku: "SAREE-RED", barcode: "8901234567890" });
    const half = await insertProduct(owner, biz, { name: "Shawl", sku: "SHAWL-1" });
    expect(half.sku).toBe("SHAWL-1");
    expect(half.barcode).toMatch(/^20\d{11}$/);
  });

  it("skips numbers that are already taken by hand", async () => {
    await insertProduct(owner, biz, { name: "Typed", sku: "P0004" });
    const next = await insertProduct(owner, biz, { name: "Auto 1" });
    expect(next.sku).toBe("P0003");
    const after = await insertProduct(owner, biz, { name: "Auto 2" });
    expect(after.sku).toBe("P0005");
  });

  it("keeps the current codes when an edit leaves them blank", async () => {
    const p = await insertProduct(owner, biz, { name: "Bag" });
    await asUser(db, manager, async (s) => {
      const row = await s.one<{ sku: string; barcode: string }>(
        `update public.products set sku = null, barcode = null, name = 'Big bag' where id = $1 returning sku, barcode`,
        [p.id],
      );
      expect(row).toEqual({ sku: p.sku, barcode: p.barcode });
      const changed = await s.one<{ sku: string }>(`update public.products set sku = 'BAG-1' where id = $1 returning sku`, [p.id]);
      expect(changed.sku).toBe("BAG-1");
    });
  });

  it("does not let signed-in users read or change the counters", async () => {
    for (const user of [owner, cashier]) {
      await expectError(
        asUser(db, user, (s) => s.query(`select * from public.product_code_counters`)),
        /permission denied/,
      );
      await expectError(
        asUser(db, user, (s) => s.query(`update public.product_code_counters set last_sku = 0`)),
        /permission denied/,
      );
    }
  });

  it("a cashier still cannot add products (the trigger does not bypass the product rules)", async () => {
    const counter = async () =>
      Number((await db.query<{ last_sku: string }>(`select last_sku from public.product_code_counters where business_id = $1`, [biz.id])).rows[0].last_sku);
    const before = await counter();
    await expectError(insertProduct(cashier, biz, { name: "Sneaky" }), /row-level security/);
    // The failed insert rolled back its number too.
    expect(await counter()).toBe(before);
  });
});

describe("codes for products saved before this change", () => {
  it("the migration's backfill fills only the blanks, oldest first, and leaves typed codes alone", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../migrations/20261207000200_product_codes.sql"), "utf8");
    const backfill = sql.slice(sql.indexOf("do $$"));
    expect(backfill).toMatch(/^do \$\$[\s\S]*\$\$;\s*$/);

    const fresh = await createBusiness(db, await createUser(db, "old@codes.in"), { prefix: "M" });
    // Products as they were before the trigger existed.
    await db.exec(`alter table public.products disable trigger products_assign_codes`);
    await db.query(
      `insert into public.products (business_id, name, sku, barcode, created_at) values
         ($1, 'Second', null, null, now() - interval '1 day'),
         ($1, 'First', null, '8901234567890', now() - interval '2 days'),
         ($1, 'Typed', 'OWN-1', null, now())`,
      [fresh.id],
    );
    await db.exec(`alter table public.products enable trigger products_assign_codes`);

    await db.exec(backfill);
    const rows = (await db.query<{ name: string; sku: string; barcode: string }>(
      `select name, sku, barcode from public.products where business_id = $1 order by created_at`,
      [fresh.id],
    )).rows;
    expect(rows.map((r) => [r.name, r.sku])).toEqual([
      ["First", "P0001"],
      ["Second", "P0002"],
      ["Typed", "OWN-1"],
    ]);
    expect(rows[0].barcode).toBe("8901234567890");
    expect(rows[1].barcode).toBe(`200000000001${ean13Check("200000000001")}`);
    expect(rows[2].barcode).toBe(`200000000002${ean13Check("200000000002")}`);
  });
});
