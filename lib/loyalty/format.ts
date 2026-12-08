/**
 * Plain-language helpers for reward points. Pure: used by server and client
 * components and unit tested.
 */
import type { LedgerKind } from "./types";

type Tone = "green" | "amber" | "red" | "blue" | "indigo" | "gray";

/** 1000 → "1,000"; 123456 → "1,23,456". */
export function formatPoints(points: number): string {
  const n = Number.isFinite(points) ? Math.trunc(points) : 0;
  return n.toLocaleString("en-IN");
}

/** 1 → "1 point"; 1000 → "1,000 points". */
export function pointsLabel(points: number): string {
  return `${formatPoints(points)} ${Math.abs(points) === 1 ? "point" : "points"}`;
}

/** +82 / −500, for the points history. */
export function deltaLabel(delta: number): string {
  if (delta > 0) return `+${formatPoints(delta)}`;
  if (delta < 0) return `−${formatPoints(-delta)}`;
  return "0";
}

/** Whole rupees for plain sentences: 400000 → "₹4,000". */
export function rupeesLabel(paise: number): string {
  const rupees = Math.round((Number.isFinite(paise) ? paise : 0) / 100);
  return `₹${rupees.toLocaleString("en-IN")}`;
}

/** Points a bill earns, exactly as the database works it out. */
export function pointsForBill(totalPaise: number, pointsPer100: number): number {
  if (!(totalPaise > 0) || !(pointsPer100 > 0)) return 0;
  return Math.floor((totalPaise * pointsPer100) / 10000);
}

/** About how much a guest spends to earn this many points (paise). */
export function spendForPoints(points: number, pointsPer100: number): number {
  if (!(points > 0) || !(pointsPer100 > 0)) return 0;
  return Math.ceil((points * 10000) / pointsPer100);
}

/** "A guest who spends ₹4,000 earns 800 points." */
export function earnExample(pointsPer100: number, spendPaise = 4000_00): string {
  return `A guest who spends ${rupeesLabel(spendPaise)} earns ${pointsLabel(pointsForBill(spendPaise, pointsPer100))}.`;
}

/** "Points expire if a guest doesn't visit for 12 months." */
export function expiryRule(months: number): string {
  return `Points expire if a guest doesn't visit for ${months === 1 ? "1 month" : `${months} months`}.`;
}

/** "Free Brownie" → "Brownie", so sentences read "a free Brownie". */
export function dishLabel(name: string): string {
  return name.trim().replace(/^free\s+/i, "");
}

/** A dish or one of its sizes as one name: "Cold Coffee (Large)". */
export function productLabel(name: string, variantLabel: string | null | undefined): string {
  return variantLabel ? `${name} (${variantLabel})` : name;
}

/**
 * What the guest's points get them right now, in one short line:
 * "That's a free Brownie" / "200 more for a free Brownie" / "".
 */
export function rewardLine(
  points: number,
  rewards: ReadonlyArray<{ name: string; points: number; available?: boolean }>,
): string {
  const usable = rewards.filter((r) => r.available !== false);
  const best = usable.filter((r) => r.points <= points).sort((a, b) => b.points - a.points)[0];
  if (best) return `That's a free ${dishLabel(best.name)}`;
  const next = usable.filter((r) => r.points > points).sort((a, b) => a.points - b.points)[0];
  if (next) return `${formatPoints(next.points - points)} more for a free ${dishLabel(next.name)}`;
  return "";
}

export const KIND_INFO: Record<LedgerKind, { label: string; tone: Tone }> = {
  earn: { label: "Earned", tone: "green" },
  redeem: { label: "Reward", tone: "indigo" },
  refund: { label: "Points back", tone: "blue" },
  reverse: { label: "Bill cancelled", tone: "red" },
  adjust: { label: "Changed by hand", tone: "amber" },
  expire: { label: "Expired", tone: "gray" },
};
