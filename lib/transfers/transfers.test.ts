import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { checkLine, itemsLabel, qtyWithUnit, stockAfter, summariseLines, transferTitle, TRANSFER_STATUS } from "./format";
import { cancelTransferSchema, postTransferSchema, TRANSFER_MAX_LINES } from "./schema";

const kitchen = randomUUID();
const cafe = randomUUID();
const milk = randomUUID();
const bread = randomUUID();

function input(over: Record<string, unknown> = {}) {
  return {
    client_uuid: randomUUID(),
    from_outlet_id: kitchen,
    to_outlet_id: cafe,
    note: "",
    items: [
      { product_id: milk, quantity: "4" },
      { product_id: bread, quantity: 2.5 },
    ],
    ...over,
  };
}

function issues(result: { success: boolean; error?: { issues: Array<{ path: PropertyKey[]; message: string }> } }) {
  return Object.fromEntries((result.error?.issues ?? []).map((i) => [i.path.join("."), i.message]));
}

describe("postTransferSchema", () => {
  it("accepts a transfer and normalises quantities and the note", () => {
    const r = postTransferSchema.safeParse(input({ note: "  Morning dispatch " }));
    expect(r.success).toBe(true);
    expect(r.data?.note).toBe("Morning dispatch");
    expect(r.data?.items).toEqual([
      { product_id: milk, quantity: "4" },
      { product_id: bread, quantity: "2.5" },
    ]);
    expect(postTransferSchema.parse(input()).note).toBeNull();
  });

  it("needs two different outlets", () => {
    expect(issues(postTransferSchema.safeParse(input({ to_outlet_id: kitchen })))).toEqual({
      to_outlet_id: "Pick a different outlet to send to",
    });
    expect(issues(postTransferSchema.safeParse(input({ from_outlet_id: "" })))).toHaveProperty("from_outlet_id");
  });

  it("needs at least one line and at most the database limit", () => {
    expect(issues(postTransferSchema.safeParse(input({ items: [] })))).toEqual({ items: "Add at least one item to move" });
    const many = Array.from({ length: TRANSFER_MAX_LINES + 1 }, () => ({ product_id: randomUUID(), quantity: "1" }));
    expect(issues(postTransferSchema.safeParse(input({ items: many })))).toHaveProperty("items");
  });

  it("refuses bad quantities and the same product twice", () => {
    for (const quantity of ["0", "-1", "1.2345", "abc", "", "1000000000"]) {
      const r = postTransferSchema.safeParse(input({ items: [{ product_id: milk, quantity }] }));
      expect(r.success, quantity).toBe(false);
      expect(issues(r)).toHaveProperty("items.0.quantity");
    }
    expect(postTransferSchema.safeParse(input({ items: [{ product_id: milk, quantity: "999999999.999" }] })).success).toBe(true);
    const twice = postTransferSchema.safeParse(
      input({ items: [{ product_id: milk, quantity: "1" }, { product_id: milk, quantity: "2" }] }),
    );
    expect(issues(twice)).toEqual({ "items.1.product_id": "This item is already in the list" });
  });

  it("caps the note at 300 letters", () => {
    expect(postTransferSchema.safeParse(input({ note: "x".repeat(301) })).success).toBe(false);
  });
});

describe("cancelTransferSchema", () => {
  it("needs a short reason", () => {
    expect(cancelTransferSchema.safeParse({ id: randomUUID(), reason: " ab " }).success).toBe(false);
    expect(cancelTransferSchema.safeParse({ id: randomUUID(), reason: "x".repeat(201) }).success).toBe(false);
    expect(cancelTransferSchema.parse({ id: kitchen, reason: "  Sent twice " }).reason).toBe("Sent twice");
  });
});

describe("format", () => {
  it("names and counts", () => {
    expect(transferTitle(12)).toBe("Transfer #12");
    expect(itemsLabel(1)).toBe("1 item");
    expect(itemsLabel(3)).toBe("3 items");
    expect(qtyWithUnit("2.500", "KGS")).toBe("2.5 KGS");
    expect(TRANSFER_STATUS.posted.label).toBe("Done");
  });

  it("summarises lines in line order", () => {
    const lines = [
      { line_no: 2, product_name: "Bread", quantity: "2.500", unit_code: "PCS" },
      { line_no: 1, product_name: "Milk", quantity: "4.000", unit_code: "LTR" },
      { line_no: 3, product_name: "Jam", quantity: "1", unit_code: "PCS" },
      { line_no: 4, product_name: "Eggs", quantity: "12", unit_code: "NOS" },
    ];
    expect(summariseLines(lines)).toBe("Milk 4 LTR, Bread 2.5 PCS and 2 more");
    expect(summariseLines(lines.slice(0, 2))).toBe("Milk 4 LTR, Bread 2.5 PCS");
    expect(summariseLines([])).toBe("");
  });

  it("works out the stock left at the source with decimals", () => {
    expect(stockAfter("10", "4")).toBe("6");
    expect(stockAfter("0.3", "0.1")).toBe("0.2");
    expect(stockAfter("1", "")).toBeNull();
    expect(stockAfter("1", "abc")).toBeNull();
  });

  it("warns when a line takes more than the source has", () => {
    const base = { stock: "3", unit: "PCS" };
    expect(checkLine({ ...base, quantity: "3", allowNegative: false })).toBeNull();
    expect(checkLine({ ...base, quantity: "", allowNegative: false })).toBeNull();
    expect(checkLine({ ...base, stock: null, quantity: "9", allowNegative: false })).toBeNull();
    expect(checkLine({ ...base, quantity: "5", allowNegative: false })).toEqual({ kind: "short", text: "Only 3 PCS there" });
    expect(checkLine({ ...base, quantity: "5", allowNegative: true })).toEqual({
      kind: "below_zero",
      text: "Stock there will go below zero (-2 PCS)",
    });
  });
});
