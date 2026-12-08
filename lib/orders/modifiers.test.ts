import { describe, expect, it } from "vitest";
import type { MenuModifierGroup } from "@/lib/restaurant/types";
import {
  defaultSelection,
  dishGroups,
  groupFull,
  groupRule,
  isSingleChoice,
  orderedSelection,
  selectionPrice,
  toggleModifier,
  validateSelection,
} from "./modifiers";

const milk: MenuModifierGroup = {
  id: "g-milk",
  name: "Milk",
  min_select: 1,
  max_select: 1,
  modifiers: [
    { id: "m-reg", name: "Regular", price_paise: 0 },
    { id: "m-oat", name: "Oat", price_paise: 4000 },
  ],
};
const extras: MenuModifierGroup = {
  id: "g-extra",
  name: "Extras",
  min_select: 0,
  max_select: 2,
  modifiers: [
    { id: "m-shot", name: "Extra shot", price_paise: 3000 },
    { id: "m-cream", name: "Cream", price_paise: 2000 },
    { id: "m-syrup", name: "Syrup", price_paise: 2500 },
  ],
};
const sauces: MenuModifierGroup = {
  id: "g-sauce",
  name: "Sauces",
  min_select: 2,
  max_select: null,
  modifiers: [
    { id: "s1", name: "Mint", price_paise: 0 },
    { id: "s2", name: "Tamarind", price_paise: 0 },
    { id: "s3", name: "Chilli", price_paise: 0 },
  ],
};
const optionalOne: MenuModifierGroup = { ...milk, id: "g-opt", name: "Sugar", min_select: 0 };

describe("rules", () => {
  it("describes each group in plain words", () => {
    expect(groupRule(milk)).toBe("Choose 1");
    expect(groupRule(extras)).toBe("Optional, up to 2");
    expect(groupRule(sauces)).toBe("Choose at least 2");
    expect(groupRule(optionalOne)).toBe("Optional, choose 1");
    expect(groupRule({ min_select: 1, max_select: 3 })).toBe("Choose 1 to 3");
    expect(groupRule({ min_select: 0, max_select: null })).toBe("Optional");
    expect(isSingleChoice(milk)).toBe(true);
    expect(isSingleChoice(extras)).toBe(false);
  });

  it("finds a dish's groups in its own order and skips unknown ones", () => {
    expect(dishGroups({ modifier_group_ids: ["g-extra", "gone", "g-milk"] }, [milk, extras]).map((g) => g.id)).toEqual(["g-extra", "g-milk"]);
  });
});

describe("toggleModifier", () => {
  it("swaps the choice in a pick-one group and keeps a required one picked", () => {
    let sel = toggleModifier(milk, ["m-shot"], "m-reg");
    expect(sel).toEqual(["m-shot", "m-reg"]);
    sel = toggleModifier(milk, sel, "m-oat");
    expect(sel).toEqual(["m-shot", "m-oat"]);
    expect(toggleModifier(milk, sel, "m-oat")).toEqual(["m-shot", "m-oat"]);
    expect(toggleModifier(optionalOne, ["m-oat"], "m-oat")).toEqual([]);
  });

  it("toggles in a multi group and stops at the maximum", () => {
    let sel = toggleModifier(extras, [], "m-shot");
    sel = toggleModifier(extras, sel, "m-cream");
    expect(groupFull(extras, sel)).toBe(true);
    expect(toggleModifier(extras, sel, "m-syrup")).toEqual(["m-shot", "m-cream"]);
    expect(toggleModifier(extras, sel, "m-shot")).toEqual(["m-cream"]);
    expect(groupFull(sauces, ["s1", "s2", "s3"])).toBe(false);
  });

  it("ignores add-ons from another group", () => {
    expect(toggleModifier(extras, ["m-reg"], "m-reg")).toEqual(["m-reg"]);
  });
});

describe("validateSelection", () => {
  it("needs the minimum of every group and respects the maximum", () => {
    const empty = validateSelection([milk, extras, sauces], []);
    expect(empty.valid).toBe(false);
    expect(empty.errors).toEqual({ "g-milk": "Choose milk", "g-sauce": "Choose at least 2 from Sauces" });
    expect(empty.first).toBe("Choose milk");

    expect(validateSelection([milk, extras, sauces], ["m-oat", "s1", "s3"]).valid).toBe(true);
    expect(validateSelection([extras], ["m-shot", "m-cream", "m-syrup"]).errors["g-extra"]).toBe("Choose at most 2 from Extras");
  });

  it("refuses add-ons that are no longer offered or picked twice", () => {
    expect(validateSelection([extras], ["m-gone"]).valid).toBe(false);
    expect(validateSelection([extras], ["m-shot", "m-shot"]).valid).toBe(false);
    expect(validateSelection([], []).valid).toBe(true);
  });
});

describe("prices and defaults", () => {
  it("pre-picks the free option of a required pick-one group only", () => {
    expect(defaultSelection([milk, extras, sauces, optionalOne])).toEqual(["m-reg"]);
    const paidOnly = { ...milk, modifiers: [{ id: "x", name: "Oat", price_paise: 4000 }] };
    expect(defaultSelection([paidOnly])).toEqual([]);
  });

  it("adds up the add-ons and orders them as the menu does", () => {
    expect(selectionPrice([milk, extras], ["m-oat", "m-shot"])).toBe(7000);
    expect(selectionPrice([milk], [])).toBe(0);
    expect(orderedSelection([milk, extras], ["m-cream", "m-oat", "m-shot"])).toEqual(["m-oat", "m-shot", "m-cream"]);
  });
});
