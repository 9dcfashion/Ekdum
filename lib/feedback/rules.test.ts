import { describe, expect, it } from "vitest";
import { ALERT_TIMER_MAX_MS, alertRunDelay, calendarDate, feedbackSubmitSchema, feedbackWindow, isLowRating } from "./rules";

const TOKEN = "a1".repeat(32);

describe("feedbackSubmitSchema", () => {
  it("accepts a rating with or without a note, and trims the note", () => {
    expect(feedbackSubmitSchema.parse({ token: TOKEN, rating: 4 })).toEqual({ token: TOKEN, rating: 4, comment: null });
    expect(feedbackSubmitSchema.parse({ token: TOKEN, rating: 1, comment: "  cold  " })).toEqual({
      token: TOKEN,
      rating: 1,
      comment: "cold",
    });
    expect(feedbackSubmitSchema.parse({ token: TOKEN, rating: 5, comment: "   " }).comment).toBeNull();
  });

  it("refuses junk", () => {
    expect(feedbackSubmitSchema.safeParse({ token: "short", rating: 4 }).success).toBe(false);
    expect(feedbackSubmitSchema.safeParse({ token: TOKEN, rating: 0 }).success).toBe(false);
    expect(feedbackSubmitSchema.safeParse({ token: TOKEN, rating: 6 }).success).toBe(false);
    expect(feedbackSubmitSchema.safeParse({ token: TOKEN, rating: 3.5 }).success).toBe(false);
    expect(feedbackSubmitSchema.safeParse({ token: TOKEN, rating: "5" }).success).toBe(false);
    expect(feedbackSubmitSchema.safeParse({ token: TOKEN, rating: 5, comment: "x".repeat(501) }).success).toBe(false);
    expect(feedbackSubmitSchema.safeParse({ token: TOKEN, rating: 5, extra: true }).success).toBe(false);
  });
});

describe("isLowRating", () => {
  it("is 1 to 3 stars", () => {
    expect([1, 2, 3, 4, 5].map(isLowRating)).toEqual([true, true, true, false, false]);
  });
});

describe("feedbackWindow", () => {
  const now = Date.parse("2026-12-08T12:00:00Z");

  it("is open for a first rating for 30 days after the bill", () => {
    expect(feedbackWindow({ invoiceCreatedAt: "2026-12-08T11:00:00Z", feedbackCreatedAt: null, now })).toEqual({
      canRate: true,
      editableUntil: null,
    });
    expect(feedbackWindow({ invoiceCreatedAt: "2026-11-07T11:00:00Z", feedbackCreatedAt: null, now }).canRate).toBe(false);
  });

  it("allows changes for 24 hours after the first rating, even on an old bill", () => {
    expect(feedbackWindow({ invoiceCreatedAt: "2026-11-01T11:00:00Z", feedbackCreatedAt: "2026-12-08T10:00:00Z", now })).toEqual({
      canRate: true,
      editableUntil: "2026-12-09T10:00:00.000Z",
    });
    expect(
      feedbackWindow({ invoiceCreatedAt: "2026-12-06T11:00:00Z", feedbackCreatedAt: "2026-12-07T11:59:59Z", now }).canRate,
    ).toBe(false);
  });
});

describe("alertRunDelay", () => {
  const now = Date.parse("2026-12-08T12:00:00Z");

  it("does nothing when no alert is waiting", () => {
    expect(alertRunDelay(null, now)).toBeNull();
    expect(alertRunDelay(undefined, now)).toBeNull();
    expect(alertRunDelay("not a time", now)).toBeNull();
  });

  it("sends at once when the alert is already due", () => {
    expect(alertRunDelay("2026-12-08T12:00:00Z", now)).toBe(0);
    expect(alertRunDelay("2026-12-08T11:58:00+00:00", now)).toBe(0);
  });

  it("waits until the alert is due, with a little slack, but never for long", () => {
    // The usual case: no note yet, the alert is due two minutes after the rating.
    expect(alertRunDelay("2026-12-08T12:02:00.000Z", now)).toBe(123_000);
    expect(alertRunDelay("2026-12-08T17:32:00+05:30", now)).toBe(123_000);
    expect(alertRunDelay(new Date(now + ALERT_TIMER_MAX_MS).toISOString(), now)).toBe(ALERT_TIMER_MAX_MS + 3_000);
    // A retry far in the future is left to pg_cron.
    expect(alertRunDelay(new Date(now + ALERT_TIMER_MAX_MS + 1).toISOString(), now)).toBeNull();
  });
});

describe("calendarDate", () => {
  it("keeps real days and drops junk", () => {
    expect(calendarDate("2026-12-08")).toBe("2026-12-08");
    expect(calendarDate("2028-02-29")).toBe("2028-02-29");
    for (const bad of ["2026-02-30", "2026-13-01", "2026-12-8", "1999-12-31", "08/12/2026", "", null, undefined]) {
      expect(calendarDate(bad)).toBeUndefined();
    }
  });
});
