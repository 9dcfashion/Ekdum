/** Guest feedback shapes shared by the public bill page, the staff page and the server code. */

/** The guest's rating of one bill, as the public page shows it. */
export interface BillFeedback {
  rating: number;
  comment: string | null;
  /** ISO time after which the rating can no longer be changed. */
  editableUntil: string | null;
}

/** Everything the "How was it?" box on a public bill needs. */
export interface BillFeedbackState {
  /** The outlet's Google review link: shown to EVERY guest who rates (never only happy ones). */
  googleReviewUrl: string | null;
  /** The box takes input (a first rating, or a change within 24 hours). */
  canRate: boolean;
  feedback: BillFeedback | null;
}

/** What the public action returns after a rating is saved. */
export interface FeedbackSubmitResult extends BillFeedback {
  googleReviewUrl: string | null;
  /** 1 to 3 stars: the manager has been told. */
  low: boolean;
}

export type StarKey = "1" | "2" | "3" | "4" | "5";

/** feedback_summary() */
export interface FeedbackSummary {
  count: number;
  /** Rounded to 2 decimals; null when there are no ratings. */
  average: number | null;
  low_count: number;
  distribution: Record<StarKey, number>;
}

/** One row of feedback_list(). */
export interface FeedbackListRow {
  id: string;
  invoice_id: string;
  invoice_number: string;
  invoice_status: "posted" | "cancelled";
  outlet_id: string;
  outlet_name: string;
  /** "Table 4", "Token 12", or null for a shop POS bill. */
  place: string | null;
  rating: number;
  /** The first answer; differs from `rating` when the rating was changed within the 24 hours. */
  first_rating: number;
  comment: string | null;
  customer_id: string | null;
  guest_name: string | null;
  /** Full number for staff with customers.view, else masked ("98290 •••••"). */
  guest_phone: string | null;
  created_at: string;
  updated_at: string;
}

export interface FeedbackListPage {
  total: number;
  rows: FeedbackListRow[];
}
