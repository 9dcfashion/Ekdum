import { describe, expect, it } from "vitest";
import { publicMenuPath, tableMenuPath } from "./links";
import { QR_TOKEN_PATTERN, newQrToken } from "./token";

describe("table QR tokens", () => {
  it("are 64 hex characters, like public.random_token()", () => {
    const token = newQrToken();
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(QR_TOKEN_PATTERN.test(token)).toBe(true);
  });

  it("are different every time", () => {
    const tokens = new Set(Array.from({ length: 50 }, () => newQrToken()));
    expect(tokens.size).toBe(50);
  });
});

describe("menu links", () => {
  it("point at the public menu, with the table token for a table", () => {
    expect(publicMenuPath("brew-and-bun")).toBe("/m/brew-and-bun");
    expect(tableMenuPath("brew-and-bun", "ab12")).toBe("/m/brew-and-bun?t=ab12");
  });
});
