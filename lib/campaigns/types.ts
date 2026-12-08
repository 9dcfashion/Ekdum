/**
 * Shapes of the offer RPC results (supabase/migrations/20261208000600_campaigns.sql)
 * and pure parsers that turn the raw JSON into them. Keys stay snake_case, as
 * the database returns them.
 */
import { GUEST_SEGMENTS, isGuestSegment, type GuestSegment } from "@/lib/guests/segments";
import { DAILY_LIMIT, MAX_RECIPIENTS } from "./text";

/** One guest group on the "new offer" screen. */
export interface AudienceGroup {
  /** Guests in the group. */
  total: number;
  /** Said yes to offers and have a phone number. */
  said_yes: number;
  /** Of those, got an offer in the last 24 hours (skipped). */
  recent: number;
  /** Would get this offer (before the 1,000 cap). */
  ready: number;
}

/** campaign_audience(p_business_id, p_outlet_id) */
export interface CampaignAudience {
  segments: Record<GuestSegment, AudienceGroup>;
  sent_today: number;
  daily_limit: number;
  max_recipients: number;
  whatsapp_enabled: boolean;
  email_enabled: boolean;
  /** "Brew & Bun, Fatehpura": the line above the stop link. */
  sender_label: string;
}

/** What the screens show: still going out, done, or stopped. */
export type CampaignState = "sending" | "sent" | "cancelled";
export type CampaignChannel = "whatsapp" | "whatsapp_email";

/** campaign_stats(p_campaign_id), also merged into every campaign_list row. */
export interface CampaignFigures {
  recipients: number;
  /** WhatsApp messages not sent yet. */
  waiting: number;
  sent: number;
  failed: number;
  /** Taken back when the offer was stopped. */
  withdrawn: number;
  emails: number;
  emails_sent: number;
  /** Guests who stopped offers with this offer's link. */
  opted_out: number;
  /** Guests the offer reached who had a posted bill within 14 days. */
  came_back: number;
  came_back_bills: number;
  sales_paise: number;
  window_ends_at: string | null;
  /** Guests coming back are still being counted (less than 14 days since the offer). */
  window_open: boolean;
  /** "Brew & Bun, Fatehpura": how the offer is signed. */
  sender_label: string;
  state: CampaignState;
}

export interface CampaignListRow extends CampaignFigures {
  id: string;
  name: string;
  segment: GuestSegment;
  outlet_id: string | null;
  outlet_name: string | null;
  channel: CampaignChannel;
  recipients_count: number;
  skipped_count: number;
  created_at: string;
  queued_at: string;
  sent_at: string | null;
  cancelled_at: string | null;
}

export interface CampaignListPage {
  total: number;
  sent_today: number;
  daily_limit: number;
  rows: CampaignListRow[];
}

/** A row of the campaigns table (RLS: guests.message). */
export interface CampaignRow {
  id: string;
  business_id: string;
  outlet_id: string | null;
  name: string;
  segment: GuestSegment;
  message: string;
  channel: CampaignChannel;
  status: "queued" | "sent" | "cancelled";
  recipients_count: number;
  skipped_count: number;
  created_by: string | null;
  created_at: string;
  queued_at: string;
  sent_at: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
}

export type RecipientStatus = "queued" | "sending" | "sent" | "failed" | "withdrawn";

/** One row of campaign_recipient_list(...). Name and id only for customers.view. */
export interface CampaignRecipientRow {
  id: string;
  customer_id: string | null;
  name: string | null;
  /** Always masked: "98290 •••••". */
  phone: string;
  status: RecipientStatus;
  email_status: RecipientStatus | null;
  sent_at: string | null;
  error: string | null;
  opted_out: boolean;
  came_back: boolean;
}

export interface CampaignRecipientPage {
  total: number;
  rows: CampaignRecipientRow[];
}

/** send_campaign(p) */
export interface SendCampaignResult {
  campaign_id: string;
  queued: number;
  skipped: number;
  emails: number;
  /** A retry of an offer that was already queued. */
  existing: boolean;
}

type Json = Record<string, unknown>;

const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

const STATES: readonly CampaignState[] = ["sending", "sent", "cancelled"];
const RECIPIENT_STATUSES: readonly RecipientStatus[] = ["queued", "sending", "sent", "failed", "withdrawn"];

const state = (v: unknown): CampaignState => (STATES.includes(v as CampaignState) ? (v as CampaignState) : "sent");
const recipientStatus = (v: unknown): RecipientStatus | null =>
  RECIPIENT_STATUSES.includes(v as RecipientStatus) ? (v as RecipientStatus) : null;
const channel = (v: unknown): CampaignChannel => (v === "whatsapp_email" ? "whatsapp_email" : "whatsapp");
const segment = (v: unknown): GuestSegment => (isGuestSegment(v) ? v : "all");

export function parseAudience(raw: unknown): CampaignAudience {
  const r = obj(raw);
  const groups = obj(r.segments);
  const segments = Object.fromEntries(
    GUEST_SEGMENTS.map((s) => {
      const g = obj(groups[s]);
      return [s, { total: num(g.total), said_yes: num(g.said_yes), recent: num(g.recent), ready: num(g.ready) }];
    }),
  ) as Record<GuestSegment, AudienceGroup>;
  return {
    segments,
    sent_today: num(r.sent_today),
    daily_limit: num(r.daily_limit) || DAILY_LIMIT,
    max_recipients: num(r.max_recipients) || MAX_RECIPIENTS,
    whatsapp_enabled: r.whatsapp_enabled !== false,
    email_enabled: r.email_enabled !== false,
    sender_label: str(r.sender_label) ?? "",
  };
}

export function parseFigures(raw: unknown): CampaignFigures {
  const r = obj(raw);
  return {
    recipients: num(r.recipients),
    waiting: num(r.waiting),
    sent: num(r.sent),
    failed: num(r.failed),
    withdrawn: num(r.withdrawn),
    emails: num(r.emails),
    emails_sent: num(r.emails_sent),
    opted_out: num(r.opted_out),
    came_back: num(r.came_back),
    came_back_bills: num(r.came_back_bills),
    sales_paise: num(r.sales_paise),
    window_ends_at: str(r.window_ends_at),
    window_open: r.window_open === true,
    sender_label: str(r.sender_label) ?? "",
    state: state(r.state),
  };
}

export function parseCampaignList(raw: unknown): CampaignListPage {
  const r = obj(raw);
  return {
    total: num(r.total),
    sent_today: num(r.sent_today),
    daily_limit: num(r.daily_limit) || DAILY_LIMIT,
    rows: arr(r.rows).map((x) => {
      const o = obj(x);
      return {
        ...parseFigures(o),
        id: str(o.id) ?? "",
        name: str(o.name) ?? "Offer",
        segment: segment(o.segment),
        outlet_id: str(o.outlet_id),
        outlet_name: str(o.outlet_name),
        channel: channel(o.channel),
        recipients_count: num(o.recipients_count),
        skipped_count: num(o.skipped_count),
        created_at: str(o.created_at) ?? "",
        queued_at: str(o.queued_at) ?? "",
        sent_at: str(o.sent_at),
        cancelled_at: str(o.cancelled_at),
      };
    }),
  };
}

export function parseRecipientPage(raw: unknown): CampaignRecipientPage {
  const r = obj(raw);
  return {
    total: num(r.total),
    rows: arr(r.rows).map((x) => {
      const o = obj(x);
      return {
        id: str(o.id) ?? "",
        customer_id: str(o.customer_id),
        name: str(o.name),
        phone: str(o.phone) ?? "•••••",
        status: recipientStatus(o.status) ?? "withdrawn",
        email_status: recipientStatus(o.email_status),
        sent_at: str(o.sent_at),
        error: str(o.error),
        opted_out: o.opted_out === true,
        came_back: o.came_back === true,
      };
    }),
  };
}

export function parseSendResult(raw: unknown): SendCampaignResult {
  const r = obj(raw);
  return {
    campaign_id: str(r.campaign_id) ?? "",
    queued: num(r.queued),
    skipped: num(r.skipped),
    emails: num(r.emails),
    existing: r.existing === true,
  };
}
