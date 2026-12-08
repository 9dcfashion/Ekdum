import "server-only";
import { cache } from "react";
import type { GstScheme } from "@/lib/gst/config";
import { istDateString } from "@/lib/dates";
import { rateLimitByIp } from "@/lib/rate-limit";
import type { QrOrdering } from "@/lib/restaurant/types";
import { logoUrl } from "@/lib/storage";
import { createAdminClient, type AdminClient } from "@/lib/supabase/admin";
import {
  buildMenuSections,
  type RawCategory,
  type RawGroupLink,
  type RawMenuProduct,
  type RawModifier,
  type RawModifierGroup,
} from "./build";
import type { PublicMenu, PublicMenuPage, PublicTable } from "./types";
import { isMenuSlug, isTableToken, tableTokenParam } from "./validate";

/**
 * Loads the public QR / web menu (`/m/{slug}`) with the service-role client. Nobody is
 * signed in here, so every query names its columns (nothing internal reaches the
 * guest), checks the outlet is a live restaurant menu, and is scoped to that outlet's
 * business. Unknown, switched-off and inactive menus all come back as null.
 */

/** Requests per IP per minute across every public menu (one page view is one request). */
export const MENU_RATE_LIMIT = { bucket: "menu:public", limit: 120, windowSeconds: 60 } as const;

const OUTLET_COLUMNS =
  "id, business_id, name, address_line1, address_line2, city, pincode, phone, fssai_number, public_slug, " +
  "service_charge_percent, qr_ordering, online_ordering, google_review_url";

const BUSINESS_COLUMNS = "id, legal_name, trade_name, logo_path, brand_color, gst_scheme, fssai_number";

const PRODUCT_COLUMNS =
  "id, name, description, category_id, food_type, image_path, variant_of, variant_label, has_variants, menu_sort, " +
  "sold_out_on, sale_price_paise, price_includes_tax, gst_rate";

/**
 * PostgREST returns at most 1000 rows per request (Supabase's default `max_rows`); a menu
 * never needs more than a few pages. A short page ends the read, which keeps a normal
 * menu to one request per table.
 */
const PAGE_SIZE = 1000;
const MAX_PAGES = 3;

interface OutletRow {
  id: string;
  business_id: string;
  name: string;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  pincode: string | null;
  phone: string | null;
  fssai_number: string | null;
  public_slug: string;
  service_charge_percent: number | string;
  qr_ordering: QrOrdering;
  online_ordering: boolean;
  google_review_url: string | null;
}

interface BusinessRow {
  id: string;
  legal_name: string;
  trade_name: string | null;
  logo_path: string | null;
  brand_color: string | null;
  gst_scheme: GstScheme;
  fssai_number: string | null;
}

type Client = Pick<AdminClient, "from">;
type PageResult<T> = { data: T[] | null; error: { message: string } | null };

const DEFAULT_BRAND = "#191D3D";
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const MENU_ERROR = "Could not load the menu. Please try again.";

/** Logs the database's reason on the server (no guest data in it) and throws a plain message. */
function dbFailure(error: { message: string }): never {
  console.error("[public-menu] query failed:", error.message);
  throw new Error(MENU_ERROR);
}

/** Every row of a query, a page at a time, up to MAX_PAGES pages. `page` must apply a stable order. */
async function readPages<T>(page: (from: number, to: number) => PromiseLike<PageResult<T>>): Promise<T[]> {
  const rows: T[] = [];
  for (let i = 0; i < MAX_PAGES; i++) {
    const { data, error } = await page(rows.length, rows.length + PAGE_SIZE - 1);
    if (error) dbFailure(error);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return rows;
}

/** The live restaurant outlet behind a slug, or null. */
async function findOutlet(client: Client, slug: string): Promise<OutletRow | null> {
  const { data, error } = await client
    .from("outlets")
    .select(OUTLET_COLUMNS)
    .eq("public_slug", slug)
    .eq("menu_public", true)
    .eq("is_active", true)
    .eq("kind", "restaurant")
    .maybeSingle();
  if (error) dbFailure(error);
  const outlet = data as unknown as OutletRow | null;
  // Belt and braces: compare the slug exactly as stored.
  return outlet && outlet.public_slug === slug ? outlet : null;
}

async function loadMenuFor(client: Client, outlet: OutletRow): Promise<PublicMenu | null> {
  const biz = outlet.business_id;
  const today = istDateString();
  const [business, dishes, sizes, categories, links, groups, modifiers] = await Promise.all([
    client.from("businesses").select(BUSINESS_COLUMNS).eq("id", biz).maybeSingle(),
    readPages<RawMenuProduct>((from, to) =>
      client
        .from("products")
        .select(PRODUCT_COLUMNS)
        .eq("business_id", biz)
        .eq("is_active", true)
        .eq("is_menu_item", true)
        .is("variant_of", null)
        .order("id", { ascending: true })
        .range(from, to)
        .then((r) => r as unknown as PageResult<RawMenuProduct>),
    ),
    readPages<RawMenuProduct>((from, to) =>
      client
        .from("products")
        .select(PRODUCT_COLUMNS)
        .eq("business_id", biz)
        .eq("is_active", true)
        .not("variant_of", "is", null)
        .order("id", { ascending: true })
        .range(from, to)
        .then((r) => r as unknown as PageResult<RawMenuProduct>),
    ),
    readPages<RawCategory>((from, to) =>
      client
        .from("product_categories")
        .select("id, name, parent_id, sort_order")
        .eq("business_id", biz)
        .order("id", { ascending: true })
        .range(from, to)
        .then((r) => r as unknown as PageResult<RawCategory>),
    ),
    readPages<RawGroupLink>((from, to) =>
      client
        .from("product_modifier_groups")
        .select("product_id, group_id, sort_order")
        .eq("business_id", biz)
        .order("product_id", { ascending: true })
        .order("group_id", { ascending: true })
        .range(from, to)
        .then((r) => r as unknown as PageResult<RawGroupLink>),
    ),
    readPages<RawModifierGroup>((from, to) =>
      client
        .from("modifier_groups")
        .select("id, name, min_select, max_select, sort_order")
        .eq("business_id", biz)
        .eq("is_active", true)
        .order("id", { ascending: true })
        .range(from, to)
        .then((r) => r as unknown as PageResult<RawModifierGroup>),
    ),
    readPages<RawModifier>((from, to) =>
      client
        .from("modifiers")
        .select("id, group_id, name, price_paise, sort_order")
        .eq("business_id", biz)
        .eq("is_active", true)
        .order("id", { ascending: true })
        .range(from, to)
        .then((r) => r as unknown as PageResult<RawModifier>),
    ),
  ]);
  if (business.error) dbFailure(business.error);
  const b = business.data as unknown as BusinessRow | null;
  if (!b) return null;

  const { categories: sections, add_on_groups } = buildMenuSections({ dishes, sizes, categories, links, groups, modifiers, today });
  const serviceCharge = Number(outlet.service_charge_percent ?? 0);
  const reviewUrl = outlet.google_review_url?.trim() ?? "";

  return {
    business: {
      name: b.trade_name?.trim() || b.legal_name.trim(),
      logo_url: logoUrl(b.logo_path),
      brand_color: b.brand_color && HEX_COLOR.test(b.brand_color) ? b.brand_color : DEFAULT_BRAND,
      gst_scheme: b.gst_scheme,
    },
    outlet: {
      slug: outlet.public_slug,
      name: outlet.name,
      address_line1: outlet.address_line1,
      address_line2: outlet.address_line2,
      city: outlet.city,
      pincode: outlet.pincode,
      phone: outlet.phone,
      fssai_number: outlet.fssai_number ?? b.fssai_number ?? null,
      service_charge_percent: Number.isFinite(serviceCharge) ? serviceCharge : 0,
      qr_ordering: outlet.qr_ordering,
      online_ordering: outlet.online_ordering === true,
      google_review_url: reviewUrl.startsWith("https://") ? reviewUrl : null,
    },
    categories: sections,
    add_on_groups,
    today,
  };
}

/**
 * The public menu of a live restaurant outlet, or null when the slug is malformed,
 * unknown, switched off (`menu_public`), the outlet is inactive or is not a restaurant.
 * Throws only on a database error. Does not rate limit: callers do (see loadPublicMenuPage).
 */
export async function loadPublicMenu(slug: string, client: Client = createAdminClient()): Promise<PublicMenu | null> {
  if (!isMenuSlug(slug)) return null;
  const outlet = await findOutlet(client, slug);
  return outlet ? loadMenuFor(client, outlet) : null;
}

/**
 * The table a QR token belongs to, when it matches an active table of that outlet; else null.
 * Only the name leaves the server: the token is checked again by whatever uses it later.
 */
export async function loadPublicTable(outletId: string, token: string, client: Client = createAdminClient()): Promise<PublicTable | null> {
  if (!isTableToken(token)) return null;
  const { data, error } = await client
    .from("dining_tables")
    .select("name, qr_token")
    .eq("outlet_id", outletId)
    .eq("qr_token", token)
    .eq("is_active", true)
    .maybeSingle();
  if (error) dbFailure(error);
  const table = data as { name: string; qr_token: string } | null;
  return table && table.qr_token === token ? { name: table.name } : null;
}

/**
 * Everything the `/m/{slug}` page needs, worked out once per request: React's `cache`
 * shares the result between `generateMetadata` and the page, so a view costs one
 * rate-limit hit and one set of queries. Same order as the public bill (`/i/{token}`):
 * junk is rejected before the rate limiter, and the rate limiter runs before any menu
 * query, so a flood from one address never reaches the menu tables. Pass `?t=` through
 * `paramString` so both callers hand over the same plain string.
 */
export const loadPublicMenuPage = cache(async (slug: string, tableParam: string | null): Promise<PublicMenuPage> => {
  if (!isMenuSlug(slug)) return { status: "not_found" };
  const allowed = await rateLimitByIp(MENU_RATE_LIMIT.bucket, MENU_RATE_LIMIT.limit, MENU_RATE_LIMIT.windowSeconds);
  if (!allowed) return { status: "rate_limited" };
  const client = createAdminClient();
  const outlet = await findOutlet(client, slug);
  if (!outlet) return { status: "not_found" };

  const param = tableTokenParam(tableParam);
  const [menu, table] = await Promise.all([
    loadMenuFor(client, outlet),
    param.kind === "token" ? loadPublicTable(outlet.id, param.token, client) : Promise.resolve(null),
  ]);
  if (!menu) return { status: "not_found" };
  return { status: "ok", menu, table, tableTokenInvalid: param.kind !== "none" && !table };
});
