import { describe, expect, it } from "vitest";
import {
  bulkPreview,
  bulkTableNames,
  cleanPrefix,
  compareTables,
  nameKey,
  nextTableNumber,
  reorder,
  tableLabel,
} from "./names";

describe("bulk table names", () => {
  it("makes T1–T10", () => {
    expect(bulkTableNames("T", 1, 3)).toEqual(["T1", "T2", "T3"]);
    expect(bulkTableNames("T", 11, 2)).toEqual(["T11", "T12"]);
    expect(bulkTableNames("", 1, 2)).toEqual(["1", "2"]);
    expect(bulkTableNames("Table ", 4, 1)).toEqual(["Table 4"]);
    expect(bulkTableNames("  Patio   ", 1, 1)).toEqual(["Patio 1"]);
    expect(bulkTableNames("T", 1, 0)).toEqual([]);
  });

  it("keeps one trailing space in the prefix", () => {
    expect(cleanPrefix("  Table   ")).toBe("Table ");
    expect(cleanPrefix("T")).toBe("T");
  });

  it("previews long lists briefly", () => {
    expect(bulkPreview(["T1", "T2"])).toBe("T1, T2");
    expect(bulkPreview(bulkTableNames("T", 1, 10))).toBe("T1, T2, T3 … T10");
  });

  it("carries on after the highest existing number", () => {
    expect(nextTableNumber([], "T")).toBe(1);
    expect(nextTableNumber(["T1", "T2", "t10", "Patio 3", "T2A"], "T")).toBe(11);
    expect(nextTableNumber(["Table 4", "Table 7"], "Table ")).toBe(8);
    expect(nextTableNumber(["12", "3"], "")).toBe(13);
    expect(nextTableNumber(["T(1)"], "T(")).toBe(1);
  });
});

describe("table helpers", () => {
  it("compares names like the unique index (case and spaces)", () => {
    expect(nameKey(" t1 ")).toBe(nameKey("T1"));
    expect(nameKey("Patio  2")).toBe("patio 2");
  });

  it("labels bare numbers as tables", () => {
    expect(tableLabel("T4")).toBe("Table T4");
    expect(tableLabel("12")).toBe("Table 12");
    expect(tableLabel("Table 4")).toBe("Table 4");
    expect(tableLabel("Patio 2")).toBe("Patio 2");
    expect(tableLabel("Booth A")).toBe("Booth A");
  });

  it("sorts by order, then naturally by name", () => {
    const rows = [
      { sort_order: 10, name: "T10" },
      { sort_order: 10, name: "T2" },
      { sort_order: 0, name: "Bar 1" },
    ];
    expect([...rows].sort(compareTables).map((r) => r.name)).toEqual(["Bar 1", "T2", "T10"]);
  });
});

describe("reorder", () => {
  const rows = [
    { id: "a", sort_order: 10 },
    { id: "b", sort_order: 20 },
    { id: "c", sort_order: 30 },
  ];

  it("swaps with the neighbour and returns only changed rows", () => {
    expect(reorder(rows, "b", "up")).toEqual([
      { id: "b", sort_order: 10 },
      { id: "a", sort_order: 20 },
    ]);
    expect(reorder(rows, "b", "down")).toEqual([
      { id: "c", sort_order: 20 },
      { id: "b", sort_order: 30 },
    ]);
  });

  it("renumbers equal sort orders so moves never get stuck", () => {
    const same = [
      { id: "a", sort_order: 0 },
      { id: "b", sort_order: 0 },
    ];
    expect(reorder(same, "b", "up")).toEqual([
      { id: "b", sort_order: 10 },
      { id: "a", sort_order: 20 },
    ]);
  });

  it("refuses moves past the ends or of unknown ids", () => {
    expect(reorder(rows, "a", "up")).toBeNull();
    expect(reorder(rows, "c", "down")).toBeNull();
    expect(reorder(rows, "x", "up")).toBeNull();
  });
});
