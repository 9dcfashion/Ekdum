import { beforeAll, describe, expect, it } from "vitest";
import { addMember, asUser, createBusiness, createDb, createProduct, createUser, expectError, type Db, type TestBusiness } from "./harness";

let db: Db;
let owner: string, manager: string, cashier: string, outsider: string;
let biz: TestBusiness, other: TestBusiness;
let shirt: string;

const photo = (business: TestBusiness, n = 1) => `${business.id}/products/abc-${n}-shirt.jpg`;

beforeAll(async () => {
  db = await createDb();
  owner = await createUser(db, "owner@images.in");
  manager = await createUser(db, "manager@images.in");
  cashier = await createUser(db, "cashier@images.in");
  outsider = await createUser(db, "outsider@images.in");
  biz = await createBusiness(db, owner, { prefix: "I" });
  other = await createBusiness(db, outsider, { prefix: "J" });
  await addMember(db, biz, manager, "manager");
  await addMember(db, biz, cashier, "cashier");
  shirt = await createProduct(db, biz, { name: "Shirt" });
});

describe("product photo bucket", () => {
  it("exists, is public-read and only takes images up to 2 MB", async () => {
    const bucket = (await db.query<{ public: boolean; file_size_limit: string; allowed_mime_types: string[] }>(
      `select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'product-images'`,
    )).rows[0];
    expect(bucket.public).toBe(true);
    expect(Number(bucket.file_size_limit)).toBe(2 * 1024 * 1024);
    expect(bucket.allowed_mime_types).toEqual(["image/png", "image/jpeg", "image/webp"]);
  });

  it("owners and managers (products.manage) can upload and remove photos in their own business", async () => {
    for (const [user, n] of [[owner, 1], [manager, 2]] as const) {
      await asUser(db, user, async (s) => {
        await s.query(`insert into storage.objects (bucket_id, name, owner) values ('product-images', $1, $2)`, [photo(biz, n), user]);
        expect(await s.query(`delete from storage.objects where bucket_id = 'product-images' and name = $1 returning id`, [photo(biz, n)])).toHaveLength(1);
      });
    }
  });

  it("a cashier cannot upload or remove product photos", async () => {
    await expectError(
      asUser(db, cashier, (s) => s.query(`insert into storage.objects (bucket_id, name, owner) values ('product-images', $1, $2)`, [photo(biz, 3), cashier])),
      /row-level security/,
    );
    await asUser(db, owner, (s) =>
      s.query(`insert into storage.objects (bucket_id, name, owner) values ('product-images', $1, $2)`, [photo(biz, 4), owner]),
    );
    await asUser(db, cashier, async (s) => {
      // Members may list the folder, but not delete from it.
      expect(await s.query(`select 1 from storage.objects where bucket_id = 'product-images' and name = $1`, [photo(biz, 4)])).toHaveLength(1);
      expect(await s.query(`delete from storage.objects where bucket_id = 'product-images' and name = $1 returning id`, [photo(biz, 4)])).toHaveLength(0);
    });
  });

  it("another business cannot upload into, list or remove from this business's folder", async () => {
    await expectError(
      asUser(db, outsider, (s) => s.query(`insert into storage.objects (bucket_id, name, owner) values ('product-images', $1, $2)`, [photo(biz, 5), outsider])),
      /row-level security/,
    );
    await asUser(db, outsider, async (s) => {
      expect(await s.query(`select 1 from storage.objects where bucket_id = 'product-images' and name = $1`, [photo(biz, 4)])).toHaveLength(0);
      expect(await s.query(`delete from storage.objects where bucket_id = 'product-images' and name = $1 returning id`, [photo(biz, 4)])).toHaveLength(0);
    });
  });
});

describe("products.image_path", () => {
  it("a manager can set and clear the photo of a product", async () => {
    await asUser(db, manager, async (s) => {
      const row = await s.one<{ image_path: string }>(`update public.products set image_path = $1 where id = $2 returning image_path`, [photo(biz, 6), shirt]);
      expect(row.image_path).toBe(photo(biz, 6));
      const cleared = await s.one<{ image_path: string | null }>(`update public.products set image_path = null where id = $1 returning image_path`, [shirt]);
      expect(cleared.image_path).toBeNull();
    });
  });

  it("must point inside the business's own products folder", async () => {
    for (const bad of [photo(other), `${biz.id}/logo/x.png`, `${biz.id}/products/../${other.id}/x.jpg`, `${biz.id}/products/${"a".repeat(300)}.jpg`]) {
      await expectError(
        asUser(db, owner, (s) => s.query(`update public.products set image_path = $1 where id = $2`, [bad, shirt])),
        /products_image_path_scoped/,
      );
    }
  });

  it("a cashier cannot change the photo (products.manage is needed to edit a product)", async () => {
    await asUser(db, cashier, async (s) => {
      expect(await s.query(`update public.products set image_path = $1 where id = $2 returning id`, [photo(biz, 7), shirt])).toHaveLength(0);
    });
  });
});
