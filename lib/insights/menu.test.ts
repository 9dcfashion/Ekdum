import { describe, expect, it } from "vitest";
import {
  INSIGHT_GROUPS,
  chartPoints,
  classLabel,
  costNotice,
  formatMargin,
  formatPerDay,
  formatRupees,
  groupDishes,
  insightsPeriod,
  marginDomain,
  nextStepText,
  perDayDomain,
  priceRaiseHint,
  shortLabel,
  totalPerDay,
} from "./menu";
import type { InsightClass, InsightDish, InsightTotals } from "./types";

function dish(name: string, over: Partial<InsightDish> = {}): InsightDish {
  return {
    product_id: `id-${name}`,
    name,
    food_type: "veg",
    quantity: 10,
    per_day: 1,
    sales_paise: 1000_00,
    avg_price_paise: 100_00,
    cost_per_portion_paise: 30_00,
    cost_source: "recipe",
    margin_percent: 70,
    partly_costed: false,
    missing_prices: false,
    has_recipe: true,
    popular: true,
    high_margin: true,
    class: "star",
    sizes: [],
    ...over,
  };
}

const totals = (over: Partial<InsightTotals> = {}): InsightTotals => ({
  dishes: 3,
  quantity: 30,
  per_day: 1,
  sales_paise: 3000_00,
  costed_sales_paise: 3000_00,
  cost_paise: 900_00,
  margin_percent: 70,
  dishes_with_cost: 3,
  dishes_without_cost: 0,
  dishes_missing_prices: 0,
  ...over,
});

describe("insightsPeriod", () => {
  // 8 Dec 2026, 1 a.m. IST (still 7 Dec in UTC).
  const now = new Date("2026-12-07T19:30:00Z");

  it("defaults to the last 30 IST days ending today", () => {
    expect(insightsPeriod(undefined, now)).toEqual({ preset: "30d", from: "2026-11-09", to: "2026-12-08" });
    expect(insightsPeriod("", now).preset).toBe("30d");
    expect(insightsPeriod("1y", now).preset).toBe("30d");
  });

  it("offers the last 7 and 90 days", () => {
    expect(insightsPeriod("7d", now)).toEqual({ preset: "7d", from: "2026-12-02", to: "2026-12-08" });
    expect(insightsPeriod("90d", now)).toEqual({ preset: "90d", from: "2026-09-10", to: "2026-12-08" });
  });
});

describe("priceRaiseHint", () => {
  it("adds up ₹10 a portion per day", () => {
    expect(priceRaiseHint(12.4)).toBe("₹10 more on 12 a day is ₹120 a day.");
    expect(priceRaiseHint(1)).toBe("₹10 more on 1 a day is ₹10 a day.");
    expect(priceRaiseHint(150)).toBe("₹10 more on 150 a day is ₹1,500 a day.");
  });

  it("talks per week below one a day", () => {
    expect(priceRaiseHint(0.5)).toBe("₹10 more on 4 a week is ₹40 a week.");
  });

  it("says nothing when the dishes hardly sell", () => {
    expect(priceRaiseHint(0)).toBeNull();
    expect(priceRaiseHint(0.05)).toBeNull();
    expect(priceRaiseHint(Number.NaN)).toBeNull();
  });

  it("takes another step", () => {
    expect(priceRaiseHint(3, 5_00)).toBe("₹5 more on 3 a day is ₹15 a day.");
  });
});

describe("nextStepText", () => {
  it("adds the ₹10 sum to the popular, low-profit advice", () => {
    const dishes = [dish("Cappuccino", { per_day: 8.4 }), dish("Masala chai", { per_day: 3.7 })];
    expect(nextStepText("popular_low_profit", dishes)).toBe("Raise the price a little or trim the cost — ₹10 more on 12 a day is ₹120 a day.");
    expect(nextStepText("popular_low_profit", [])).toBe("Raise the price a little or trim the cost.");
  });

  it("gives the deck's next step for the other groups", () => {
    expect(nextStepText("star", [])).toBe("Keep them at the top of the QR menu, with a photo.");
    expect(nextStepText("profitable_slow", [])).toBe("Push with a live offer or a combo.");
    expect(nextStepText("neither", [dish("Soup")])).toBe("Rework the recipe or take it off the menu.");
  });
});

describe("formatting", () => {
  it("formats whole rupees", () => {
    expect(formatRupees(12_00)).toBe("₹12");
    expect(formatRupees(1_23_456_00)).toBe("₹1,23,456");
    expect(formatRupees(149)).toBe("₹1");
  });

  it("formats portions a day", () => {
    expect(formatPerDay(12.4)).toBe("12");
    expect(formatPerDay(2.46)).toBe("2.5");
    expect(formatPerDay(2)).toBe("2");
    expect(formatPerDay(0.33)).toBe("0.3");
    expect(formatPerDay(0.03)).toBe("<0.1");
    expect(formatPerDay(0)).toBe("0");
    expect(formatPerDay(null)).toBe("0");
  });

  it("formats margins", () => {
    expect(formatMargin(78.6)).toBe("78.6%");
    expect(formatMargin(40)).toBe("40%");
    expect(formatMargin(-5)).toBe("-5%");
    expect(formatMargin(null)).toBe("—");
  });

  it("cuts long dish names on the chart", () => {
    expect(shortLabel("Cold coffee")).toBe("Cold coffee");
    expect(shortLabel("Paneer tikka masala with butter naan")).toBe("Paneer tikka masa…");
    expect(shortLabel("Paneer tikka masala with butter naan").length).toBe(18);
  });

  it("labels every group", () => {
    expect(classLabel("star")).toBe("Stars");
    expect(classLabel("unknown")).toBe("No cost yet");
    expect(INSIGHT_GROUPS.map((g) => g.key)).toEqual(["star", "profitable_slow", "popular_low_profit", "neither"]);
    expect(new Set(INSIGHT_GROUPS.map((g) => g.color)).size).toBe(4);
  });
});

describe("groupDishes", () => {
  it("splits dishes by group in the report's order", () => {
    const classes: InsightClass[] = ["star", "popular_low_profit", "star", "unknown", "neither"];
    const dishes = classes.map((c, i) => dish(`D${i}`, { class: c }));
    const g = groupDishes(dishes);
    expect(g.star.map((d) => d.name)).toEqual(["D0", "D2"]);
    expect(g.popular_low_profit.map((d) => d.name)).toEqual(["D1"]);
    expect(g.profitable_slow).toEqual([]);
    expect(g.neither.map((d) => d.name)).toEqual(["D4"]);
    expect(g.unknown.map((d) => d.name)).toEqual(["D3"]);
  });

  it("adds up portions a day", () => {
    expect(totalPerDay([dish("A", { per_day: 2.5 }), dish("B", { per_day: 0.33 })])).toBeCloseTo(2.83);
    expect(totalPerDay([])).toBe(0);
  });
});

describe("costNotice", () => {
  it("explains missing profit figures", () => {
    expect(costNotice({ can_view_cost: true, totals: totals() })).toBeNull();
    expect(costNotice({ can_view_cost: false, totals: totals() })).toBe("no_permission");
    expect(costNotice({ can_view_cost: true, totals: totals({ dishes_with_cost: 0, dishes_without_cost: 3 }) })).toBe("none_costed");
    expect(costNotice({ can_view_cost: true, totals: totals({ dishes_with_cost: 2, dishes_without_cost: 1 }) })).toBe("some_missing");
    expect(costNotice({ can_view_cost: false, totals: totals({ dishes: 0 }) })).toBeNull();
  });
});

describe("chartPoints", () => {
  it("plots dishes with a known margin and names the best sellers", () => {
    const dishes = [
      dish("Cappuccino", { sales_paise: 900_00, per_day: 3, margin_percent: 40, class: "popular_low_profit" }),
      dish("Cold coffee", { sales_paise: 1200_00, per_day: 2.5, margin_percent: 78.6 }),
      dish("Butter toast", { sales_paise: 2000_00, margin_percent: null, class: "unknown" }),
      dish("Water", { sales_paise: 40_00, per_day: 0.1, margin_percent: 60, class: "profitable_slow" }),
    ];
    const points = chartPoints(dishes, 2);
    expect(points.map((p) => [p.name, p.x, p.y, p.class, p.label])).toEqual([
      ["Cappuccino", 3, 40, "popular_low_profit", "Cappuccino"],
      ["Cold coffee", 2.5, 78.6, "star", "Cold coffee"],
      ["Water", 0.1, 60, "profitable_slow", ""],
    ]);
    expect(chartPoints(dishes, 0).every((p) => p.label === "")).toBe(true);
    expect(chartPoints([])).toEqual([]);
  });
});

describe("axis domains", () => {
  it("keeps the margin axis in whole tens, showing 0 % and at most 100 %", () => {
    expect(marginDomain([14.3, 78.6])).toEqual([0, 80]);
    expect(marginDomain([-12, 40])).toEqual([-20, 40]);
    expect(marginDomain([99.5])).toEqual([0, 100]);
    expect(marginDomain([2])).toEqual([0, 10]);
    expect(marginDomain([-30])).toEqual([-30, 10]);
    expect(marginDomain([])).toEqual([0, 100]);
  });

  it("runs the per-day axis a little past the best seller", () => {
    expect(perDayDomain([0.33, 0.07])).toEqual([0, 0.5]);
    expect(perDayDomain([3])).toEqual([0, 4]);
    expect(perDayDomain([12])).toEqual([0, 15]);
    expect(perDayDomain([48])).toEqual([0, 60]);
    expect(perDayDomain([])).toEqual([0, 1]);
  });
});
