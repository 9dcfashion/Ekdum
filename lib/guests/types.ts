/**
 * Shapes of the guest RPC results (supabase/migrations/20261208000400_guests.sql)
 * and pure parsers that turn the raw JSON into them. Keys stay snake_case, as
 * the database returns them.
 */
import { isTimeBand, type TimeBand } from "./format";
import { isGuestSegment, type GuestSegment } from "./segments";

export interface GuestFavourite {
  /** The dish (the parent dish for a size); null for an item typed in at billing. */
  product_id: string | null;
  name: string;
  quantity: number;
}

export interface GuestOutletVisits {
  outlet_id: string;
  name: string;
  visits: number;
  last_visit: string | null;
}

/** guest_stats(p_customer_id). Only bills from outlets the viewer can open are counted. */
export interface GuestStats {
  customer_id: string;
  /** IST date the figures were worked out on. */
  as_of: string;
  /** Posted bills; the split bills of one restaurant order are one visit. */
  visits: number;
  spend_paise: number;
  /** Spend per visit (a split table counts once). */
  avg_bill_paise: number;
  first_visit: string | null;
  last_visit: string | null;
  days_since_last_visit: number | null;
  visits_last_60_days: number;
  spend_last_30_days_paise: number;
  /** Top 3 dishes by quantity. */
  favourites: GuestFavourite[];
  /** ISO weekdays (1 = Monday … 7 = Sunday); empty when there is no pattern yet. */
  usual_weekdays: number[];
  usual_time_band: TimeBand | null;
  outlets: GuestOutletVisits[];
  /** The groups this guest is in today (never "all"). */
  segments: GuestSegment[];
  next_birthday: string | null;
  next_anniversary: string | null;
}

/** One row of guest_list(...). */
export interface GuestListRow {
  customer_id: string;
  name: string;
  phone: string | null;
  visits: number;
  spend_paise: number;
  first_visit: string | null;
  last_visit: string | null;
  birthday: string | null;
  next_birthday: string | null;
  whatsapp_opt_in: boolean;
  marketing_opt_in: boolean;
}

export interface GuestListPage {
  total: number;
  rows: GuestListRow[];
}

/** One of the guest's bills, for the profile's "Recent bills". */
export interface GuestBill {
  id: string;
  invoice_number: string;
  invoice_date: string;
  total_paise: number;
  status: "posted" | "cancelled";
  outlet_id: string;
}

/** A guest's WhatsApp consent, as saved (timestamps stamped by the database). */
export interface GuestConsentState {
  whatsapp_opt_in: boolean;
  whatsapp_opt_in_at: string | null;
  marketing_opt_in: boolean;
  marketing_opt_in_at: string | null;
}

type Json = Record<string, unknown>;

const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const date = (v: unknown): string | null => {
  const s = str(v);
  return s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
};

export function parseGuestStats(raw: unknown): GuestStats {
  const r = obj(raw);
  const days = r.days_since_last_visit;
  return {
    customer_id: str(r.customer_id) ?? "",
    as_of: date(r.as_of) ?? "",
    visits: num(r.visits),
    spend_paise: num(r.spend_paise),
    avg_bill_paise: num(r.avg_bill_paise),
    first_visit: date(r.first_visit),
    last_visit: date(r.last_visit),
    days_since_last_visit: days === null || days === undefined ? null : num(days),
    visits_last_60_days: num(r.visits_last_60_days),
    spend_last_30_days_paise: num(r.spend_last_30_days_paise),
    favourites: arr(r.favourites).map((f) => {
      const o = obj(f);
      return { product_id: str(o.product_id), name: str(o.name) ?? "Item", quantity: num(o.quantity) };
    }),
    usual_weekdays: arr(r.usual_weekdays)
      .map(num)
      .filter((d) => Number.isInteger(d) && d >= 1 && d <= 7),
    usual_time_band: isTimeBand(r.usual_time_band) ? r.usual_time_band : null,
    outlets: arr(r.outlets).map((x) => {
      const o = obj(x);
      return { outlet_id: str(o.outlet_id) ?? "", name: str(o.name) ?? "", visits: num(o.visits), last_visit: date(o.last_visit) };
    }),
    segments: arr(r.segments).filter((s): s is GuestSegment => isGuestSegment(s) && s !== "all"),
    next_birthday: date(r.next_birthday),
    next_anniversary: date(r.next_anniversary),
  };
}

export function parseGuestListPage(raw: unknown): GuestListPage {
  const r = obj(raw);
  return {
    total: num(r.total),
    rows: arr(r.rows).map((x) => {
      const o = obj(x);
      return {
        customer_id: str(o.customer_id) ?? "",
        name: str(o.name) ?? "",
        phone: str(o.phone),
        visits: num(o.visits),
        spend_paise: num(o.spend_paise),
        first_visit: date(o.first_visit),
        last_visit: date(o.last_visit),
        birthday: date(o.birthday),
        next_birthday: date(o.next_birthday),
        whatsapp_opt_in: o.whatsapp_opt_in === true,
        marketing_opt_in: o.marketing_opt_in === true,
      };
    }),
  };
}
