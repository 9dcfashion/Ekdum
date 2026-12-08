import { describe, expect, it } from "vitest";
import { closeDaySchema } from "./schema";

const base = { outlet_id: "3f1c2a4e-8b7d-4c6a-9e5f-1a2b3c4d5e6f", date: "2026-12-08", counted_cash: "12,400", note: "" };

describe("closeDaySchema", () => {
  it("turns the counted rupees into paise and a blank note into null", () => {
    expect(closeDaySchema.parse(base)).toEqual({ ...base, counted_cash: 1240000, note: null });
    expect(closeDaySchema.parse({ ...base, counted_cash: "0" }).counted_cash).toBe(0);
    expect(closeDaySchema.parse({ ...base, expected_cash: -3000 }).expected_cash).toBe(-3000);
    expect(closeDaySchema.safeParse({ ...base, expected_cash: 10.5 }).success).toBe(false);
    expect(closeDaySchema.parse({ ...base, counted_cash: "₹ 580.50", note: "  Milk ₹200 paid from the drawer " })).toMatchObject({
      counted_cash: 58050,
      note: "Milk ₹200 paid from the drawer",
    });
  });

  it("asks for the count, a real amount and a real date", () => {
    const issue = (input: Record<string, unknown>) => closeDaySchema.safeParse({ ...base, ...input }).error?.issues[0]?.message;
    expect(issue({ counted_cash: "" })).toBe("Count the cash in the drawer and enter the total");
    expect(issue({ counted_cash: "abc" })).toMatch(/Enter the cash as an amount/);
    expect(issue({ counted_cash: "-5" })).toMatch(/Enter the cash as an amount/);
    expect(issue({ counted_cash: "1000000000000" })).toBe("That amount is too large");
    expect(issue({ date: "2026-02-30" })).toBe("Enter a valid date");
    expect(issue({ note: "x".repeat(501) })).toBe("Too long");
    expect(issue({ outlet_id: "nope" })).toBeTruthy();
  });
});
