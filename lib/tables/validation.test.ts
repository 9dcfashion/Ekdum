import { describe, expect, it } from "vitest";
import {
  fssaiOptional,
  kdsAlertMinutes,
  outletKindSchema,
  publicSlugOptional,
  restaurantSettingsSchema,
  reviewUrlOptional,
  serviceChargePercent,
  slugCheckSchema,
} from "@/lib/validation/restaurant-settings";
import { areaSchema, bulkTablesSchema, tableSchema } from "@/lib/validation/tables";

const OUTLET = "6f1c2b9e-8a4d-4c1e-9b7a-2d3e4f5a6b7c";
const AREA = "0b8e5f4a-1c2d-4e3f-8a9b-7c6d5e4f3a2b";

describe("table schemas", () => {
  it("cleans and checks a table", () => {
    const out = tableSchema.parse({ outlet_id: OUTLET, name: "  T   4 ", seats: "6", area_id: "", is_active: true });
    expect(out).toEqual({ outlet_id: OUTLET, name: "T 4", seats: 6, area_id: null, is_active: true });
    expect(tableSchema.parse({ outlet_id: OUTLET, name: "T1", seats: 2, area_id: AREA }).area_id).toBe(AREA);
  });

  it("rejects bad tables", () => {
    expect(tableSchema.safeParse({ outlet_id: OUTLET, name: "   ", seats: "4" }).success).toBe(false);
    expect(tableSchema.safeParse({ outlet_id: OUTLET, name: "x".repeat(21), seats: "4" }).success).toBe(false);
    expect(tableSchema.safeParse({ outlet_id: OUTLET, name: "T1", seats: "0" }).success).toBe(false);
    expect(tableSchema.safeParse({ outlet_id: OUTLET, name: "T1", seats: "51" }).success).toBe(false);
    expect(tableSchema.safeParse({ outlet_id: OUTLET, name: "T1", seats: "2.5" }).success).toBe(false);
    expect(tableSchema.safeParse({ outlet_id: "nope", name: "T1", seats: "4" }).success).toBe(false);
    expect(tableSchema.safeParse({ outlet_id: OUTLET, name: "T1", seats: "4", area_id: "x" }).success).toBe(false);
  });

  it("checks an area name", () => {
    expect(areaSchema.parse({ outlet_id: OUTLET, name: " Terrace " })).toEqual({ outlet_id: OUTLET, name: "Terrace", is_active: true });
    expect(areaSchema.safeParse({ outlet_id: OUTLET, name: "" }).success).toBe(false);
    expect(areaSchema.safeParse({ outlet_id: OUTLET, name: "x".repeat(41) }).success).toBe(false);
  });

  it("checks a bulk add", () => {
    const base = { outlet_id: OUTLET, prefix: "T", start: "1", count: "10", seats: "4", area_id: "" };
    expect(bulkTablesSchema.parse(base)).toEqual({ outlet_id: OUTLET, prefix: "T", start: 1, count: 10, seats: 4, area_id: null });
    expect(bulkTablesSchema.safeParse({ ...base, count: "0" }).success).toBe(false);
    expect(bulkTablesSchema.safeParse({ ...base, count: "101" }).success).toBe(false);
    expect(bulkTablesSchema.safeParse({ ...base, start: "0" }).success).toBe(false);
    expect(bulkTablesSchema.safeParse({ ...base, prefix: "T<script>" }).success).toBe(false);
    // A long start would make names longer than the 20 characters a table name may have.
    const long = bulkTablesSchema.safeParse({ ...base, prefix: "Rooftop deck ", start: "9990", count: "20" });
    expect(long.success).toBe(false);
    expect(long.error?.issues[0]?.path).toEqual(["prefix"]);
    expect(bulkTablesSchema.parse({ ...base, prefix: "Table " }).prefix).toBe("Table ");
  });
});

describe("restaurant settings fields", () => {
  it("accepts a 14-digit FSSAI number with spaces", () => {
    expect(fssaiOptional.parse("1234 5678 9012 34")).toBe("12345678901234");
    expect(fssaiOptional.parse("")).toBeNull();
    expect(fssaiOptional.parse(null)).toBeNull();
    expect(fssaiOptional.safeParse("1234567890123").success).toBe(false);
    expect(fssaiOptional.safeParse("12345678901234A").success).toBe(false);
  });

  it("keeps the service charge between 0 and 20%", () => {
    expect(serviceChargePercent.parse("")).toBe(0);
    expect(serviceChargePercent.parse("0")).toBe(0);
    expect(serviceChargePercent.parse("7.5")).toBe(7.5);
    expect(serviceChargePercent.parse("10%")).toBe(10);
    expect(serviceChargePercent.parse(20)).toBe(20);
    expect(serviceChargePercent.safeParse("20.01").success).toBe(false);
    expect(serviceChargePercent.safeParse("-1").success).toBe(false);
    expect(serviceChargePercent.safeParse("5.555").success).toBe(false);
    expect(serviceChargePercent.safeParse("ten").success).toBe(false);
  });

  it("checks the kitchen alert minutes", () => {
    expect(kdsAlertMinutes.parse("10")).toBe(10);
    expect(kdsAlertMinutes.safeParse("0").success).toBe(false);
    expect(kdsAlertMinutes.safeParse("121").success).toBe(false);
    expect(kdsAlertMinutes.safeParse("2.5").success).toBe(false);
    expect(kdsAlertMinutes.safeParse("").success).toBe(false);
  });

  it("normalises the web address", () => {
    expect(publicSlugOptional.parse("  Brew-And-Bun ")).toBe("brew-and-bun");
    expect(publicSlugOptional.parse("")).toBeNull();
    expect(publicSlugOptional.safeParse("brew and bun").success).toBe(false);
    expect(publicSlugOptional.safeParse("ab").success).toBe(false);
    expect(slugCheckSchema.safeParse({ outlet_id: OUTLET, slug: "brew--bun" }).success).toBe(false);
    expect(slugCheckSchema.parse({ outlet_id: OUTLET, slug: " Brew-Bun " }).slug).toBe("brew-bun");
  });

  it("only takes https review links", () => {
    expect(reviewUrlOptional.parse("https://g.page/r/abc/review")).toBe("https://g.page/r/abc/review");
    expect(reviewUrlOptional.parse("HTTPS://g.page/r/abc/review")).toBe("https://g.page/r/abc/review");
    expect(reviewUrlOptional.parse(" ")).toBeNull();
    expect(reviewUrlOptional.safeParse("http://g.page/r/abc/review").success).toBe(false);
    expect(reviewUrlOptional.safeParse("g.page/r/abc").success).toBe(false);
    expect(reviewUrlOptional.safeParse("https://localhost").success).toBe(false);
    expect(reviewUrlOptional.safeParse(`https://g.page/${"x".repeat(500)}`).success).toBe(false);
  });

  it("checks the outlet type", () => {
    expect(outletKindSchema.safeParse({ outlet_id: OUTLET, kind: "restaurant" }).success).toBe(true);
    expect(outletKindSchema.safeParse({ outlet_id: OUTLET, kind: "bar" }).success).toBe(false);
  });
});

describe("restaurantSettingsSchema", () => {
  const form = {
    outlet_id: OUTLET,
    service_mode: "both",
    fssai_number: "",
    service_charge_percent: "0",
    kot_print_enabled: true,
    kds_alert_minutes: "12",
    menu_public: true,
    public_slug: "brew-and-bun",
    qr_ordering: "staff_accept",
    online_ordering: true,
    google_review_url: "",
  };

  it("produces outlet columns", () => {
    expect(restaurantSettingsSchema.parse(form)).toEqual({
      outlet_id: OUTLET,
      service_mode: "both",
      fssai_number: null,
      service_charge_percent: 0,
      kot_print_enabled: true,
      kds_alert_minutes: 12,
      menu_public: true,
      public_slug: "brew-and-bun",
      qr_ordering: "staff_accept",
      online_ordering: true,
      google_review_url: null,
    });
  });

  it("needs a web address when the menu is online", () => {
    const result = restaurantSettingsSchema.safeParse({ ...form, public_slug: "" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["public_slug"]);
  });

  it("switches guest ordering off while the menu is offline, and keeps the address", () => {
    const out = restaurantSettingsSchema.parse({ ...form, menu_public: false, qr_ordering: "auto" });
    expect(out.qr_ordering).toBe("off");
    expect(out.online_ordering).toBe(false);
    expect(out.public_slug).toBe("brew-and-bun");
    expect(restaurantSettingsSchema.parse({ ...form, menu_public: false, public_slug: "" }).public_slug).toBeNull();
  });

  it("rejects unknown choices", () => {
    expect(restaurantSettingsSchema.safeParse({ ...form, service_mode: "drive_thru" }).success).toBe(false);
    expect(restaurantSettingsSchema.safeParse({ ...form, qr_ordering: "always" }).success).toBe(false);
  });
});
