import { isValidUpiId } from "@/lib/gst/validators";

/**
 * "Pay ₹X by UPI" on the guest's order page: a deep link that opens the guest's
 * UPI app (GPay, PhonePe, Paytm, BHIM…) with the restaurant's own UPI ID and the
 * exact amount filled in. No payment gateway: the staff see the money arrive and
 * settle the order (docs/RESTAURANTS.md, out of scope: payment gateway).
 */

/** Paise → rupees with exactly two decimals, no grouping: 12345 → "123.45". */
export function upiAmount(paise: number): string {
  const p = Math.max(Math.round(paise), 0);
  return `${Math.floor(p / 100)}.${String(p % 100).padStart(2, "0")}`;
}

/** Percent-encode a UPI parameter (spaces as %20, which every UPI app reads; "+" is not). */
function encode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * `upi://pay?pa=<upi id>&pn=<business>&am=<rupees.00>&cu=INR&tn=Order%20<no>`, or null when
 * there is no usable UPI ID or nothing to pay. The "@" of the UPI ID stays as it is:
 * some UPI apps do not decode "%40" in `pa`.
 */
export function upiPayLink(args: { upiId: string | null | undefined; payeeName: string; amountPaise: number; orderNo: number }): string | null {
  const upiId = args.upiId?.trim() ?? "";
  if (!isValidUpiId(upiId) || !Number.isFinite(args.amountPaise) || args.amountPaise <= 0) return null;
  const payee = args.payeeName.replace(/\s+/g, " ").trim().slice(0, 50) || "Restaurant";
  return (
    `upi://pay?pa=${encode(upiId).replace(/%40/g, "@")}` +
    `&pn=${encode(payee)}` +
    `&am=${upiAmount(args.amountPaise)}` +
    `&cu=INR` +
    `&tn=${encode(`Order ${args.orderNo}`)}`
  );
}
