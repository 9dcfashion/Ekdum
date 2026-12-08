/**
 * Shapes of the reward points RPC results
 * (supabase/migrations/20261208000700_loyalty.sql) and pure parsers that turn
 * the raw JSON into them. Keys stay snake_case, as the database returns them.
 */
import { FOOD_TYPES, type FoodType } from "@/lib/restaurant/types";

export const LEDGER_KINDS = ["earn", "redeem", "refund", "reverse", "adjust", "expire"] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

export interface LoyaltyProgramme {
  enabled: boolean;
  points_per_100: number;
  expiry_months: number;
}

/** What a business has before it saves the programme (the table defaults). */
export const DEFAULT_PROGRAMME: LoyaltyProgramme = { enabled: false, points_per_100: 20, expiry_months: 12 };

export interface RewardOption {
  id: string;
  name: string;
  points: number;
  product_id: string;
  food_type: FoodType | null;
  sold_out: boolean;
  /** On the menu and not sold out today. */
  available: boolean;
  can_afford: boolean;
}

export interface NextReward {
  id: string;
  name: string;
  points: number;
  short_by: number;
}

/** loyalty_balance(p_customer_id). */
export interface LoyaltyBalance {
  customer_id: string;
  enabled: boolean;
  points_per_100: number;
  expiry_months: number;
  /** Points the guest can use now (0 once they lapsed; may be below 0 after a cancelled bill). */
  points: number;
  /** Points that lapsed and will be written off at the next visit. */
  expired_points: number;
  last_activity: string | null;
  /** IST date the points lapse if the guest does not come back. */
  expires_on: string | null;
  expiring_soon: boolean;
  earned_total: number;
  redeemed_total: number;
  next_reward: NextReward | null;
  available_rewards: RewardOption[];
}

export interface LedgerEntry {
  id: string;
  kind: LedgerKind;
  delta: number;
  note: string | null;
  created_at: string;
}

export interface TopGuest {
  customer_id: string;
  name: string;
  phone: string | null;
  points: number;
  last_activity: string | null;
}

export interface RecentEntry extends LedgerEntry {
  customer_id: string;
  name: string;
}

/** loyalty_overview(p_business_id). */
export interface LoyaltyOverview {
  /** Guests holding points now. */
  members: number;
  points_out: number;
  last_30_days: { earned: number; redeemed: number; rewards_given: number };
  top_guests: TopGuest[];
  recent: RecentEntry[];
}

export interface RedeemResult {
  item_id: string;
  bill_no: number;
  points: number;
  balance: number;
  name: string;
  /** A retry of a reward already given (same client_uuid): nothing new was taken. */
  duplicate: boolean;
}

/** The rewards panel on the settle screen. */
export interface RewardsPanelData {
  enabled: boolean;
  /** The order can still take a free dish (open, or its check printed). */
  orderOpen: boolean;
  guest: { id: string; name: string } | null;
  /** The order has a phone, but no guest has it yet. */
  unknownPhone: boolean;
  balance: LoyaltyBalance | null;
  canRedeem: boolean;
}

/** A reward with its dish, for the Rewards page. */
export interface RewardRow {
  id: string;
  name: string;
  points: number;
  product_id: string;
  is_active: boolean;
  /** "Cold Coffee (Large)". */
  dish: string;
  dish_on_menu: boolean;
  food_type: FoodType | null;
  price_paise: number;
  /** Purchase cost of the dish; null when the viewer may not see costs or none is set. */
  cost_paise: number | null;
}

/** A dish (or size) that can be a reward. */
export interface DishOption {
  id: string;
  label: string;
  price_paise: number;
  food_type: FoodType | null;
}

type Raw = Record<string, unknown>;

function obj(v: unknown): Raw {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {};
}

function num(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : 0;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function strOrNull(v: unknown): string | null {
  return typeof v === "string" && v ? v : null;
}

function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

export function isLedgerKind(v: unknown): v is LedgerKind {
  return typeof v === "string" && (LEDGER_KINDS as readonly string[]).includes(v);
}

function foodType(v: unknown): FoodType | null {
  return typeof v === "string" && (FOOD_TYPES as readonly string[]).includes(v) ? (v as FoodType) : null;
}

export function parseRewardOption(v: unknown): RewardOption {
  const r = obj(v);
  return {
    id: str(r.id),
    name: str(r.name),
    points: num(r.points),
    product_id: str(r.product_id),
    food_type: foodType(r.food_type),
    sold_out: r.sold_out === true,
    available: r.available === true,
    can_afford: r.can_afford === true,
  };
}

export function parseBalance(raw: unknown): LoyaltyBalance {
  const r = obj(raw);
  const next = r.next_reward && typeof r.next_reward === "object" ? obj(r.next_reward) : null;
  return {
    customer_id: str(r.customer_id),
    enabled: r.enabled === true,
    points_per_100: num(r.points_per_100) || DEFAULT_PROGRAMME.points_per_100,
    expiry_months: num(r.expiry_months) || DEFAULT_PROGRAMME.expiry_months,
    points: num(r.points),
    expired_points: num(r.expired_points),
    last_activity: strOrNull(r.last_activity),
    expires_on: strOrNull(r.expires_on),
    expiring_soon: r.expiring_soon === true,
    earned_total: num(r.earned_total),
    redeemed_total: num(r.redeemed_total),
    next_reward: next
      ? { id: str(next.id), name: str(next.name), points: num(next.points), short_by: num(next.short_by) }
      : null,
    available_rewards: arr(r.available_rewards).map(parseRewardOption),
  };
}

export function parseLedgerEntry(v: unknown): LedgerEntry {
  const r = obj(v);
  return {
    id: str(r.id),
    kind: isLedgerKind(r.kind) ? r.kind : "adjust",
    delta: num(r.delta),
    note: strOrNull(r.note),
    created_at: str(r.created_at),
  };
}

export function parseOverview(raw: unknown): LoyaltyOverview {
  const r = obj(raw);
  const month = obj(r.last_30_days);
  return {
    members: num(r.members),
    points_out: num(r.points_out),
    last_30_days: {
      earned: num(month.earned),
      redeemed: num(month.redeemed),
      rewards_given: Math.max(0, num(month.rewards_given)),
    },
    top_guests: arr(r.top_guests).map((v) => {
      const g = obj(v);
      return {
        customer_id: str(g.customer_id),
        name: str(g.name),
        phone: strOrNull(g.phone),
        points: num(g.points),
        last_activity: strOrNull(g.last_activity),
      };
    }),
    recent: arr(r.recent).map((v) => {
      const e = obj(v);
      return { ...parseLedgerEntry(e), customer_id: str(e.customer_id), name: str(e.name) };
    }),
  };
}

export function parseRedeemResult(raw: unknown): RedeemResult {
  const r = obj(raw);
  return {
    item_id: str(r.item_id),
    bill_no: num(r.bill_no) || 1,
    points: num(r.points),
    balance: num(r.balance),
    name: str(r.name),
    duplicate: r.duplicate === true,
  };
}
