import { GST_SCHEMES, type GstScheme } from "@/lib/gst/config";
import { isValidUpiId } from "@/lib/gst/validators";
import { FOOD_TYPES, ITEM_STATUSES, ORDER_CHANNELS, ORDER_STATUSES, ORDER_TYPES } from "@/lib/restaurant/types";
import type { FoodType, ItemModifier, ItemStatus, OrderChannel, OrderDiscount, OrderStatus, OrderType } from "@/lib/restaurant/types";
import { logoUrl } from "@/lib/storage";
import type { PublicOrderItem, PublicOrderView } from "./types";

/**
 * Turns what `public_order_status(token)` returns into the typed view of the
 * guest's order page. Defensive: anything missing or of the wrong type becomes a
 * safe default, and an answer without an order number or status is no order.
 */

type Json = Record<string, unknown>;

const DEFAULT_BRAND = "#191D3D";
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function obj(value: unknown): Json {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function num(value: unknown, fallback = 0): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

function oneOf<T extends string>(list: readonly T[], value: unknown): T | null {
  return typeof value === "string" && (list as readonly string[]).includes(value) ? (value as T) : null;
}

function parseDiscount(value: unknown): OrderDiscount | null {
  const d = obj(value);
  if (d.kind === "amount" && num(d.paise, -1) >= 0) return { kind: "amount", paise: num(d.paise) };
  if (d.kind === "percent" && num(d.percent) > 0) return { kind: "percent", percent: num(d.percent) };
  return null;
}

function parseModifiers(value: unknown): ItemModifier[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((m) => {
    const o = obj(m);
    const name = str(o.name);
    if (!name) return [];
    return [{ modifier_id: str(o.modifier_id) ?? "", group_id: str(o.group_id) ?? "", name, price_paise: Math.max(Math.round(num(o.price_paise)), 0) }];
  });
}

function parseItem(value: unknown): PublicOrderItem | null {
  const o = obj(value);
  const id = str(o.id);
  const name = str(o.name);
  const status = oneOf<ItemStatus>(ITEM_STATUSES, o.status);
  if (!id || !name || !status) return null;
  return {
    id,
    product_id: str(o.product_id),
    name,
    variant_label: str(o.variant_label),
    food_type: oneOf<FoodType>(FOOD_TYPES, o.food_type),
    quantity: num(o.quantity, 1),
    modifiers: parseModifiers(o.modifiers),
    status,
    unit_price_paise: Math.max(Math.round(num(o.unit_price_paise)), 0),
    price_includes_tax: o.price_includes_tax !== false,
    gst_rate: num(o.gst_rate),
    cess_rate: num(o.cess_rate),
    hsn_code: str(o.hsn_code),
    unit_code: str(o.unit_code) ?? "NOS",
    is_comp: o.is_comp === true,
    bill_no: Math.max(Math.trunc(num(o.bill_no, 1)), 1),
  };
}

export function parsePublicOrder(token: string, raw: unknown): PublicOrderView | null {
  const o = obj(raw);
  const status = oneOf<OrderStatus>(ORDER_STATUSES, o.status);
  const orderNo = num(o.order_no, 0);
  if (!status || orderNo < 1) return null;
  const business = obj(o.business);
  const outlet = obj(o.outlet);
  const brand = str(business.brand_color);
  const upi = str(business.upi_id)?.trim() ?? null;
  const items = Array.isArray(o.items) ? o.items.map(parseItem).filter((i): i is PublicOrderItem => i !== null) : [];
  const tableToken = str(o.table_token);

  return {
    token,
    order_no: orderNo,
    order_date: str(o.order_date) ?? "",
    status,
    order_type: oneOf<OrderType>(ORDER_TYPES, o.order_type) ?? "takeaway",
    channel: oneOf<OrderChannel>(ORDER_CHANNELS, o.channel) ?? "online",
    table_name: str(o.table_name),
    table_token: tableToken && /^[0-9a-f]{64}$/.test(tableToken) ? tableToken : null,
    created_at: str(o.created_at) ?? new Date(0).toISOString(),
    ready_at: str(o.ready_at),
    handed_over_at: str(o.handed_over_at),
    billed_at: str(o.billed_at),
    settled_at: str(o.settled_at),
    payment_claimed_at: str(o.payment_claimed_at),
    cancelled_at: str(o.cancelled_at),
    discount: parseDiscount(o.discount),
    service_charge_percent: Math.min(Math.max(num(o.service_charge_percent), 0), 100),
    paid_bill_nos: Array.isArray(o.paid_bill_nos) ? o.paid_bill_nos.map((n) => num(n, 0)).filter((n) => n >= 1) : [],
    items,
    business: {
      name: str(business.name)?.trim() || "Restaurant",
      brand_color: brand && HEX_COLOR.test(brand) ? brand : DEFAULT_BRAND,
      logo_url: logoUrl(str(business.logo_path)),
      upi_id: upi && isValidUpiId(upi) ? upi : null,
      gst_scheme: oneOf<GstScheme>(GST_SCHEMES, business.gst_scheme) ?? "unregistered",
      round_off_enabled: business.round_off_enabled !== false,
    },
    outlet: {
      name: str(outlet.name) ?? "",
      phone: str(outlet.phone)?.trim() || null,
      slug: str(outlet.slug),
      online_ordering: outlet.online_ordering === true,
    },
  };
}
