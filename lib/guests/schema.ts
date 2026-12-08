/**
 * Zod schemas for the guest profile actions (shared by the forms and the
 * Server Actions).
 */
import { z } from "zod";
import { optionalText, uuid } from "@/lib/validation/common";
import { dayMonthToDate, daysInMonth, MONTHS } from "./format";

/** "" (not given) or a whole number in range, from a <select>. */
const pick = (max: number) =>
  z
    .union([z.string(), z.number()])
    .nullish()
    .transform((v, ctx) => {
      if (v === null || v === undefined || v === "") return null;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > max) {
        ctx.addIssue({ code: "custom", message: "Pick from the list" });
        return z.NEVER;
      }
      return n;
    });

/** The year of the date we already have, kept when the day and month change. */
const keepYear = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((v) => {
    const n = Number(v);
    return v !== null && v !== undefined && v !== "" && Number.isInteger(n) && n >= 1900 && n <= 2100 ? n : null;
  });

function checkDayMonth(
  day: number | null,
  month: number | null,
  field: "birthday" | "anniversary",
  ctx: z.RefinementCtx,
): void {
  if (day === null && month === null) return;
  if (day === null) {
    ctx.addIssue({ code: "custom", path: [`${field}_day`], message: "Pick the day too" });
    return;
  }
  if (month === null) {
    ctx.addIssue({ code: "custom", path: [`${field}_month`], message: "Pick the month too" });
    return;
  }
  if (day > daysInMonth(month)) {
    ctx.addIssue({ code: "custom", path: [`${field}_day`], message: `${MONTHS[month - 1]} has no day ${day}` });
  }
}

export const guestDetailsSchema = z
  .object({
    customer_id: uuid,
    birthday_day: pick(31),
    birthday_month: pick(12),
    birthday_year: keepYear,
    anniversary_day: pick(31),
    anniversary_month: pick(12),
    anniversary_year: keepYear,
    notes: optionalText(1000),
  })
  .superRefine((v, ctx) => {
    checkDayMonth(v.birthday_day, v.birthday_month, "birthday", ctx);
    checkDayMonth(v.anniversary_day, v.anniversary_month, "anniversary", ctx);
  })
  .transform((v) => ({
    customer_id: v.customer_id,
    birthday:
      v.birthday_day !== null && v.birthday_month !== null
        ? dayMonthToDate(v.birthday_day, v.birthday_month, v.birthday_year)
        : null,
    anniversary:
      v.anniversary_day !== null && v.anniversary_month !== null
        ? dayMonthToDate(v.anniversary_day, v.anniversary_month, v.anniversary_year)
        : null,
    notes: v.notes,
  }));

export type GuestDetailsInput = z.input<typeof guestDetailsSchema>;
export type GuestDetailsData = z.output<typeof guestDetailsSchema>;

export const GUEST_CONSENTS = ["whatsapp", "marketing"] as const;
export type GuestConsent = (typeof GUEST_CONSENTS)[number];

export const guestConsentSchema = z.object({
  customer_id: uuid,
  /** whatsapp = "Bills on WhatsApp" (whatsapp_opt_in); marketing = "Offers on WhatsApp" (marketing_opt_in). */
  consent: z.enum(GUEST_CONSENTS),
  on: z.boolean(),
});

export type GuestConsentInput = z.input<typeof guestConsentSchema>;
