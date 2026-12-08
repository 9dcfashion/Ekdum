import { z } from "zod";
import { rupeesToPaise } from "@/lib/money";
import { isoDate, optionalText, uuid } from "@/lib/validation/common";
import { isRealDate } from "./summary";

/** The most a cash drawer can hold in this app (same limit as the database: ₹99,99,99,999.99). */
export const MAX_COUNTED_PAISE = 99_99_99_99_999;

/** The cash counted in the drawer, typed in rupees ("12,400" or "12400.50") → paise. */
export const countedCashSchema = z.union([z.string(), z.number()]).transform((value, ctx) => {
  if (typeof value === "string" && value.trim() === "") {
    ctx.addIssue({ code: "custom", message: "Count the cash in the drawer and enter the total" });
    return z.NEVER;
  }
  const paise = rupeesToPaise(value);
  if (paise === null || paise < 0) {
    ctx.addIssue({ code: "custom", message: "Enter the cash as an amount, like 12400 or 12400.50" });
    return z.NEVER;
  }
  if (paise > MAX_COUNTED_PAISE) {
    ctx.addIssue({ code: "custom", message: "That amount is too large" });
    return z.NEVER;
  }
  return paise;
});

/** "Close day & send report". */
export const closeDaySchema = z.object({
  outlet_id: uuid,
  date: isoDate.refine(isRealDate, "Enter a valid date"),
  counted_cash: countedCashSchema,
  note: optionalText(500),
  /**
   * The expected cash the cashier counted against. When it has changed since (another till took
   * cash meanwhile), the close is refused so they can check the count against the new figure.
   */
  expected_cash: z.number().int().nullish(),
});

export type CloseDayInput = z.input<typeof closeDaySchema>;
export type CloseDayData = z.output<typeof closeDaySchema>;
