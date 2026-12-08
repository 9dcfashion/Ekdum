/** Stock transfers between outlets (table `stock_transfers`, migration 20261208001100). */

export type TransferStatus = "posted" | "cancelled";

export interface TransferRow {
  id: string;
  business_id: string;
  /** Counts from 1 per business. Cancelled transfers keep their number. */
  transfer_no: number;
  from_outlet_id: string;
  to_outlet_id: string;
  /** Outlet names as they were when the transfer was made. */
  from_outlet_name: string;
  to_outlet_name: string;
  status: TransferStatus;
  note: string | null;
  created_by: string | null;
  created_at: string;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancel_reason: string | null;
}

export interface TransferItemRow {
  id: string;
  line_no: number;
  product_id: string;
  /** Product name as it was when the transfer was made. */
  product_name: string;
  /** numeric(12,3) as a decimal string. */
  quantity: string;
  unit_code: string;
}

/** One row of the transfers list. */
export interface TransferListRow extends Omit<TransferRow, "business_id" | "cancelled_by" | "created_by"> {
  itemCount: number;
  /** "Milk 4 LTR, Bread 2.5 PCS and 3 more". */
  summary: string;
}

export interface TransferDetail {
  transfer: TransferRow;
  items: TransferItemRow[];
  createdByName: string | null;
  cancelledByName: string | null;
}

/** A stock-tracked product offered by the transfer form's search. */
export interface TransferProductOption {
  id: string;
  name: string;
  sku: string | null;
  unit_code: string;
  /** Stock at the source outlet, as a decimal string ("0" when none was ever recorded). */
  stock: string;
}

/** A line the form starts with (when sending a past transfer again). */
export interface TransferDraftLine {
  product: TransferProductOption;
  quantity: string;
}
