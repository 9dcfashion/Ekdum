import { StatusBadge } from "@/components/shared/status-badge";
import { cashCheck } from "@/lib/day-close/summary";
import { formatINR } from "@/lib/money";

/** "Short ₹10" / "Over ₹50" / "Cash matches" for a counted drawer. */
export function cashDifferenceText(differencePaise: number): string {
  if (differencePaise === 0) return "Cash matches";
  return `${differencePaise < 0 ? "Short" : "Over"} ${formatINR(Math.abs(differencePaise))}`;
}

export function CashDifferenceBadge({ expectedPaise, countedPaise }: { expectedPaise: number; countedPaise: number }) {
  const check = cashCheck(expectedPaise, countedPaise);
  const tone = check.status === "short" ? "red" : check.status === "over" ? "amber" : "green";
  return <StatusBadge tone={tone} label={cashDifferenceText(check.differencePaise)} />;
}
