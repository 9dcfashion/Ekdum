import { describe, expect, it } from "vitest";
import {
  deltaLabel,
  dishLabel,
  earnExample,
  expiryRule,
  formatPoints,
  pointsForBill,
  pointsLabel,
  productLabel,
  rewardLine,
  spendForPoints,
} from "./format";
import { adjustPointsSchema, programmeSchema, redeemSchema, rewardSchema } from "./schema";
import { parseBalance, parseOverview, parseRedeemResult } from "./types";

describe("reward points wording", () => {
  it("formats points the Indian way", () => {
    expect(formatPoints(1000)).toBe("1,000");
    expect(formatPoints(123456)).toBe("1,23,456");
    expect(pointsLabel(1)).toBe("1 point");
    expect(pointsLabel(1000)).toBe("1,000 points");
    expect(deltaLabel(82)).toBe("+82");
    expect(deltaLabel(-1500)).toBe("−1,500");
  });

  it("works out points like the database", () => {
    expect(pointsForBill(412_00, 20)).toBe(82);
    expect(pointsForBill(206_00, 20)).toBe(41);
    expect(pointsForBill(0, 20)).toBe(0);
    expect(spendForPoints(500, 20)).toBe(2500_00);
    expect(spendForPoints(82, 20)).toBe(410_00);
    expect(earnExample(20)).toBe("A guest who spends ₹4,000 earns 800 points.");
    expect(earnExample(1, 100_00)).toBe("A guest who spends ₹100 earns 1 point.");
    expect(expiryRule(12)).toBe("Points expire if a guest doesn't visit for 12 months.");
    expect(expiryRule(1)).toBe("Points expire if a guest doesn't visit for 1 month.");
  });

  it("names the reward the points get", () => {
    const rewards = [
      { name: "Free Brownie", points: 500 },
      { name: "Cold Coffee (Large)", points: 1000 },
      { name: "Cake", points: 300, available: false },
    ];
    expect(rewardLine(1000, rewards)).toBe("That's a free Cold Coffee (Large)");
    expect(rewardLine(600, rewards)).toBe("That's a free Brownie");
    expect(rewardLine(300, rewards)).toBe("200 more for a free Brownie");
    // Below 0 after a cancelled bill: the gap counts from there, like short_by in loyalty_balance.
    expect(rewardLine(-50, rewards)).toBe("550 more for a free Brownie");
    expect(rewardLine(300, [])).toBe("");
    expect(dishLabel("  free brownie ")).toBe("brownie");
    expect(productLabel("Cold Coffee", "Large")).toBe("Cold Coffee (Large)");
    expect(productLabel("Brownie", null)).toBe("Brownie");
  });
});

describe("reward points inputs", () => {
  it("takes whole numbers in range", () => {
    expect(programmeSchema.parse({ enabled: true, points_per_100: "20", expiry_months: 12 })).toEqual({
      enabled: true,
      points_per_100: 20,
      expiry_months: 12,
    });
    expect(programmeSchema.safeParse({ enabled: true, points_per_100: "0", expiry_months: 12 }).success).toBe(false);
    expect(programmeSchema.safeParse({ enabled: true, points_per_100: "2.5", expiry_months: 12 }).success).toBe(false);
    expect(programmeSchema.safeParse({ enabled: true, points_per_100: 20, expiry_months: 61 }).success).toBe(false);
    expect(
      rewardSchema.parse({ product_id: "6f1d3c1e-58a4-4a39-9a51-6a7d6a0f7e11", name: " Brownie ", points: "1,000", is_active: true }),
    ).toEqual({ id: null, product_id: "6f1d3c1e-58a4-4a39-9a51-6a7d6a0f7e11", name: "Brownie", points: 1000, is_active: true });
    expect(rewardSchema.safeParse({ product_id: "", name: "Brownie", points: 10, is_active: true }).success).toBe(false);
    expect(
      adjustPointsSchema.safeParse({ customer_id: "6f1d3c1e-58a4-4a39-9a51-6a7d6a0f7e11", direction: "add", points: "50", note: "ok" }).success,
    ).toBe(false);
  });
});

describe("parsers", () => {
  it("read the RPC JSON safely", () => {
    const b = parseBalance({
      customer_id: "c1",
      enabled: true,
      points_per_100: 20,
      expiry_months: 12,
      points: 532,
      expired_points: 0,
      last_activity: "2026-12-08T10:00:00+05:30",
      expires_on: "2027-12-08",
      expiring_soon: false,
      earned_total: 532,
      redeemed_total: 0,
      next_reward: null,
      available_rewards: [{ id: "r1", name: "Brownie", points: 500, product_id: "p1", food_type: "egg", available: true, can_afford: true }],
    });
    expect(b.points).toBe(532);
    expect(b.available_rewards[0]).toMatchObject({ name: "Brownie", food_type: "egg", sold_out: false, can_afford: true });
    expect(parseBalance(null)).toMatchObject({ points: 0, enabled: false, points_per_100: 20, available_rewards: [] });
    const o = parseOverview({ members: 2, points_out: "900", last_30_days: { earned: 100, redeemed: 0, rewards_given: -1 }, recent: [{ kind: "odd" }] });
    expect(o).toMatchObject({ members: 2, points_out: 900, last_30_days: { rewards_given: 0 }, top_guests: [] });
    expect(o.recent[0].kind).toBe("adjust");
  });

  it("reads a redeem result, including a retried one", () => {
    expect(parseRedeemResult({ item_id: "i1", bill_no: 2, points: 500, balance: "100", name: "Brownie", duplicate: true })).toEqual({
      item_id: "i1",
      bill_no: 2,
      points: 500,
      balance: 100,
      name: "Brownie",
      duplicate: true,
    });
    expect(parseRedeemResult(null)).toMatchObject({ bill_no: 1, duplicate: false });
  });

  it("takes an optional request id with a redeem", () => {
    const ids = { order_id: "6f1d3c1e-58a4-4a39-9a51-6a7d6a0f7e11", reward_id: "7f1d3c1e-58a4-4a39-9a51-6a7d6a0f7e12" };
    expect(redeemSchema.safeParse(ids).success).toBe(true);
    expect(redeemSchema.safeParse({ ...ids, client_uuid: "8f1d3c1e-58a4-4a39-9a51-6a7d6a0f7e13" }).success).toBe(true);
    expect(redeemSchema.safeParse({ ...ids, client_uuid: "not-a-uuid" }).success).toBe(false);
  });
});
