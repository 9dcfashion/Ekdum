import { describe, expect, it } from "vitest";
import {
  dayMonthLabel,
  dayMonthToDate,
  daysAgoLabel,
  daysBetween,
  daysInMonth,
  formatRupeesShort,
  inDaysLabel,
  initials,
  maskPhone,
  usualLabel,
  weekdaysLabel,
} from "./format";
import { GUEST_SEGMENTS, offerHref, parseSegment, segmentChipLabel, toSegmentCounts } from "./segments";
import { parseGuestListPage, parseGuestStats } from "./types";

describe("guest formatting", () => {
  it("masks phone numbers", () => {
    expect(maskPhone("+919829012345")).toBe("98290 •••••");
    expect(maskPhone("98290 12345")).toBe("98290 •••••");
    expect(maskPhone(null)).toBe("");
    expect(maskPhone("1234")).toBe("•••••");
    expect(maskPhone("+44 7700 900123")).toBe("4477009•••••");
  });

  it("rounds tile amounts to whole rupees", () => {
    expect(formatRupeesShort(682000)).toBe("₹6,820");
    expect(formatRupeesShort(12345678)).toBe("₹1,23,457");
    expect(formatRupeesShort(0)).toBe("₹0");
  });

  it("makes initials", () => {
    expect(initials("Rohan Sharma")).toBe("RS");
    expect(initials("  rohan  kumar sharma ")).toBe("RS");
    expect(initials("Kavya")).toBe("KA");
    expect(initials("")).toBe("?");
  });

  it("says how long ago and how soon", () => {
    expect(daysAgoLabel(null)).toBe("No visits yet");
    expect(daysAgoLabel(0)).toBe("Today");
    expect(daysAgoLabel(1)).toBe("Yesterday");
    expect(daysAgoLabel(21)).toBe("21 days ago");
    expect(daysAgoLabel(95)).toBe("3 months ago");
    expect(daysAgoLabel(400)).toBe("Over a year ago");
    expect(daysAgoLabel(800)).toBe("Over 2 years ago");
    expect(inDaysLabel(0)).toBe("Today");
    expect(inDaysLabel(1)).toBe("Tomorrow");
    expect(inDaysLabel(5)).toBe("In 5 days");
    expect(daysBetween("2026-12-30", "2027-01-02")).toBe(3);
    expect(daysBetween("2026-12-08", "2026-11-08")).toBe(-30);
  });

  it("describes the usual day and time", () => {
    expect(weekdaysLabel([5])).toBe("Friday");
    expect(weekdaysLabel([5, 6])).toBe("Fri & Sat");
    expect(weekdaysLabel([0, 9])).toBe("");
    expect(usualLabel([5, 6], "evening")).toBe("Fri & Sat evening");
    expect(usualLabel([1], null)).toBe("Monday");
    expect(usualLabel([], "morning")).toBe("In the morning");
    expect(usualLabel([], "brunch")).toBeNull();
  });

  it("stores a day and month, keeping a known year", () => {
    expect(dayMonthLabel("2000-12-12")).toBe("12 December");
    expect(dayMonthLabel("1990-01-05")).toBe("5 January");
    expect(dayMonthLabel(null)).toBe("");
    expect(daysInMonth(2)).toBe(29);
    expect(daysInMonth(2, 2027)).toBe(28);
    expect(daysInMonth(4)).toBe(30);
    expect(dayMonthToDate(12, 12)).toBe("2000-12-12");
    expect(dayMonthToDate(12, 12, 1990)).toBe("1990-12-12");
    // 29 February does not exist in 1990: fall back to the leap year 2000.
    expect(dayMonthToDate(29, 2, 1990)).toBe("2000-02-29");
  });
});

describe("guest segments", () => {
  it("parses keys and counts", () => {
    expect(GUEST_SEGMENTS).toHaveLength(6);
    expect(parseSegment("regulars")).toBe("regulars");
    expect(parseSegment("vip")).toBe("all");
    expect(parseSegment(undefined)).toBe("all");
    expect(segmentChipLabel("all")).toBe("All");
    expect(segmentChipLabel("slipping_away")).toBe("Slipping away");
    expect(offerHref("slipping_away")).toBe("/app/campaigns/new?segment=slipping_away");
    expect(offerHref("regulars", null)).toBe("/app/campaigns/new?segment=regulars");
    expect(offerHref("regulars", "0b6c3a52-6f7e-4b1e-9a43-2f0d1c9e8a11")).toBe(
      "/app/campaigns/new?segment=regulars&outlet=0b6c3a52-6f7e-4b1e-9a43-2f0d1c9e8a11",
    );
    expect(toSegmentCounts({ all: 9, regulars: "2", junk: 1 })).toEqual({
      slipping_away: 0,
      new_this_month: 0,
      regulars: 2,
      big_spenders: 0,
      birthdays_this_week: 0,
      all: 9,
    });
    expect(toSegmentCounts(null).all).toBe(0);
  });
});

describe("guest RPC parsers", () => {
  it("reads guest_stats", () => {
    const s = parseGuestStats({
      customer_id: "c1",
      as_of: "2026-12-08",
      visits: 3,
      spend_paise: 123400,
      avg_bill_paise: 41133,
      first_visit: "2026-10-27",
      last_visit: "2026-11-03",
      days_since_last_visit: 35,
      visits_last_60_days: 3,
      spend_last_30_days_paise: 0,
      favourites: [{ product_id: "p1", name: "Coffee", quantity: "4.000" }, { product_id: null, quantity: 1 }],
      usual_weekdays: [5, 9],
      usual_time_band: "evening",
      outlets: [{ outlet_id: "o1", name: "Main", visits: 2, last_visit: "2026-11-03" }],
      segments: ["slipping_away", "all", "nope", "birthdays_this_week"],
      next_birthday: "2026-12-11",
      next_anniversary: null,
    });
    expect(s.favourites).toEqual([
      { product_id: "p1", name: "Coffee", quantity: 4 },
      { product_id: null, name: "Item", quantity: 1 },
    ]);
    expect(s.usual_weekdays).toEqual([5]);
    expect(s.segments).toEqual(["slipping_away", "birthdays_this_week"]);
    expect(s.days_since_last_visit).toBe(35);
    expect(parseGuestStats({ days_since_last_visit: null }).days_since_last_visit).toBeNull();
    expect(parseGuestStats(null).favourites).toEqual([]);
  });

  it("reads guest_list", () => {
    const page = parseGuestListPage({
      total: 2,
      rows: [{ customer_id: "c1", name: "Rohan", phone: "+919829012345", visits: 3, spend_paise: 100, whatsapp_opt_in: true }],
    });
    expect(page.total).toBe(2);
    expect(page.rows[0]).toMatchObject({ name: "Rohan", visits: 3, whatsapp_opt_in: true, marketing_opt_in: false, last_visit: null });
    expect(parseGuestListPage(undefined)).toEqual({ total: 0, rows: [] });
  });
});
