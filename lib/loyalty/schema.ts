import { z } from "zod";
import { mobileRequired, requiredText, uuid } from "@/lib/validation/common";

/**
 * Reward points: inputs of the Rewards page, the guest card and the rewards
 * panel. Limits are those of 20261208000700_loyalty.sql.
 */

export const POINTS_PER_100_MIN = 1;
export const POINTS_PER_100_MAX = 1000;
export const EXPIRY_MONTHS_MIN = 1;
export const EXPIRY_MONTHS_MAX = 60;
export const REWARD_POINTS_MAX = 1_000_000;
export const ADJUST_POINTS_MAX = 100_000;
export const REWARD_NAME_MAX = 60;

/** A whole number typed in a form (or sent as a number) between min and max. */
const wholeNumber = (label: string, min: number, max: number) =>
  z.union([z.number(), z.string()]).transform((v, ctx) => {
    const s = String(v).trim().replace(/,/g, "");
    const n = Number(s);
    if (s === "" || !Number.isInteger(n) || n < min || n > max) {
      ctx.addIssue({
        code: "custom",
        message: `${label}: enter a whole number from ${min.toLocaleString("en-IN")} to ${max.toLocaleString("en-IN")}`,
      });
      return z.NEVER;
    }
    return n;
  });

export const programmeSchema = z.object({
  enabled: z.boolean(),
  points_per_100: wholeNumber("Points for every ₹100", POINTS_PER_100_MIN, POINTS_PER_100_MAX),
  expiry_months: wholeNumber("Months", EXPIRY_MONTHS_MIN, EXPIRY_MONTHS_MAX),
});
export type ProgrammeInput = z.input<typeof programmeSchema>;
export type ProgrammeData = z.output<typeof programmeSchema>;

export const rewardSchema = z.object({
  /** Null for a new reward. */
  id: uuid.nullish().transform((v) => v ?? null),
  product_id: z.string().trim().pipe(z.uuid("Pick a dish")),
  name: requiredText("Reward name", REWARD_NAME_MAX),
  points: wholeNumber("Points", 1, REWARD_POINTS_MAX),
  is_active: z.boolean(),
});
export type RewardInput = z.input<typeof rewardSchema>;
export type RewardData = z.output<typeof rewardSchema>;

export const rewardIdSchema = z.object({ id: uuid });

export const rewardActiveSchema = z.object({ id: uuid, is_active: z.boolean() });

export const adjustPointsSchema = z.object({
  customer_id: uuid,
  direction: z.enum(["add", "remove"]),
  points: wholeNumber("Points", 1, ADJUST_POINTS_MAX),
  note: requiredText("Reason", 200).refine((v) => v.length >= 3, "Give a reason (at least 3 letters)"),
});
export type AdjustPointsInput = z.input<typeof adjustPointsSchema>;
export type AdjustPointsData = z.output<typeof adjustPointsSchema>;

/** client_uuid: one per tap of "Give free", so a retried request gives the reward once. */
export const redeemSchema = z.object({ order_id: uuid, reward_id: uuid, client_uuid: uuid.optional() });

export const rewardsPanelSchema = z.object({ order_id: uuid });

export const attachGuestSchema = z.object({ order_id: uuid, phone: mobileRequired });
