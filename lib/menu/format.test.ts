import { describe, expect, it } from "vitest";
import { addOnPrice, dishCount, menuPrice, nameList, priceRange, rupeesInput, selectionRule } from "./format";

describe("menu prices", () => {
  it("drops the paise on whole-rupee prices, like a menu card", () => {
    expect(menuPrice(12000)).toBe("₹120");
    expect(menuPrice(1_25_000_00)).toBe("₹1,25,000");
    expect(menuPrice(12050)).toBe("₹120.50");
    expect(menuPrice(0)).toBe("₹0");
  });

  it("shows a range across sizes", () => {
    expect(priceRange([15000, 9000, 12000])).toBe("₹90 – ₹150");
    expect(priceRange([9000, 9000])).toBe("₹90");
    expect(priceRange([])).toBe("");
  });

  it("formats add-on prices", () => {
    expect(addOnPrice(4000)).toBe("+₹40");
    expect(addOnPrice(0)).toBe("Free");
  });

  it("turns paise into a form value", () => {
    expect(rupeesInput(12000)).toBe("120");
    expect(rupeesInput(12050)).toBe("120.50");
    expect(rupeesInput(5)).toBe("0.05");
    expect(rupeesInput(null)).toBe("");
  });
});

describe("selectionRule", () => {
  it("says the add-on rule in plain words", () => {
    expect(selectionRule(0, null)).toBe("Optional · any number");
    expect(selectionRule(0, 2)).toBe("Optional · up to 2");
    expect(selectionRule(1, 1)).toBe("Required · pick 1");
    expect(selectionRule(1, null)).toBe("Pick at least 1");
    expect(selectionRule(1, 3)).toBe("Pick 1 to 3");
  });
});

describe("counts and lists", () => {
  it("counts dishes", () => {
    expect(dishCount(0)).toBe("No dishes");
    expect(dishCount(1)).toBe("1 dish");
    expect(dishCount(12)).toBe("12 dishes");
  });

  it("lists names with a tail", () => {
    expect(nameList([])).toBe("");
    expect(nameList(["Latte"])).toBe("Latte");
    expect(nameList(["Latte", "Mocha"])).toBe("Latte and Mocha");
    expect(nameList(["Latte", "Mocha", "Flat white"])).toBe("Latte, Mocha and Flat white");
    expect(nameList(["A", "B", "C", "D", "E"])).toBe("A, B, C and 2 more");
  });
});
