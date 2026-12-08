import { beforeEach, describe, expect, it, vi } from "vitest";
import { istDateString } from "@/lib/dates";
import { loadPublicMenu, loadPublicMenuPage, loadPublicTable } from "./load";

// loadPublicMenuPage reads the caller's IP and makes its own admin client: stand both in.
const page = vi.hoisted(() => ({ allowed: true, rateLimits: 0, admins: 0, client: null as unknown }));
vi.mock("@/lib/rate-limit", () => ({
  rateLimitByIp: async () => {
    page.rateLimits += 1;
    return page.allowed;
  },
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    page.admins += 1;
    return page.client;
  },
}));

/**
 * A tiny stand-in for the Supabase query builder: eq / is / not filters on canned rows
 * (a filter on a column the row does not have passes), ranges and maybeSingle. It
 * records the selected columns so the tests can check nothing internal is read.
 */
type Row = Record<string, unknown>;

interface FakeQuery extends PromiseLike<{ data: unknown; error: null }> {
  select(columns: string): FakeQuery;
  eq(column: string, value: unknown): FakeQuery;
  is(column: string, value: unknown): FakeQuery;
  not(column: string, op: string, value: unknown): FakeQuery;
  order(column: string, opts?: unknown): FakeQuery;
  range(from: number, to: number): FakeQuery;
  maybeSingle(): FakeQuery;
}

function fakeClient(tables: Record<string, Row[]>) {
  const selects: Record<string, string[]> = {};
  const from = (table: string): FakeQuery => {
    let rows = [...(tables[table] ?? [])];
    let single = false;
    let window: [number, number] | null = null;
    const has = (r: Row, c: string) => Object.prototype.hasOwnProperty.call(r, c);
    const q: FakeQuery = {
      select: (columns) => ((selects[table] = [...(selects[table] ?? []), columns]), q),
      eq: (c, v) => ((rows = rows.filter((r) => !has(r, c) || r[c] === v)), q),
      is: (c, v) => ((rows = rows.filter((r) => (r[c] ?? null) === v)), q),
      not: (c, _op, v) => ((rows = rows.filter((r) => (r[c] ?? null) !== v)), q),
      order: () => q,
      range: (a, b) => ((window = [a, b]), q),
      maybeSingle: () => ((single = true), q),
      then: (resolve, reject) => {
        const data = single ? (rows[0] ?? null) : window ? rows.slice(window[0], window[1] + 1) : rows;
        return Promise.resolve({ data, error: null as null }).then(resolve, reject);
      },
    };
    return q;
  };
  return { client: { from } as never, selects };
}

const BIZ = "b0000000-0000-4000-8000-000000000001";
const OTHER_BIZ = "b0000000-0000-4000-8000-000000000002";
const OUTLET = "o0000000-0000-4000-8000-000000000001";
const TOKEN = "0123456789abcdef".repeat(4);

function outlet(over: Row = {}): Row {
  return {
    id: OUTLET,
    business_id: BIZ,
    name: "Main Cafe",
    address_line1: "12 Lake Road",
    address_line2: "Fatehpura",
    city: "Udaipur",
    pincode: "313001",
    phone: "+919829012345",
    fssai_number: null,
    public_slug: "brew-and-bun",
    service_charge_percent: "5.00",
    qr_ordering: "off",
    online_ordering: false,
    google_review_url: "https://g.page/r/brew",
    menu_public: true,
    is_active: true,
    kind: "restaurant",
    ...over,
  };
}

function product(over: Row): Row {
  return {
    business_id: BIZ,
    description: null,
    category_id: null,
    food_type: "veg",
    image_path: null,
    variant_of: null,
    variant_label: null,
    has_variants: false,
    menu_sort: 0,
    sold_out_on: null,
    sale_price_paise: 14000,
    price_includes_tax: true,
    gst_rate: 5,
    is_active: true,
    is_menu_item: true,
    ...over,
  };
}

function tables(over: Partial<Record<string, Row[]>> = {}): Record<string, Row[]> {
  return {
    outlets: [outlet()],
    businesses: [
      {
        id: BIZ,
        legal_name: "Brew and Bun Foods LLP",
        trade_name: "Brew & Bun",
        logo_path: null,
        brand_color: "#0E9488",
        gst_scheme: "regular",
        fssai_number: "12345678901234",
      },
    ],
    products: [
      product({ id: "p-coffee", name: "Cold coffee" }),
      product({ id: "p-off", name: "Old dish", is_active: false }),
      product({ id: "p-hidden", name: "Staff meal", is_menu_item: false }),
      product({ id: "p-foreign", name: "Other cafe dish", business_id: OTHER_BIZ }),
      product({ id: "p-sold", name: "Brownie", sold_out_on: istDateString() }),
    ],
    product_categories: [],
    product_modifier_groups: [],
    modifier_groups: [],
    modifiers: [],
    dining_tables: [
      { outlet_id: OUTLET, name: "7", qr_token: TOKEN, is_active: true },
      { outlet_id: OUTLET, name: "8", qr_token: "f".repeat(64), is_active: false },
    ],
    ...over,
  };
}

describe("loadPublicMenu", () => {
  it("loads a live restaurant menu with only what a guest may see", async () => {
    const { client, selects } = fakeClient(tables());
    const menu = await loadPublicMenu("brew-and-bun", client);
    expect(menu).not.toBeNull();
    expect(menu!.business).toEqual({ name: "Brew & Bun", logo_url: null, brand_color: "#0E9488", gst_scheme: "regular" });
    expect(menu!.outlet).toMatchObject({
      slug: "brew-and-bun",
      fssai_number: "12345678901234",
      service_charge_percent: 5,
      google_review_url: "https://g.page/r/brew",
    });
    expect(menu!.outlet).not.toHaveProperty("id");
    expect(menu!.today).toBe(istDateString());
    expect(menu!.categories.flatMap((c) => c.dishes.map((d) => [d.name, d.sold_out]))).toEqual([
      ["Brownie", true],
      ["Cold coffee", false],
    ]);
    // Explicit columns only: nothing like stock, cost, station, SKU or settings.
    const read = Object.values(selects).flat().join(", ");
    expect(read).not.toMatch(/\*|station|track_inventory|sku|barcode|purchase|bank|upi|notify|kds|kot/);
  });

  it("prefers the outlet's own FSSAI number and falls back to the default colour", async () => {
    const base = tables();
    const { client } = fakeClient({
      ...base,
      outlets: [outlet({ fssai_number: "99999999999999" })],
      businesses: [{ ...base.businesses![0]!, brand_color: "not-a-colour", trade_name: null }],
    });
    const menu = await loadPublicMenu("brew-and-bun", client);
    expect(menu!.outlet.fssai_number).toBe("99999999999999");
    expect(menu!.business.brand_color).toBe("#191D3D");
    expect(menu!.business.name).toBe("Brew and Bun Foods LLP");
  });

  it("returns null for switched-off, inactive, shop and unknown menus, and for junk slugs", async () => {
    for (const over of [{ menu_public: false }, { is_active: false }, { kind: "shop" }]) {
      const { client } = fakeClient(tables({ outlets: [outlet(over)] }));
      expect(await loadPublicMenu("brew-and-bun", client)).toBeNull();
    }
    const { client } = fakeClient(tables());
    expect(await loadPublicMenu("chai-point", client)).toBeNull();
    expect(await loadPublicMenu("Brew-And-Bun", client)).toBeNull();
    expect(await loadPublicMenu("x", client)).toBeNull();
  });

  it("hides a non-https review link", async () => {
    const { client } = fakeClient(tables({ outlets: [outlet({ google_review_url: "http://g.page/r/brew" })] }));
    expect((await loadPublicMenu("brew-and-bun", client))!.outlet.google_review_url).toBeNull();
  });
});

describe("loadPublicTable", () => {
  it("names the table only for an active table of that outlet with that exact token", async () => {
    const { client } = fakeClient(tables());
    expect(await loadPublicTable(OUTLET, TOKEN, client)).toEqual({ name: "7" });
    expect(await loadPublicTable("o-other", TOKEN, client)).toBeNull();
    expect(await loadPublicTable(OUTLET, "f".repeat(64), client)).toBeNull();
    expect(await loadPublicTable(OUTLET, "e".repeat(64), client)).toBeNull();
    expect(await loadPublicTable(OUTLET, TOKEN.toUpperCase(), client)).toBeNull();
    expect(await loadPublicTable(OUTLET, "short", client)).toBeNull();
  });
});

describe("loadPublicMenuPage", () => {
  let selects: Record<string, string[]>;
  beforeEach(() => {
    const fake = fakeClient(tables());
    page.client = fake.client;
    selects = fake.selects;
    page.allowed = true;
    page.rateLimits = 0;
    page.admins = 0;
  });

  it("rejects junk slugs before the rate limiter or the database", async () => {
    for (const slug of ["x", "Brew-And-Bun", "brew and bun", "../etc", "a".repeat(61)]) {
      expect(await loadPublicMenuPage(slug, null)).toEqual({ status: "not_found" });
    }
    expect(page.rateLimits).toBe(0);
    expect(page.admins).toBe(0);
  });

  it("checks the rate limit before any query, and stops there when it is hit", async () => {
    page.allowed = false;
    expect(await loadPublicMenuPage("brew-and-bun", TOKEN)).toEqual({ status: "rate_limited" });
    expect(page.rateLimits).toBe(1);
    expect(selects).toEqual({});
  });

  it("gives the same not-found answer for an unknown menu", async () => {
    expect(await loadPublicMenuPage("chai-point", null)).toEqual({ status: "not_found" });
    expect(Object.keys(selects)).toEqual(["outlets"]);
  });

  it("loads the menu without a table when there is no ?t=", async () => {
    const result = await loadPublicMenuPage("brew-and-bun", null);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.table).toBeNull();
    expect(result.tableTokenInvalid).toBe(false);
    expect(result.menu.outlet.slug).toBe("brew-and-bun");
    expect(selects).not.toHaveProperty("dining_tables");
  });

  it("names the table for a live table token", async () => {
    const result = await loadPublicMenuPage("brew-and-bun", TOKEN);
    expect(result).toMatchObject({ status: "ok", table: { name: "7" }, tableTokenInvalid: false });
  });

  it("flags a junk, retired or repeated token without looking junk up", async () => {
    const junk = await loadPublicMenuPage("brew-and-bun", "not-a-token");
    expect(junk).toMatchObject({ status: "ok", table: null, tableTokenInvalid: true });
    expect(selects).not.toHaveProperty("dining_tables");

    const retired = await loadPublicMenuPage("brew-and-bun", "f".repeat(64));
    expect(retired).toMatchObject({ status: "ok", table: null, tableTokenInvalid: true });

    const repeated = await loadPublicMenuPage("brew-and-bun", `${TOKEN},${TOKEN}`);
    expect(repeated).toMatchObject({ status: "ok", table: null, tableTokenInvalid: true });
  });
});
