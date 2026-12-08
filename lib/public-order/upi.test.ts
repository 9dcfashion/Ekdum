import { describe, expect, it } from "vitest";
import { upiAmount, upiPayLink } from "./upi";

describe("UPI pay link", () => {
  it("formats rupees with two decimals", () => {
    expect(upiAmount(12345)).toBe("123.45");
    expect(upiAmount(50000)).toBe("500.00");
    expect(upiAmount(5)).toBe("0.05");
    expect(upiAmount(120000000)).toBe("1200000.00");
  });

  it("builds the deep link in the order UPI apps expect", () => {
    expect(upiPayLink({ upiId: "brewbun@okhdfcbank", payeeName: "Brew & Bun", amountPaise: 52_500, orderNo: 41 })).toBe(
      "upi://pay?pa=brewbun@okhdfcbank&pn=Brew%20%26%20Bun&am=525.00&cu=INR&tn=Order%2041",
    );
  });

  it("keeps names short and clean", () => {
    const link = upiPayLink({ upiId: " cafe.name@ybl ", payeeName: "  Chai   Point (Koramangala)  ", amountPaise: 100, orderNo: 7 });
    expect(link).toBe("upi://pay?pa=cafe.name@ybl&pn=Chai%20Point%20%28Koramangala%29&am=1.00&cu=INR&tn=Order%207");
    const long = upiPayLink({ upiId: "cafe@ybl", payeeName: "x".repeat(80), amountPaise: 100, orderNo: 1 })!;
    expect(new URL(long.replace("upi://", "https://x/")).searchParams.get("pn")).toHaveLength(50);
  });

  it("gives no link without a usable UPI ID or an amount", () => {
    expect(upiPayLink({ upiId: null, payeeName: "Cafe", amountPaise: 100, orderNo: 1 })).toBeNull();
    expect(upiPayLink({ upiId: "not a upi id", payeeName: "Cafe", amountPaise: 100, orderNo: 1 })).toBeNull();
    expect(upiPayLink({ upiId: "cafe@ybl", payeeName: "Cafe", amountPaise: 0, orderNo: 1 })).toBeNull();
    expect(upiPayLink({ upiId: "cafe@ybl", payeeName: "Cafe", amountPaise: Number.NaN, orderNo: 1 })).toBeNull();
  });
});
