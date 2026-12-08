import { describe, expect, it } from "vitest";
import { hasTableParam, isMenuSlug, isTableToken, paramString, tableTokenParam } from "./validate";

const TOKEN = "a".repeat(32) + "0123456789abcdef".repeat(2);

describe("menu slug", () => {
  it("accepts what an outlet slug can be", () => {
    expect(isMenuSlug("brew-and-bun")).toBe(true);
    expect(isMenuSlug("abc")).toBe(true);
    expect(isMenuSlug("a".repeat(60))).toBe(true);
  });

  it("rejects junk before any query", () => {
    expect(isMenuSlug("ab")).toBe(false);
    expect(isMenuSlug("a".repeat(61))).toBe(false);
    expect(isMenuSlug("Brew-And-Bun")).toBe(false);
    expect(isMenuSlug("brew_and_bun")).toBe(false);
    expect(isMenuSlug("brew and bun")).toBe(false);
    expect(isMenuSlug("brew%20bun")).toBe(false);
    expect(isMenuSlug("../etc")).toBe(false);
    expect(isMenuSlug(undefined)).toBe(false);
    expect(isMenuSlug(42)).toBe(false);
  });
});

describe("table token", () => {
  it("accepts 64 lowercase hex characters only", () => {
    expect(TOKEN).toHaveLength(64);
    expect(isTableToken(TOKEN)).toBe(true);
    expect(isTableToken(TOKEN.toUpperCase())).toBe(false);
    expect(isTableToken(TOKEN.slice(1))).toBe(false);
    expect(isTableToken(`${TOKEN}0`)).toBe(false);
    expect(isTableToken(`${TOKEN.slice(1)}g`)).toBe(false);
    expect(isTableToken(null)).toBe(false);
  });

  it("reads ?t= as none, invalid or a token, without changing it", () => {
    expect(tableTokenParam(null)).toEqual({ kind: "none" });
    expect(tableTokenParam(undefined)).toEqual({ kind: "none" });
    expect(tableTokenParam("")).toEqual({ kind: "none" });
    expect(tableTokenParam("abc")).toEqual({ kind: "invalid" });
    expect(tableTokenParam(` ${TOKEN}`)).toEqual({ kind: "invalid" });
    expect(tableTokenParam(TOKEN)).toEqual({ kind: "token", token: TOKEN });
  });

  it("turns a repeated ?t= into something that is never a token", () => {
    expect(paramString(undefined)).toBeNull();
    expect(paramString(TOKEN)).toBe(TOKEN);
    expect(tableTokenParam(paramString([TOKEN, TOKEN]))).toEqual({ kind: "invalid" });
  });

  it("treats any ?t= as a table page (never indexed)", () => {
    expect(hasTableParam(undefined)).toBe(false);
    expect(hasTableParam("")).toBe(true);
    expect(hasTableParam("junk")).toBe(true);
    expect(hasTableParam([TOKEN, TOKEN])).toBe(true);
  });
});
