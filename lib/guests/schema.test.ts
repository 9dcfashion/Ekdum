import { describe, expect, it } from "vitest";
import { guestConsentSchema, guestDetailsSchema } from "./schema";

const id = "6f1c1d1e-3b7a-4c55-9a43-1f2d3c4b5a69";

describe("guestDetailsSchema", () => {
  it("turns a day and month into the stored date", () => {
    const r = guestDetailsSchema.parse({
      customer_id: id,
      birthday_day: "12",
      birthday_month: "12",
      anniversary_day: "",
      anniversary_month: "",
      notes: "  No peanuts (allergy)  ",
    });
    expect(r).toEqual({ customer_id: id, birthday: "2000-12-12", anniversary: null, notes: "No peanuts (allergy)" });
  });

  it("keeps the year we already had", () => {
    const r = guestDetailsSchema.parse({ customer_id: id, birthday_day: 3, birthday_month: 4, birthday_year: "1991" });
    expect(r.birthday).toBe("1991-04-03");
    expect(r.notes).toBeNull();
  });

  it("needs both day and month, and a real date", () => {
    const halfDay = guestDetailsSchema.safeParse({ customer_id: id, birthday_day: "12", birthday_month: "" });
    expect(halfDay.success).toBe(false);
    expect(halfDay.error?.issues[0].path).toEqual(["birthday_month"]);
    const halfMonth = guestDetailsSchema.safeParse({ customer_id: id, anniversary_month: "3" });
    expect(halfMonth.error?.issues[0].path).toEqual(["anniversary_day"]);
    const bad = guestDetailsSchema.safeParse({ customer_id: id, birthday_day: "31", birthday_month: "4" });
    expect(bad.error?.issues[0].message).toBe("April has no day 31");
    expect(guestDetailsSchema.safeParse({ customer_id: id, birthday_day: "29", birthday_month: "2" }).success).toBe(true);
    expect(guestDetailsSchema.safeParse({ customer_id: id, birthday_day: "32", birthday_month: "1" }).success).toBe(false);
    expect(guestDetailsSchema.safeParse({ customer_id: "nope" }).success).toBe(false);
    expect(guestDetailsSchema.safeParse({ customer_id: id, notes: "x".repeat(1001) }).success).toBe(false);
  });
});

describe("guestConsentSchema", () => {
  it("accepts the two consents only", () => {
    expect(guestConsentSchema.parse({ customer_id: id, consent: "marketing", on: true })).toEqual({
      customer_id: id,
      consent: "marketing",
      on: true,
    });
    expect(guestConsentSchema.safeParse({ customer_id: id, consent: "email", on: true }).success).toBe(false);
    expect(guestConsentSchema.safeParse({ customer_id: id, consent: "whatsapp", on: "yes" }).success).toBe(false);
  });
});
