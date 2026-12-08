import { describe, expect, it } from "vitest";
import { compareMenuOrder, inMenuOrder, moveLimits, nextSort, planMove } from "./sort";

const rows = [
  { id: "c", name: "Cappuccino", sort: 20 },
  { id: "a", name: "Americano", sort: 10 },
  { id: "l", name: "Latte", sort: 30 },
];

describe("menu order", () => {
  it("sorts by number, then name, then id", () => {
    expect(inMenuOrder(rows).map((r) => r.id)).toEqual(["a", "c", "l"]);
    const tied = [
      { id: "2", name: "tea", sort: 0 },
      { id: "1", name: "Coffee", sort: 0 },
      { id: "0", name: "coffee", sort: 0 },
    ];
    expect(inMenuOrder(tied).map((r) => r.id)).toEqual(["0", "1", "2"]);
    expect(compareMenuOrder(tied[0], tied[0])).toBe(0);
  });

  it("sorts numbers inside names naturally", () => {
    const sizes = [
      { id: "b", name: "Table 10", sort: 0 },
      { id: "a", name: "Table 9", sort: 0 },
    ];
    expect(inMenuOrder(sizes).map((r) => r.name)).toEqual(["Table 9", "Table 10"]);
  });
});

describe("planMove", () => {
  it("swaps with the neighbour and renumbers only what changes", () => {
    expect(planMove(rows, "l", "up")).toEqual([
      { id: "l", sort: 20 },
      { id: "c", sort: 30 },
    ]);
    expect(planMove(rows, "a", "down")).toEqual([
      { id: "c", sort: 10 },
      { id: "a", sort: 20 },
    ]);
  });

  it("does nothing at either end or for an unknown row", () => {
    expect(planMove(rows, "a", "up")).toEqual([]);
    expect(planMove(rows, "l", "down")).toEqual([]);
    expect(planMove(rows, "x", "up")).toEqual([]);
  });

  it("untangles rows that share a number (new rows all start at 0)", () => {
    const fresh = [
      { id: "1", name: "Burger", sort: 0 },
      { id: "2", name: "Fries", sort: 0 },
      { id: "3", name: "Wrap", sort: 0 },
    ];
    expect(planMove(fresh, "3", "up")).toEqual([
      { id: "1", sort: 10 },
      { id: "3", sort: 20 },
      { id: "2", sort: 30 },
    ]);
  });
});

describe("nextSort and moveLimits", () => {
  it("puts a new row after the last one", () => {
    expect(nextSort(rows)).toBe(40);
    expect(nextSort([])).toBe(10);
    expect(nextSort([{ sort: -5 }])).toBe(10);
  });

  it("knows which arrows can be used", () => {
    expect(moveLimits(rows, "a")).toEqual({ up: false, down: true });
    expect(moveLimits(rows, "c")).toEqual({ up: true, down: true });
    expect(moveLimits(rows, "l")).toEqual({ up: true, down: false });
    expect(moveLimits(rows, "x")).toEqual({ up: false, down: false });
    expect(moveLimits([rows[0]], "c")).toEqual({ up: false, down: false });
  });
});
