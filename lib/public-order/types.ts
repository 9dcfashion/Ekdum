import type { GstScheme } from "@/lib/gst/config";
import type { FoodType, ItemModifier, ItemStatus, OrderChannel, OrderDiscount, OrderStatus, OrderType } from "@/lib/restaurant/types";

/**
 * Guest ordering from the table QR or the café's web menu (W2-QRORDER).
 * The guest is never signed in: the public pages call the service-role-only SQL
 * functions `place_public_order`, `public_order_status` and `claim_upi_payment`
 * (supabase/migrations/20261208000800_public_ordering.sql) through the server.
 */

/** How the menu page may take an order. */
export type OrderingMode =
  /** A valid table QR at an outlet with table ordering on. */
  | { kind: "table"; tableToken: string; tableName: string }
  /** The plain web menu at an outlet with online (takeaway) ordering on. */
  | { kind: "online" }
  /** View only. */
  | { kind: "off" };

/** One dish as the guest's phone sends it. Prices are never sent: the database takes them from the menu. */
export interface PlaceOrderItem {
  product_id: string;
  quantity: number;
  modifier_ids: string[];
  note: string | null;
}

export interface PlaceOrderGuest {
  name: string;
  /** E.164 (+91…). Required for web (takeaway) orders. */
  phone: string | null;
  whatsapp_opt_in: boolean;
  marketing_opt_in: boolean;
}

/** `place_public_order(p)` input after validation. */
export interface PlaceOrderInput {
  client_uuid: string;
  slug: string;
  table_token: string | null;
  items: PlaceOrderItem[];
  guest: PlaceOrderGuest;
  note: string | null;
}

export interface PlacedOrder {
  /** `orders.public_token`: the guest's order page is `/o/{token}`. */
  token: string;
  orderNo: number;
  status: OrderStatus;
}

/** One line of the guest's order page. */
export interface PublicOrderItem {
  id: string;
  product_id: string | null;
  name: string;
  variant_label: string | null;
  food_type: FoodType | null;
  quantity: number;
  modifiers: ItemModifier[];
  status: ItemStatus;
  unit_price_paise: number;
  price_includes_tax: boolean;
  gst_rate: number;
  cess_rate: number;
  hsn_code: string | null;
  unit_code: string;
  is_comp: boolean;
  bill_no: number;
}

/** What `/o/{token}` shows (from `public_order_status`). Explicit fields only: no phone numbers, notes or staff names. */
export interface PublicOrderView {
  token: string;
  order_no: number;
  order_date: string;
  status: OrderStatus;
  order_type: OrderType;
  channel: OrderChannel;
  table_name: string | null;
  /** The table's QR secret while the order is running and table ordering is on: "Order more" goes back to it. */
  table_token: string | null;
  created_at: string;
  ready_at: string | null;
  handed_over_at: string | null;
  billed_at: string | null;
  settled_at: string | null;
  payment_claimed_at: string | null;
  cancelled_at: string | null;
  discount: OrderDiscount | null;
  service_charge_percent: number;
  /** Split bills already paid at the counter. */
  paid_bill_nos: number[];
  items: PublicOrderItem[];
  business: {
    name: string;
    brand_color: string;
    logo_url: string | null;
    /** Only when it looks like a real UPI ID. */
    upi_id: string | null;
    gst_scheme: GstScheme;
    round_off_enabled: boolean;
  };
  outlet: {
    name: string;
    phone: string | null;
    /** The public menu address, while the menu is live. */
    slug: string | null;
    /** The live web menu takes takeaway orders. */
    online_ordering: boolean;
  };
}

export type PublicOrderPage =
  | { status: "ok"; order: PublicOrderView }
  | { status: "not_found" }
  | { status: "rate_limited" };
