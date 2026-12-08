/**
 * The eight ready-made offers from the restaurant deck (pages 7–8), each with
 * the guest group it was written for. Pure: safe for client and server.
 * `{name}` becomes each guest's first name when the offer is sent.
 */
import type { GuestSegment } from "@/lib/guests/segments";

export interface CampaignIdea {
  key: string;
  /** Card title and the offer's default name. */
  title: string;
  /** The group it was written for; picking the idea also picks this group. */
  segment: GuestSegment;
  /** Who it suits, in a few words, when the group alone does not say it. */
  note?: string;
  message: string;
}

export const CAMPAIGN_IDEAS: readonly CampaignIdea[] = [
  {
    key: "we_miss_you",
    title: "We miss you",
    segment: "slipping_away",
    message: "Hi {name}, it's been a while! Your coffee is on us this weekend. Just show this message at the counter.",
  },
  {
    key: "birthday_treat",
    title: "Birthday treat",
    segment: "birthdays_this_week",
    message: "Happy birthday, {name}! Dessert is on us any day this week. Just show this message when you come in.",
  },
  {
    key: "slow_tuesday",
    title: "Fill a slow Tuesday",
    segment: "all",
    note: "For a quiet day",
    message: "Hi {name}, 2 cold coffees for ₹199 today, 3 to 6 PM only. See you soon!",
  },
  {
    key: "rain_special",
    title: "Rain special",
    segment: "all",
    note: "For a rainy evening",
    message: "It's raining, {name}! Masala chai + pakoda for ₹99 till 8 PM today.",
  },
  {
    key: "new_menu_preview",
    title: "New menu preview",
    segment: "regulars",
    message: "Hi {name}, you're among the first to try our new Korean bun. 20% off for you this week.",
  },
  {
    key: "festival_preorders",
    title: "Festival pre-orders",
    segment: "all",
    note: "Before a festival",
    message: "Hi {name}, pre-order Diwali sweet boxes by Thursday and pick them up on Saturday. Reply to this message to order.",
  },
  {
    key: "make_it_right",
    title: "Make it right",
    // There is no "rated us 1 to 3" group yet; guests who stopped coming are the closest.
    segment: "slipping_away",
    note: "After a bad day in the kitchen",
    message: "Hi {name}, we're sorry if your last visit was not up to the mark. Come back soon: your next starter is on us.",
  },
  {
    key: "private_invite",
    title: "Private invite",
    segment: "big_spenders",
    message: "Hi {name}, you're invited to our chef's tasting night on the 28th. Only 12 seats, for our favourite guests. Reply to book yours.",
  },
];

export function findIdea(key: string | null | undefined): CampaignIdea | null {
  return CAMPAIGN_IDEAS.find((idea) => idea.key === key) ?? null;
}
