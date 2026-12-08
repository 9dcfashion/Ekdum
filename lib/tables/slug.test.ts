import { describe, expect, it } from "vitest";
import {
  SLUG_MAX_LENGTH,
  isValidSlug,
  slugCandidates,
  slugDraft,
  slugWithSuffix,
  slugify,
  suggestSlug,
} from "./slug";

describe("slugify", () => {
  it("turns a name into lowercase words joined by hyphens", () => {
    expect(slugify("Brew & Bun")).toBe("brew-and-bun");
    expect(slugify("  The  Chai   Point!! ")).toBe("the-chai-point");
    expect(slugify("Mama's Kitchen")).toBe("mamas-kitchen");
    expect(slugify("Café Déjà Vu")).toBe("cafe-deja-vu");
    expect(slugify("24x7 Momos / Rolls")).toBe("24x7-momos-rolls");
  });

  it("returns an empty string when nothing is left", () => {
    expect(slugify("चाय वाला")).toBe("");
    expect(slugify("--- !!")).toBe("");
  });

  it("cuts long names at a word boundary and never ends in a hyphen", () => {
    const long = "the very long name of a restaurant that keeps going and going forever more";
    const s = slugify(long);
    expect(s.length).toBeLessThanOrEqual(SLUG_MAX_LENGTH);
    expect(s.endsWith("-")).toBe(false);
    expect(isValidSlug(s)).toBe(true);
    expect(long.replace(/ /g, "-").startsWith(s)).toBe(true);
    expect(slugify("abc-defgh", 3)).toBe("abc");
    expect(slugify("abcdef", 4)).toBe("abcd");
  });
});

describe("isValidSlug", () => {
  it("matches the database check", () => {
    expect(isValidSlug("brew-and-bun")).toBe(true);
    expect(isValidSlug("a1b")).toBe(true);
    expect(isValidSlug("ab")).toBe(false);
    expect(isValidSlug("a".repeat(61))).toBe(false);
    expect(isValidSlug("a".repeat(60))).toBe(true);
    expect(isValidSlug("Brew")).toBe(false);
    expect(isValidSlug("brew--bun")).toBe(false);
    expect(isValidSlug("-brew")).toBe(false);
    expect(isValidSlug("brew-")).toBe(false);
    expect(isValidSlug("brew_bun")).toBe(false);
    expect(isValidSlug("brew bun")).toBe(false);
  });
});

describe("suggestSlug", () => {
  it("uses the business name alone for a generic outlet name", () => {
    expect(suggestSlug("Brew & Bun", "Main Shop")).toBe("brew-and-bun");
    expect(suggestSlug("Brew & Bun", "Main Outlet")).toBe("brew-and-bun");
    expect(suggestSlug("Brew & Bun", null)).toBe("brew-and-bun");
  });

  it("adds what is special about the outlet", () => {
    expect(suggestSlug("Brew & Bun", "Andheri Branch")).toBe("brew-and-bun-andheri");
    expect(suggestSlug("Brew & Bun", "MG Road Outlet")).toBe("brew-and-bun-mg-road");
    expect(suggestSlug("Brew & Bun", "Outlet 2")).toBe("brew-and-bun-2");
  });

  it("does not repeat words already in the business name", () => {
    expect(suggestSlug("Brew & Bun", "Brew & Bun Fatehpura")).toBe("brew-and-bun-fatehpura");
    expect(suggestSlug("Masala Junction", "Masala Junction")).toBe("masala-junction");
  });

  it("is always a valid address", () => {
    expect(suggestSlug("चाय वाला", "Main Shop")).toBe("menu");
    expect(suggestSlug("AB", null)).toBe("ab-menu");
    const long = suggestSlug("The Extraordinarily Long Name Of This Wonderful Family Restaurant", "Koramangala");
    expect(isValidSlug(long)).toBe(true);
    expect(long.endsWith("-koramangala")).toBe(true);
  });
});

describe("slugWithSuffix and slugCandidates", () => {
  it("adds a number within the length limit", () => {
    expect(slugWithSuffix("brew-and-bun", 2)).toBe("brew-and-bun-2");
    const s = slugWithSuffix("a".repeat(60), 12);
    expect(s.length).toBeLessThanOrEqual(SLUG_MAX_LENGTH);
    expect(isValidSlug(s)).toBe(true);
  });

  it("lists the plain suggestion first, then with the city, then numbered, without duplicates", () => {
    const list = slugCandidates({ businessName: "Brew & Bun", outletName: "Main Shop", city: "Udaipur" }, 3);
    expect(list).toEqual(["brew-and-bun", "brew-and-bun-udaipur", "brew-and-bun-2", "brew-and-bun-3", "brew-and-bun-4"]);
    expect(list.every(isValidSlug)).toBe(true);
    // No city: no duplicate entry.
    expect(slugCandidates({ businessName: "Brew & Bun", outletName: "Andheri" }, 1)).toEqual(["brew-and-bun-andheri", "brew-and-bun-andheri-2"]);
  });
});

describe("slugDraft", () => {
  it("lowercases and turns spaces into hyphens while typing", () => {
    expect(slugDraft("Brew Bun")).toBe("brew-bun");
    expect(slugDraft("BREW")).toBe("brew");
  });
});
