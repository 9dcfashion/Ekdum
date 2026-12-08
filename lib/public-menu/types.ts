import type { GstScheme } from "@/lib/gst/config";
import type { FoodType, QrOrdering } from "@/lib/restaurant/types";

/**
 * What the public QR / web menu (`/m/{slug}`) shows a guest. Built on the server from
 * explicit columns only (lib/public-menu/load.ts): no stock, cost, station, SKU or
 * internal ids beyond what a future cart needs to name a dish, size or add-on.
 * Money is integer paise. Shared by the view-only menu and the ordering wave (W2-QRORDER).
 */

export interface PublicAddOn {
  id: string;
  name: string;
  /** 0 = free. */
  price_paise: number;
}

/** "Milk", "Extras": a set of add-ons with how many a guest must / may pick. */
export interface PublicAddOnGroup {
  id: string;
  name: string;
  min_select: number;
  /** Null = no upper limit. */
  max_select: number | null;
  add_ons: PublicAddOn[];
}

/** One size of a dish ("Regular", "Large"), each its own product row. */
export interface PublicDishSize {
  /** The product to order. */
  id: string;
  label: string;
  price_paise: number;
  price_includes_tax: boolean;
  gst_rate: number;
  sold_out: boolean;
}

export interface PublicDish {
  /** The product to order, or the main dish ("menu card") when it has sizes: order one of `sizes` then. */
  id: string;
  name: string;
  description: string | null;
  food_type: FoodType | null;
  /** Public URL of the photo, or null. */
  image_url: string | null;
  /** The dish's own price (unused when it has sizes). */
  price_paise: number;
  /** Lowest price a guest can order it for now: the cheapest size still available (or any size when all are sold out). */
  from_price_paise: number;
  price_includes_tax: boolean;
  gst_rate: number;
  has_sizes: boolean;
  /** Sizes in menu order; empty unless `has_sizes`. */
  sizes: PublicDishSize[];
  /** Add-on groups for this dish (and its sizes), in display order. Look them up in `PublicMenu.add_on_groups`. */
  add_on_group_ids: string[];
  /** Sold out for today: the dish itself, or every one of its sizes. */
  sold_out: boolean;
}

export interface PublicMenuCategory {
  /** Null = dishes without a category. */
  id: string | null;
  /** Stable key for tabs and anchors: the category id, or "other". */
  key: string;
  name: string;
  dishes: PublicDish[];
}

export interface PublicMenuBusiness {
  /** Trade name, or the legal name when there is none. */
  name: string;
  logo_url: string | null;
  /** "#191D3D": the business's brand colour. */
  brand_color: string;
  gst_scheme: GstScheme;
}

export interface PublicMenuOutlet {
  slug: string;
  name: string;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  pincode: string | null;
  phone: string | null;
  /** The outlet's own FSSAI licence, or the business's when the outlet has none. */
  fssai_number: string | null;
  /** Dine-in only, optional for the guest (CCPA 2022). 0 = none. */
  service_charge_percent: number;
  qr_ordering: QrOrdering;
  online_ordering: boolean;
  google_review_url: string | null;
}

export interface PublicMenu {
  business: PublicMenuBusiness;
  outlet: PublicMenuOutlet;
  /** Sections in menu order; only sections with dishes. */
  categories: PublicMenuCategory[];
  /** Every add-on group used by a dish on the menu (only groups with at least one active add-on). */
  add_on_groups: PublicAddOnGroup[];
  /** The IST date (YYYY-MM-DD) sold-out flags were worked out for. */
  today: string;
}

/** The table a QR code belongs to (`?t={qr_token}`). */
export interface PublicTable {
  name: string;
}

/** What the `/m/{slug}` page needs, resolved once per request. */
export type PublicMenuPage =
  | { status: "ok"; menu: PublicMenu; table: PublicTable | null; tableTokenInvalid: boolean }
  | { status: "not_found" }
  | { status: "rate_limited" };
