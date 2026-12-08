/**
 * Taking payment for one bill of an order: the modes a café uses, how much
 * goes on each, the cash change, and the checks the server makes again
 * (payments add up to the bill total exactly; a tab needs a guest).
 * Pure functions only (no React, no network), unit tested.
 */
import { formatINR, paiseToRupees, rupeesToPaise } from "@/lib/money";

/** Payment modes on the settle screen. `credit` is shown as "Tab" (the guest pays later). */
export const SETTLE_MODES = ["cash", "upi", "card", "credit"] as const;
export type SettleMode = (typeof SETTLE_MODES)[number];

/** One mode for the whole bill, or several (split across modes). */
export type PayMethod = SettleMode | "split";

export const SETTLE_MODE_LABELS: Record<SettleMode, string> = {
  cash: "Cash",
  upi: "UPI",
  card: "Card",
  credit: "Tab",
};

/** What the optional reference field asks for, per mode. */
export const REFERENCE_HINTS: Partial<Record<SettleMode, string>> = {
  upi: "UPI reference",
  card: "Last 4 digits or slip number",
};

/** saleInputSchema allows at most 10 payment lines and 100 characters of reference. */
const MAX_REFERENCE = 100;

export interface SettlePayment {
  mode: SettleMode;
  amount_paise: number;
  reference: string | null;
}

/** What the cashier has typed so far. Amounts are rupee strings, as typed. */
export interface PaymentDraft {
  method: PayMethod;
  /** Split only: the amount on each mode. */
  amounts: Record<SettleMode, string>;
  /** Optional reference per mode (UPI reference, card slip). */
  references: Record<SettleMode, string>;
  /** Cash handed over by the guest. Blank = the exact cash amount. */
  tendered: string;
}

const blank = (): Record<SettleMode, string> => ({ cash: "", upi: "", card: "", credit: "" });

export function emptyDraft(method: PayMethod = "cash"): PaymentDraft {
  return { method, amounts: blank(), references: blank(), tendered: "" };
}

/** Rupees for an input field: 12345 → "123.45", 12300 → "123". */
export function rupeesInput(paise: number): string {
  if (!Number.isInteger(paise) || paise <= 0) return "";
  return paiseToRupees(paise).replace(/\.00$/, "");
}

/**
 * Switch to "split across modes", keeping what was chosen: the whole amount
 * starts on the mode that was selected (cash when none), the rest is typed in.
 */
export function startSplit(draft: PaymentDraft, totalPaise: number): PaymentDraft {
  if (draft.method === "split") return draft;
  const amounts = blank();
  amounts[draft.method] = rupeesInput(totalPaise);
  return { ...draft, method: "split", amounts, tendered: "" };
}

/** Choose one mode for the whole bill. The cash received and references are kept. */
export function chooseMethod(draft: PaymentDraft, method: PayMethod, totalPaise: number): PaymentDraft {
  if (method === "split") return startSplit(draft, totalPaise);
  return { ...draft, method, amounts: blank() };
}

/** Split: put whatever is still to collect on `mode` (on top of what it already has). */
export function fillBalance(draft: PaymentDraft, mode: SettleMode, totalPaise: number): PaymentDraft {
  const plan = planPayments(totalPaise, draft, { tabAllowed: true });
  if (draft.method !== "split" || plan.remainingPaise <= 0) return draft;
  const current = rupeesToPaise(draft.amounts[mode].trim() || "0") ?? 0;
  return { ...draft, amounts: { ...draft.amounts, [mode]: rupeesInput(current + plan.remainingPaise) } };
}

export interface PaymentPlan {
  ok: boolean;
  /** Plain-English reason the payment cannot be taken yet. */
  error: string | null;
  /** The payment lines to send (amounts > 0 only). */
  payments: SettlePayment[];
  paidPaise: number;
  /** Positive: still to collect. Negative: more than the bill. */
  remainingPaise: number;
  /** Cash that settles the bill (what is recorded; the change goes back). */
  cashPaise: number;
  changePaise: number;
  shortPaise: number;
}

function reference(draft: PaymentDraft, mode: SettleMode): string | null {
  if (mode === "cash" || mode === "credit") return null;
  const text = draft.references[mode].trim().slice(0, MAX_REFERENCE);
  return text || null;
}

/**
 * Turn the draft into payment lines and say whether they can be taken.
 * `tabAllowed`: the guest's name and mobile are filled in (a tab needs a guest).
 * A ₹0 bill (everything given free) needs no payment at all.
 */
export function planPayments(totalPaise: number, draft: PaymentDraft, opts: { tabAllowed: boolean }): PaymentPlan {
  const total = Number.isInteger(totalPaise) && totalPaise > 0 ? totalPaise : 0;
  const result = (fields: Omit<PaymentPlan, "ok">): PaymentPlan => ({ ok: fields.error === null, ...fields });
  const none = { payments: [], paidPaise: 0, remainingPaise: total, cashPaise: 0, changePaise: 0, shortPaise: 0 };

  if (total === 0) return result({ ...none, error: null });

  let payments: SettlePayment[];
  if (draft.method === "split") {
    const parsed = SETTLE_MODES.map((mode) => {
      const text = draft.amounts[mode].trim();
      return { mode, paise: text === "" ? 0 : rupeesToPaise(text) };
    });
    if (parsed.some((p) => p.paise === null || p.paise < 0)) {
      return result({ ...none, error: "Enter valid amounts" });
    }
    payments = parsed
      .filter((p) => (p.paise ?? 0) > 0)
      .map((p) => ({ mode: p.mode, amount_paise: p.paise ?? 0, reference: reference(draft, p.mode) }));
  } else {
    payments = [{ mode: draft.method, amount_paise: total, reference: reference(draft, draft.method) }];
  }

  const paidPaise = payments.reduce((sum, p) => sum + p.amount_paise, 0);
  const remainingPaise = total - paidPaise;
  const cashPaise = payments.find((p) => p.mode === "cash")?.amount_paise ?? 0;

  // Cash handed over: blank means exactly the cash amount (no change).
  const tenderedText = draft.tendered.trim();
  const tenderedPaise = tenderedText === "" ? cashPaise : rupeesToPaise(tenderedText);
  const tenderedValid = tenderedPaise !== null && tenderedPaise >= 0;
  const changePaise = cashPaise > 0 && tenderedValid ? Math.max(tenderedPaise - cashPaise, 0) : 0;
  const shortPaise = cashPaise > 0 && tenderedValid ? Math.max(cashPaise - tenderedPaise, 0) : 0;
  const base = { payments, paidPaise, remainingPaise, cashPaise, changePaise, shortPaise };

  if (remainingPaise > 0) return result({ ...base, error: `${formatINR(remainingPaise)} still to collect` });
  if (remainingPaise < 0) return result({ ...base, error: `${formatINR(-remainingPaise)} more than the bill` });
  if (payments.some((p) => p.mode === "credit") && !opts.tabAllowed) {
    return result({ ...base, error: "Enter the guest's name and mobile number to put this on a tab" });
  }
  if (cashPaise > 0 && !tenderedValid) return result({ ...base, error: "Enter the cash received" });
  if (shortPaise > 0) return result({ ...base, error: `Cash received is short by ${formatINR(shortPaise)}` });
  return result({ ...base, error: null });
}

/**
 * Quick amounts for "cash received": the exact amount, then the next round
 * figures a guest is likely to hand over (₹50, ₹100, ₹500, ₹2,000 notes).
 */
export function cashSuggestions(totalPaise: number): number[] {
  if (!Number.isInteger(totalPaise) || totalPaise <= 0) return [];
  const up = (step: number) => Math.ceil(totalPaise / step) * step;
  return [...new Set([totalPaise, up(50_00), up(100_00), up(500_00), up(2000_00)])].sort((a, b) => a - b).slice(0, 4);
}

/** "Cash", "UPI ₹200 + Cash ₹212" — for the success screen and toasts. */
export function describePayments(payments: readonly SettlePayment[]): string {
  if (payments.length === 0) return "Nothing to pay";
  if (payments.length === 1) return SETTLE_MODE_LABELS[payments[0].mode];
  return payments.map((p) => `${SETTLE_MODE_LABELS[p.mode]} ${formatINR(p.amount_paise)}`).join(" + ");
}
