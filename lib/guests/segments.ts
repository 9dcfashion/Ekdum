/**
 * Guest groups ("segments"), as defined once in SQL (supabase/migrations/
 * 20261208000400_guests.sql, guest_segment_match). Pure: safe for client and
 * server. Other modules (offers, rewards, dashboard) import the keys and labels
 * from here so every screen names a group the same way.
 */

export const GUEST_SEGMENTS = [
  "slipping_away",
  "new_this_month",
  "regulars",
  "big_spenders",
  "birthdays_this_week",
  "all",
] as const;

export type GuestSegment = (typeof GUEST_SEGMENTS)[number];

export type SegmentCounts = Record<GuestSegment, number>;

export interface SegmentInfo {
  /** Chip and heading: "Slipping away". */
  label: string;
  /** The rule in a few words: "2+ visits, none in 30 days". */
  rule: string;
  /** One sentence under the heading. */
  description: string;
  /** Empty state when the group has nobody. */
  emptyTitle: string;
  emptyDescription: string;
  /** Badge colour on a guest's profile. */
  tone: "amber" | "green" | "blue" | "indigo" | "gray";
}

export const SEGMENT_INFO: Record<GuestSegment, SegmentInfo> = {
  slipping_away: {
    label: "Slipping away",
    rule: "2+ visits, none in 30 days",
    description: "Came at least twice, but not in the last 30 days. A good group to invite back.",
    emptyTitle: "Nobody is slipping away",
    emptyDescription: "Every guest who came twice or more has been back in the last 30 days.",
    tone: "amber",
  },
  new_this_month: {
    label: "New this month",
    rule: "First visit this month",
    description: "Their first bill with you was this month. Thank them and ask them back.",
    emptyTitle: "No new guests this month yet",
    emptyDescription: "Add the guest's phone number to the bill and they show up here after their first visit.",
    tone: "blue",
  },
  regulars: {
    label: "Regulars",
    rule: "4+ visits in 60 days",
    description: "Came 4 or more times in the last 60 days. Your most loyal guests.",
    emptyTitle: "No regulars yet",
    emptyDescription: "Guests with 4 or more visits in the last 60 days show up here.",
    tone: "green",
  },
  big_spenders: {
    label: "Big spenders",
    rule: "₹2,000+ in 30 days",
    description: "Spent ₹2,000 or more with you in the last 30 days.",
    emptyTitle: "No big spenders this month",
    emptyDescription: "Guests who spend ₹2,000 or more in 30 days show up here.",
    tone: "indigo",
  },
  birthdays_this_week: {
    label: "Birthdays this week",
    rule: "Today and the next 6 days",
    description: "Birthday today or in the next 6 days. A small treat goes a long way.",
    emptyTitle: "No birthdays this week",
    emptyDescription: "Save a guest's birthday on their profile and they show up here in their birthday week.",
    tone: "amber",
  },
  all: {
    label: "All guests",
    rule: "Everyone saved",
    description: "Every guest saved from your bills and orders.",
    emptyTitle: "No guests yet",
    emptyDescription: "Guests are saved when you add a phone number to an order or bill. Every bill then grows this list.",
    tone: "gray",
  },
};

/** Short chip text: "All" instead of "All guests". */
export function segmentChipLabel(segment: GuestSegment): string {
  return segment === "all" ? "All" : SEGMENT_INFO[segment].label;
}

export function isGuestSegment(value: unknown): value is GuestSegment {
  return typeof value === "string" && (GUEST_SEGMENTS as readonly string[]).includes(value);
}

/** A URL value → a segment ("all" for anything unknown). */
export function parseSegment(value: string | null | undefined): GuestSegment {
  return isGuestSegment(value) ? value : "all";
}

/** The counts RPC result → numbers for every segment (missing keys count as 0). */
export function toSegmentCounts(raw: unknown): SegmentCounts {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return Object.fromEntries(GUEST_SEGMENTS.map((s) => [s, Number(source[s] ?? 0) || 0])) as SegmentCounts;
}

/**
 * Where "Send a WhatsApp offer to this group" goes. With an outlet filter the
 * group is that outlet's guests, so the outlet goes along (`&outlet=<id>`).
 */
export function offerHref(segment: GuestSegment, outletId?: string | null): string {
  const params = new URLSearchParams({ segment });
  if (outletId) params.set("outlet", outletId);
  return `/app/campaigns/new?${params.toString()}`;
}
