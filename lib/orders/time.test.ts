import { describe, expect, it } from "vitest";
import { formatClock, formatElapsed, isLate, minutesSince } from "./time";

const NOW = Date.parse("2026-12-08T15:00:00.000Z"); // 8:30 pm IST

describe("minutesSince", () => {
  it("counts whole minutes and never goes negative", () => {
    expect(minutesSince("2026-12-08T14:50:30.000Z", NOW)).toBe(9);
    expect(minutesSince("2026-12-08T15:00:20.000Z", NOW)).toBe(0);
    expect(minutesSince("2026-12-08T13:00:00.000Z", NOW)).toBe(120);
  });

  it("is null without a time or before the clock has started", () => {
    expect(minutesSince(null, NOW)).toBeNull();
    expect(minutesSince("not a date", NOW)).toBeNull();
    expect(minutesSince("2026-12-08T14:00:00.000Z", 0)).toBeNull();
  });
});

describe("formatElapsed", () => {
  it("reads like a timer", () => {
    expect(formatElapsed(0)).toBe("Just now");
    expect(formatElapsed(7)).toBe("7 min");
    expect(formatElapsed(60)).toBe("1 h");
    expect(formatElapsed(65)).toBe("1 h 05 min");
    expect(formatElapsed(185)).toBe("3 h 05 min");
    expect(formatElapsed(null)).toBe("");
  });
});

describe("formatClock", () => {
  it("shows the IST time of day in lower case", () => {
    expect(formatClock("2026-12-08T15:01:00.000Z")).toBe("8:31 pm");
    expect(formatClock("2026-12-08T03:35:00.000Z")).toBe("9:05 am");
    expect(formatClock(null)).toBe("");
    expect(formatClock("nope")).toBe("");
  });
});

describe("isLate", () => {
  it("turns late at the alert time", () => {
    expect(isLate(9, 10)).toBe(false);
    expect(isLate(10, 10)).toBe(true);
    expect(isLate(null, 10)).toBe(false);
  });
});
