import { describe, expect, it } from "vitest";
import {
  busiestHour,
  chartHours,
  compareWithLastWeek,
  hourLabel,
  hourRangeLabel,
  istTime,
  minutesLabel,
  parseDashboardDate,
  plural,
  shareOf,
  weekdayName,
  type HourPoint,
} from "./restaurant-dashboard";

const hours = (values: Record<number, [number, number?]>): HourPoint[] =>
  Array.from({ length: 24 }, (_, hour) => ({
    hour,
    total_paise: values[hour]?.[0] ?? 0,
    bill_count: values[hour]?.[0] ? 1 : 0,
    last_week_paise: values[hour]?.[1] ?? 0,
  }));

describe("labels", () => {
  it("names weekdays and hours in plain words", () => {
    expect(weekdayName("2026-12-08")).toBe("Tuesday");
    expect(weekdayName("2026-12-13")).toBe("Sunday");
    expect([0, 9, 11, 12, 15, 23].map(hourLabel)).toEqual(["12 am", "9 am", "11 am", "12 pm", "3 pm", "11 pm"]);
    expect(hourRangeLabel(23)).toBe("11 pm – 12 am");
    expect(plural(1, "bill")).toBe("1 bill");
    expect(plural(3, "bill")).toBe("3 bills");
    expect(plural(2, "dish", "dishes")).toBe("2 dishes");
  });

  it("formats kitchen minutes", () => {
    expect(minutesLabel(null)).toBe("–");
    expect(minutesLabel(8)).toBe("8 min");
    expect(minutesLabel(8.46)).toBe("8.5 min");
    expect(minutesLabel(60)).toBe("1 h");
    expect(minutesLabel(65.2)).toBe("1 h 5 min");
  });

  it("shows times of day in IST", () => {
    expect(istTime("2026-12-08T10:15:00Z")).toBe("3:45 pm");
    expect(istTime("2026-12-07T19:00:00Z")).toBe("12:30 am");
    expect(istTime(null)).toBe("");
    expect(istTime("not a date")).toBe("");
  });

  it("works out shares safely", () => {
    expect(shareOf(25, 100)).toBe(0.25);
    expect(shareOf(5, 0)).toBe(0);
    expect(shareOf(150, 100)).toBe(1);
  });
});

describe("compareWithLastWeek", () => {
  const base = {
    sales: { total_paise: 12000, bill_count: 4, average_paise: 3000, discount_paise: 0, cancelled_count: 0 },
    last_week: { date: "2026-12-01", total_paise: 20000, bill_count: 5, same_time_paise: 10000, same_time_bill_count: 3 },
  };

  it("compares today with the same time of day last week", () => {
    expect(compareWithLastWeek({ ...base, is_today: true })).toEqual({
      label: "this time last Tuesday", basePaise: 10000, deltaPaise: 2000, percent: 20, direction: "up",
    });
  });

  it("compares a past day with the whole of last week's day", () => {
    expect(compareWithLastWeek({ ...base, is_today: false })).toEqual({
      label: "last Tuesday", basePaise: 20000, deltaPaise: -8000, percent: -40, direction: "down",
    });
  });

  it("has no percentage when last week had no sales", () => {
    const empty = { ...base.last_week, total_paise: 0, same_time_paise: 0 };
    expect(compareWithLastWeek({ ...base, is_today: true, last_week: empty })).toMatchObject({ percent: null, direction: "none" });
    expect(compareWithLastWeek({ is_today: true, last_week: empty, sales: { ...base.sales, total_paise: 0 } })).toMatchObject({
      percent: null, direction: "same",
    });
  });
});

describe("chartHours", () => {
  it("is empty on a day without sales", () => {
    expect(chartHours(hours({}))).toEqual([]);
  });

  it("spans the first to the last hour with sales on either day, up to now", () => {
    const out = chartHours(hours({ 9: [100], 14: [0, 300] }), { nowHour: 16 });
    expect(out.map((p) => p.hour)).toEqual([9, 10, 11, 12, 13, 14, 15, 16]);
    expect(out[0]).toEqual({ hour: 9, total_paise: 100, bill_count: 1, last_week_paise: 0 });
    expect(out[5].last_week_paise).toBe(300);
  });

  it("is at least six hours wide, staying inside the day", () => {
    expect(chartHours(hours({ 10: [100] })).map((p) => p.hour)).toEqual([10, 11, 12, 13, 14, 15]);
    expect(chartHours(hours({ 23: [100] })).map((p) => p.hour)).toEqual([18, 19, 20, 21, 22, 23]);
  });

  it("finds the busiest hour", () => {
    expect(busiestHour(hours({ 9: [100], 13: [900], 18: [400] }))?.hour).toBe(13);
    expect(busiestHour(hours({}))).toBeNull();
  });
});

describe("parseDashboardDate", () => {
  it("accepts a real past date and falls back to today otherwise", () => {
    expect(parseDashboardDate("2026-12-01", "2026-12-08")).toBe("2026-12-01");
    expect(parseDashboardDate(null, "2026-12-08")).toBe("2026-12-08");
    expect(parseDashboardDate("2026-12-09", "2026-12-08")).toBe("2026-12-08");
    expect(parseDashboardDate("2026-02-30", "2026-12-08")).toBe("2026-12-08");
    expect(parseDashboardDate("yesterday", "2026-12-08")).toBe("2026-12-08");
  });
});
