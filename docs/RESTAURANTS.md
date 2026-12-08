# Sethly for cafés & quick-service restaurants — design contract

Status: built on 2026-12-08; see §6 for what was built, reviewed and is still open. This file is the
**binding contract** for the restaurant module: schema, SQL functions, permissions, routes, shared
libraries and who owns which files. §2–§4 describe the final signatures and behaviour as built.
Read `docs/ARCHITECTURE.md` first; everything there still applies.

Target customer (decided by the owner): **cafés and quick-service restaurants (QSR) first**,
then full-service restaurants. Out of scope for now: Swiggy / Zomato integration, Google review
*replies* through Google's API, reservations, kiosks, e-invoicing, Tally, payroll, a payment gateway
(guests pay at the table with a UPI deep link to the restaurant's own UPI ID; staff confirm).

---

## 1. Decisions everything depends on

1. **An order is not an invoice.** Posted invoices are immutable. A table's running order lives in
   `orders` / `order_items` / `kots` (mutable, server-side, shared by every device). When the guest
   pays, the order (or one split of it) is converted into a sale through the **existing**
   `postInvoice(ctx, data, "pos_online")` — GST, numbering, stock, WhatsApp receipt and audit stay on
   one code path. While the table is open it gets a printed **check** marked "Not a tax invoice".
   An unpaid check settled with payment mode `credit` becomes a **tab** (existing udhaar flow).
   There is no separate restaurant source: settle posts with source `pos_online`, and the invoice notes
   say `Order #n · Table X`. Posting checks the bill discount against the role of the **user who settles**
   (not whoever set the discount on the order), so a cashier with a 0 % limit cannot settle an order a
   manager discounted; the settle screen says "Ask a manager to take this payment" and refuses before
   anything is sent to the kitchen.
2. **Restaurant is a mode of an outlet.** `outlets.kind = 'shop' | 'restaurant'`. A bakery can run
   both. `businesses.business_type = 'retail' | 'restaurant' | 'both'` only drives onboarding and the
   default outlet kind. The app shell shows restaurant navigation when the **active outlet** is a
   restaurant.
3. **Live shared state.** Orders are read by captains' phones, the counter and the kitchen at once.
   Writes go through security-definer RPCs; screens update via Supabase Realtime
   (`postgres_changes` on `orders`, `order_items`, `kots`, filtered by `outlet_id`) with a polling
   fallback (the realtime hook in `lib/restaurant/realtime.ts`).
4. **Printing.** Kitchen screens (KDS) are primary. A KOT can also be printed from the browser on the
   device that sends it (`/app/orders/[id]/kot/[kotId]/print`, thermal CSS reused). Silent printing to
   station printers needs a print bridge — later.
5. **Offline.** The shop POS keeps billing offline as today. Restaurant order screens need the
   network; they show a clear offline banner instead of pretending. RPCs are idempotent
   (`client_uuid`) so retries are safe.
6. **Prices are always resolved on the server** (RPC snapshots product price, GST, modifiers). The
   client never sends a price for a catalog item.
7. **Comps (free dishes) and reward redemptions are ₹0 manual lines** on the invoice
   (`description = "<dish> (complimentary)"`), not discounts, so they don't hit the cashier's discount
   limit. They are tracked on `order_items` (`is_comp`, `comp_reason`) and in the night report.
8. **Add-ons with a price** post as their own manual invoice lines (`product_id = null`,
   description `+ Extra shot`, the parent dish's GST rate / inclusive flag / HSN, cess 0).
   **Sizes** are separate product rows linked to a parent dish (`variant_of`), so each size has its own
   price, GST, stock and report line and posting needs no change. Naming: a size's product row is named
   `<Dish> (<Size>)` (so the shop POS shows it clearly); the order snapshot keeps the main dish's name in
   `order_items.name` and the size in `variant_label`; bill, KOT and screen lines print `Dish (Size)`
   (`itemDisplayName` in `lib/restaurant/labels.ts`).
9. **Service charge is optional and off by default** (CCPA 2022 guidelines). When an outlet sets a
   percentage it applies to dine-in only, is shown separately, and staff can remove it for a guest.
   It posts as a manual line `Service charge (n%)` with `price_includes_tax = false`, SAC `996331`, taxed
   at the highest GST rate among the bill's paid dishes (5 % when there is none;
   `serviceChargeGstRateFor` in `lib/restaurant/bill.ts`).
10. **Restaurant GST defaults**: dishes default to 5 % GST, SAC `996331`, prices inclusive of tax,
    `track_inventory = false`. The owner must confirm with their CA (hotel restaurants differ).
    The FSSAI licence number (14 digits) prints on every bill that has one (thermal, A4, PDF and `/i/`),
    whatever the outlet kind; the outlet's number wins over the business's. Not yet on bills the shop POS
    prints while offline, nor in the email receipt body (the attached PDF has it).
11. **Quick service is pay-first.** The settle action sends any unsent dishes to the kitchen (`send_kot`)
    *before* posting, so a counter order can be paid and then cooked. `send_kot`, `set_item_status` and
    `hand_over_order` also work on **settled** orders; everything that changes what is billed refuses them
    (hint `order_closed`). If posting then fails, a retry is safe (`nothing_to_send` is ignored).
12. **Sold out is business-wide.** `products.sold_out_on` lives on the product, which belongs to the
    business, so marking a dish sold out stops it at every outlet for that IST day.
13. **A guest visit is an order, not a bill.** Visits count posted, not-cancelled invoices with that
    `customer_id`, but all split bills of one order (`order_bills`) are one visit. Spend adds up every bill.

---

## 2. Database

Migrations are applied by the owner, one file at a time, in this order. **Never edit an older
migration.** Never name a migration `*scheduler*` unless it is the scheduler file below.

| File | Owner | What |
|---|---|---|
| `20261208000100_restaurant_core.sql` | F-DB | modes, settings, permissions, roles, stations, menu columns, modifiers, tables, orders, KOTs, bills, RPCs, realtime |
| `20261208000200_message_outbox.sql` | F-NOTIFY | generic `message` notification template + `queue_message()` |
| `20261208000300_day_close.sql` | W1-DAYCLOSE | `day_closes`, day summary + close RPCs, night report |
| `20261208000400_guests.sql` | W2-GUESTS | guest stats + segments RPCs |
| `20261208000500_feedback.sql` | W2-FEEDBACK | `guest_feedback`, public submit, low-rating alert |
| `20261208000600_campaigns.sql` | W2-CAMPAIGNS | `campaigns`, `campaign_recipients`, send + opt-out |
| `20261208000700_loyalty.sql` | W2-LOYALTY | programme, rewards, points ledger, earn/redeem |
| `20261208000800_public_ordering.sql` | W2-QRORDER | QR / online ordering RPCs, UPI payment claim |
| `20261208000900_recipes.sql` | W2-RECIPES | recipes, consumption on sale, wastage, food cost |
| `20261208001000_menu_insights.sql` | W2-INSIGHTS | menu engineering RPC |
| `20261208001100_stock_transfers.sql` | W2-TRANSFERS | outlet-to-outlet transfers |
| `20261208001300_restaurant_dashboard.sql` | W2-DASHBOARD | restaurant home RPC |
| `20261208001200_restaurant_scheduler.sql` | W1-DAYCLOSE | (optional) nightly auto report via pg_cron — goes to `ekdum_scheduler.sql` |

Run order on a live project and the deploy rule ("migrations before code") are in `docs/RUNBOOK.md` §2.2.
None of these files is in `ekdum_schema.sql` / `ekdum_scheduler.sql` until `pnpm db:bundle` is run.

DB tests: `supabase/tests/09_restaurant_core`, `10_message_outbox`, `11_day_close`, `12_guests`,
`13_feedback`, `14_campaigns`, `15_loyalty`, `16_public_ordering`, `17_recipes`, `18_menu_insights`,
`19_stock_transfers`, `20_restaurant_dashboard` (`.test.ts`).

Every migration follows the house rules (see `00_migrations.test.ts`): RLS on every table; `revoke all
… from public, anon, authenticated` then explicit grants (never `all` to authenticated); every
function `revoke execute … from public, anon, authenticated` then grant only what is needed; every
`security definer` function has `set search_path = public, pg_temp`; every FK has a covering index
(except single-column `created_by`/`cancelled_by`/…); audit with `public.write_audit(...)`;
permission failures `raise exception 'Not allowed' using errcode = '42501'`; business-rule failures
`raise exception '<plain English message>' using hint = '<code>'`. Header: `-- Sethly · NN · Title`.

### 2.1 `20261208000100_restaurant_core.sql` (F-DB)

**businesses**
- `business_type text not null default 'retail' check (business_type in ('retail','restaurant','both'))`
- `fssai_number text check (fssai_number is null or fssai_number ~ '^[0-9]{14}$')`
- `create_business(p jsonb)` re-created to also read `p->>'business_type'` (default `retail`).

**outlets** (restaurant settings; update needs `settings.manage` as today)
- `kind text not null default 'shop' check (kind in ('shop','restaurant'))`
- `fssai_number text` (14 digits, same check) — falls back to the business number when null
- `service_mode text not null default 'counter' check (service_mode in ('counter','table','both'))`
- `service_charge_percent numeric(5,2) not null default 0 check (service_charge_percent between 0 and 20)`
- `kot_print_enabled boolean not null default false`
- `kds_alert_minutes integer not null default 10 check (kds_alert_minutes between 1 and 120)`
- `public_slug text unique check (public_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(public_slug) between 3 and 60)`
- `menu_public boolean not null default false` — the public QR menu `/m/{slug}` is live
- `qr_ordering text not null default 'off' check (qr_ordering in ('off','staff_accept','auto'))`
- `online_ordering boolean not null default false` — takeaway orders from `/m/{slug}` without a table
- `google_review_url text check (google_review_url is null or google_review_url ~ '^https://')`

**customers** (guest data used by several modules)
- `marketing_opt_in boolean not null default false`, `marketing_opt_in_at timestamptz` (stamped by a
  trigger exactly like `whatsapp_opt_in_at`), `birthday date`, `anniversary date`.

**stock_movements.movement_type** check is widened once, here, to add
`'consumption','consumption_reversal','wastage','transfer_out','transfer_in'` (used later by
recipes and transfers — later migrations must NOT touch this constraint).

**Permissions** (9 new; total 35). Group / label / sort:
| key | group | label | sort |
|---|---|---|---|
| `orders.take` | Restaurant | Take orders and send KOTs | 100 |
| `orders.void` | Restaurant | Cancel items after the KOT and give dishes free | 101 |
| `kitchen.use` | Restaurant | Use the kitchen and pickup screens | 102 |
| `menu.manage` | Restaurant | Manage the menu, add-ons, stations and sold-out | 103 |
| `tables.manage` | Restaurant | Manage tables, areas and table QR codes | 104 |
| `day.close` | Restaurant | Close the day and count cash | 105 |
| `guests.message` | Guests | Send WhatsApp offers to guests | 110 |
| `loyalty.manage` | Guests | Manage reward points and rewards | 111 |
| `feedback.view` | Guests | See guest ratings and feedback | 112 |

**Roles.** `roles.system_key` check widened to add `'captain','kitchen'`. `seed_system_roles` re-created:
- Owner: all permissions. Manager: all except `staff.manage`, `settings.manage` (now 33).
- Cashier: previous 8 + `orders.take`, `kitchen.use`, `day.close`.
- Dispatch: unchanged.
- **Captain** (new, max discount 0): `orders.take`, `products.view`, `customers.view`, `customers.manage`.
- **Kitchen** (new, max discount 0): `kitchen.use`, `products.view`.
- Backfill for existing businesses inside `set_config('ekdum.seeding','1',true)`: give owner/manager
  the new keys, cashier its 3 new keys, create Captain and Kitchen roles (rename a clashing custom role
  to `<name> (custom)` first).

**kitchen_stations** (business-scoped): `id, business_id, name (1..40), sort_order int default 0,
is_active bool default true, created_by, created_at, updated_at`; unique `(business_id, lower(name))`.
RLS: select `is_member`; insert/update/delete `has_perm(.., 'menu.manage')`.

**products** (menu columns)
- `food_type text check (food_type in ('veg','non_veg','egg'))` (null = not food / not shown)
- `description text check (description is null or length(description) <= 300)`
- `station_id uuid references kitchen_stations(id) on delete set null` (+ index)
- `is_menu_item boolean not null default false` — shown on the order screen and QR menu
- `variant_of uuid references products(id) on delete cascade` (+ index), `variant_label text`
  (1..40), `has_variants boolean not null default false`;
  check `(variant_of is null) = (variant_label is null)`; check `not (variant_of is not null and has_variants)`;
  a trigger rejects a `variant_of` that is in another business or is itself a variant.
  A parent with `has_variants = true` is a menu card only: it is never sold; the shop POS catalog
  (`lib/pos/load.ts`) and the order picker exclude it from direct sale.
- `menu_sort integer not null default 0`
- `sold_out_on date` — sold out for that IST date (`sold_out_on = ist_today()` means sold out now;
  it clears itself the next day).
- `product_categories.sort_order integer not null default 0`.

**modifier_groups**: `id, business_id, name (1..60), min_select int not null default 0 (>=0),
max_select int (null = no limit; check max_select is null or max_select >= greatest(min_select,1)),
sort_order, is_active, created_by, created_at, updated_at`; unique `(business_id, lower(name))`.
**modifiers**: `id, business_id, group_id → modifier_groups on delete cascade, name (1..60),
price_paise bigint not null default 0 (>=0), sort_order, is_active, created_at, updated_at`;
unique `(group_id, lower(name))`.
**product_modifier_groups**: `product_id → products cascade, group_id → modifier_groups cascade,
business_id, sort_order, primary key (product_id, group_id)` (+ index on group_id).
Groups attach to the **parent** dish when it has variants.
RLS for all three: select `is_member`; writes `menu.manage`; a guard keeps business ids consistent.

**dining_areas**: `id, business_id, outlet_id → outlets restrict, name (1..40), sort_order,
is_active, created_by, created_at, updated_at`; unique `(outlet_id, lower(name))`.
**dining_tables**: `id, business_id, outlet_id, area_id → dining_areas on delete set null, name
(1..20), seats smallint default 4 (1..50), sort_order, is_active, qr_token text not null unique
default public.random_token(), created_by, created_at, updated_at`; unique `(outlet_id, lower(name))`.
RLS: select `is_member(business_id) and can_access_outlet(outlet_id)`; writes
`has_perm(.., 'tables.manage') and can_access_outlet(outlet_id)`. Guard: outlet belongs to the business.

**kots**: `id, business_id, outlet_id, order_id → orders cascade, kot_date date not null default
ist_today(), kot_no int not null, created_by, created_at, printed_at timestamptz`;
unique `(outlet_id, kot_date, kot_no)`.

**orders**
```
id uuid pk, business_id, outlet_id,
order_date date not null default public.ist_today(),
order_no integer not null,                       -- daily per outlet; also the pickup token
order_type text not null check (order_type in ('dine_in','takeaway','delivery')),
channel text not null check (channel in ('counter','captain','qr','online','phone')),
status text not null default 'open' check (status in ('pending','open','billed','settled','cancelled')),
table_id uuid references dining_tables(id) on delete set null,
guests smallint check (guests between 1 and 99),
customer_id uuid references customers(id) on delete set null,
customer_name text (<=100), customer_phone text (E.164 '^\+91[6-9][0-9]{9}$'),
delivery_address text (<=400), note text (<=300),
discount jsonb,                                   -- null | {"kind":"amount","paise":n} | {"kind":"percent","percent":n}
service_charge_percent numeric(5,2) not null default 0,
captain_id uuid references auth.users(id) on delete set null,
ready_at timestamptz, handed_over_at timestamptz, billed_at timestamptz, settled_at timestamptz,
payment_claimed_at timestamptz,                   -- guest tapped "I have paid by UPI" (QR flow)
cancelled_at timestamptz, cancelled_by uuid references auth.users(id), cancel_reason text,
public_token text not null unique default public.random_token(),
client_uuid uuid not null unique,
created_by, created_at, updated_at,
unique (outlet_id, order_date, order_no)
```
Partial unique index: one active order per table —
`(table_id) where table_id is not null and status in ('pending','open','billed')`.

**order_items**
```
id uuid pk, order_id → orders cascade, business_id, outlet_id,
product_id uuid references products(id) on delete restrict,   -- null = open item
name text not null (1..200), variant_label text,
unit_price_paise bigint not null (>=0), price_includes_tax boolean not null,
gst_rate numeric(5,2) not null, cess_rate numeric(5,2) not null default 0,
hsn_code text, unit_code text not null,
quantity numeric(12,3) not null check (quantity > 0),
modifiers jsonb not null default '[]',   -- [{modifier_id, group_id, name, price_paise}] snapshot
note text (<=200),
station_id uuid references kitchen_stations(id) on delete set null,
status text not null default 'new' check (status in ('pending','new','sent','preparing','ready','served','void')),
kot_id uuid references kots(id) on delete set null,
bill_no smallint not null default 1 check (bill_no between 1 and 20),
is_comp boolean not null default false, comp_reason text,
void_reason text, voided_by uuid references auth.users(id), voided_at timestamptz,
sent_at, ready_at, served_at timestamptz,
client_uuid uuid unique,
created_by, created_at, updated_at
```
**order_bills** (settlement link; one row per split bill)
```
id, business_id, outlet_id, order_id → orders cascade, bill_no smallint (1..20),
client_uuid uuid not null unique default gen_random_uuid(),   -- passed to postInvoice → retries return the same invoice
invoice_id uuid references sales_invoices(id) on delete restrict,
created_at, updated_at, unique (order_id, bill_no)
```
**restaurant_counters** (`outlet_id, kind ('order'|'kot'), counter_date, last_value`, PK all three):
RLS on, no policies, service_role only. `next_restaurant_number(p_outlet_id uuid, p_kind text) returns
integer` — internal (revoked from authenticated).

RLS for orders / order_items / kots / order_bills: **select only** for authenticated:
`is_member(business_id) and can_access_outlet(outlet_id) and (has_perm(..,'orders.take') or
has_perm(..,'kitchen.use') or has_perm(..,'sales.create') or has_perm(..,'sales.view_all'))`.
All writes go through the RPCs below.

Realtime (guarded so PGlite and projects without the publication still work):
```sql
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.orders, public.order_items, public.kots;
  end if;
end $$;
```

**RPCs** — all `security definer set search_path = public, pg_temp`, check permissions with
`has_perm(business, perm)` + `can_access_outlet(outlet)` on the caller (`auth.uid()`), granted to
`authenticated` only. Hints (`using hint = …`) let the UI show friendly messages.

| Function | Perm | Behaviour |
|---|---|---|
| `open_order(p jsonb) returns jsonb` | `orders.take` | `p`: `client_uuid, outlet_id, order_type, channel ('counter'\|'captain'\|'phone'), table_id?, guests?, customer_id?, customer_name?, customer_phone?, delivery_address?, note?`. Idempotent on `client_uuid` (returns the existing order). Outlet must be active and `kind='restaurant'`. A table must belong to the outlet and be active; busy table → hint `table_busy`. `order_no` from the counter. `service_charge_percent` = outlet's value for `dine_in`, else 0. `captain_id = auth.uid()` for channel `captain`. Returns `{id, order_no, public_token}`. |
| `add_order_items(p_order_id uuid, p_items jsonb) returns jsonb` | `orders.take` | Order must be `open` or `pending` (billed → hint `order_billed`; settled/cancelled → hint `order_closed`). Each item: `{product_id?, quantity, modifier_ids?: uuid[], note?, bill_no?, client_uuid?, name?, unit_price_paise?, gst_rate?}`. Catalog item: same business, active, `has_variants = false`, not sold out today (hint `sold_out`); snapshot name (with variant label), price, GST, cess, HSN, unit, station. Modifiers: active, in a group attached to the product (or its parent), min/max per group enforced (hint `modifiers_invalid`); snapshot `[{modifier_id, group_id, name, price_paise}]`. Open item (`product_id` null): needs `sales.price_override` or `menu.manage`; `name` + `unit_price_paise` required; `gst_rate` must be an active `gst_rates.rate`; unit `NOS`. New items get status `new` (or `pending` when the order is `pending`). Items with an existing `client_uuid` are skipped (idempotent). Returns `{item_ids: uuid[]}`. |
| `update_order_item(p_item_id uuid, p_quantity numeric, p_note text) returns void` | `orders.take` | Only while the item is `new`/`pending`. |
| `remove_order_item(p_item_id uuid) returns void` | `orders.take` | Deletes a `new`/`pending` item. Sent items must be voided. |
| `void_order_item(p_item_id uuid, p_reason text) returns void` | `orders.void` | Item `sent..served`; reason ≥ 3 chars; sets `void`, `void_reason`, `voided_by`, `voided_at`; audit `order.item_voided`. |
| `comp_order_item(p_item_id uuid, p_comp boolean, p_reason text) returns void` | `orders.void` | Marks/unmarks a free dish; reason ≥ 3 chars when comping; audit `order.item_comped`. Order must be open/billed. |
| `send_kot(p_order_id uuid) returns jsonb` | `orders.take` | All `new` items → one KOT (`kot_no` from the counter), status `sent`, `kot_id`, `sent_at`. Nothing new → hint `nothing_to_send`. A `pending` order becomes `open`. Returns `{kot_id, kot_no, item_count}`. |
| `set_item_status(p_item_ids uuid[], p_status text) returns void` | `kitchen.use` or `orders.take` | Allowed: `sent→preparing`, `sent/preparing→ready`, `ready→preparing` (recall), `ready→served`. Sets `ready_at`/`served_at`. After the update, an order whose non-void sent items are all `ready`/`served` gets `orders.ready_at = now()` (cleared again on recall). |
| `hand_over_order(p_order_id uuid) returns void` | `orders.take` or `kitchen.use` | `handed_over_at = now()`, ready items → `served` (pickup screen clears). |
| `move_order(p_order_id uuid, p_table_id uuid) returns void` | `orders.take` | Target table same outlet, free (hint `table_busy`). Null table = takeaway shelf. |
| `merge_orders(p_from_order_id uuid, p_into_order_id uuid) returns void` | `orders.take` | Both `open`, same outlet: items move, `from` → `cancelled` with reason `Merged into #n`; audit `order.merged`. |
| `update_order(p_order_id uuid, p jsonb) returns void` | `orders.take` | Updates any of `guests, order_type, customer_id, customer_name, customer_phone, delivery_address, note, discount, service_charge_percent`. `discount` needs `sales.discount`. `service_charge_percent` may only be set to 0 or back to the outlet's value. Not when settled/cancelled. |
| `set_item_bill(p_item_ids uuid[], p_bill_no smallint) returns void` | `orders.take` | Split by item: which bill each item goes on. |
| `set_order_billed(p_order_id uuid, p_billed boolean) returns void` | `orders.take` | `open → billed` (check printed, `billed_at`), `billed → open` (reopen). |
| `cancel_order(p_order_id uuid, p_reason text) returns void` | `orders.take`; `orders.void` if any item was sent | Not settled; reason ≥ 3; audit `order.cancelled`. |
| `accept_order(p_order_id uuid) returns void` | `orders.take` | `pending → open`, `pending` items → `new`. |
| `reject_order(p_order_id uuid, p_reason text) returns void` | `orders.take` | `pending → cancelled`; audit `order.rejected`. |
| `ensure_order_bill(p_order_id uuid, p_bill_no smallint) returns uuid` | `sales.create` | Order `open`/`billed`; creates the `order_bills` row if missing; returns its `client_uuid`. |
| `link_order_bill(p_order_id uuid, p_bill_no smallint, p_invoice_id uuid) returns jsonb` | `sales.create` | The invoice must belong to the business and outlet **and have `client_uuid = order_bills.client_uuid`**. Sets `invoice_id` (idempotent). When every `bill_no` that has non-void items is linked: order → `settled`, `settled_at = now()`. Returns `{settled: boolean}`. |
| `set_sold_out(p_product_ids uuid[], p_sold_out boolean) returns void` | `menu.manage` or `kitchen.use` | Sets / clears `sold_out_on = ist_today()`; for a parent dish also its variants. |

**As built (beyond the table above):**
- `add_order_items`: at most 100 items per call and 250 non-void items per order (hint `too_many_items`,
  keeps a bill under the 300-line posting limit). A retry returns the ids of the items it skipped; the same
  `client_uuid` on another order raises hint `invalid`. A required add-on group with no active add-on is
  skipped (matches the order screen, which hides it). Open items: `hsn_code` null, unit `NOS`, cess 0,
  `price_includes_tax` optional (default true).
- `update_order_item`: a null quantity keeps it; a null or blank note clears it.
- `open_order` / `move_order` accept a table only for `dine_in` (hint `invalid`). `update_order` switching
  away from dine-in clears the table and the service charge; back to dine-in restores the outlet's value. A
  **percent** discount is checked against the caller's limit at once (hint `discount_over_limit`); an
  **amount** discount only when the bill is posted.
- `cancel_order` / `reject_order` void every unserved item with reason `Order cancelled: …` /
  `Order rejected: …`; day close and the dashboard count those with the cancelled orders, not as item voids.
- `hand_over_order` serves only `ready` items. `mark_kot_printed(p_kot_id uuid) returns void`
  (`orders.take` or `kitchen.use`) sets `kots.printed_at` once, when the KOT print page opens. KOTs sent
  automatically for QR guests are not printed by any device.
- Once any split bill is paid (`restaurant_bill_paid`): items on a paid bill cannot be changed, removed,
  voided, comped or moved (hint `bill_paid`); `update_order` refuses a discount or service charge change
  (hint `bill_paid`); `cancel_order` refuses (hint `order_part_paid`, finish settling instead).
- Reopening a printed check (`set_order_billed(false)`) is not audited. Cancelling a linked invoice from Sales
  leaves the order `settled`: reports count invoices, not orders.
- `random_token()` is granted to `authenticated`, because staff insert `dining_tables` directly and the
  `qr_token` default calls it.
- Locks: order row first, then items; two orders in a merge in uuid order; dining table row locks in
  `open_order` / `move_order`; an advisory lock on `open_order`'s `client_uuid`. Reasoned, not load-tested
  (PGlite has one connection).

### 2.2 `20261208000200_message_outbox.sql` (F-NOTIFY)

- `notification_jobs.dedupe_key text` + unique index `(business_id, dedupe_key) where dedupe_key is not null`.
- New template **`message`**. Payload (jsonb):
```json
{ "kind": "night_report|feedback_alert|campaign|loyalty|order_ready|generic",
  "subject": "Email subject", "text": "Plain text body (email text part and WhatsApp text)",
  "html": null, "business_name": "Brew & Bun", "brand_color": "#191D3D",
  "consent": "none|transactional|marketing", "customer_id": null,
  "meta_template": null }
```
  `consent`: `none` = staff/owner recipient; `transactional` = guest, needs `customers.whatsapp_opt_in`
  for WhatsApp; `marketing` = guest, needs `customers.marketing_opt_in` (re-checked at send time).
  `meta_template`: `{ "name_env": "META_WA_CAMPAIGN_TEMPLATE_NAME", "params": ["…"] }` — for the Meta
  provider (business-initiated WhatsApp needs an approved template); without it Meta jobs fail
  permanently with a clear message. Mock and Evolution send `text`.
- `public.queue_message(p_business_id uuid, p_channel text, p_recipient text, p_payload jsonb,
  p_related_table text default null, p_related_id uuid default null, p_actor uuid default null,
  p_dedupe_key text default null) returns uuid` — security definer, **service_role only** (other
  security-definer SQL may call it). Returns null (and inserts nothing) when the business has that
  channel switched off, the recipient is blank, or the dedupe key already exists.
- As built, `queue_message` also returns null when guest consent is missing at queue time, the customer
  belongs to another business, or the recipient is over 254 characters (callers cannot tell which).
  WhatsApp text over 4,096 characters is queued and then failed for good by the worker. `payload.html` is
  rendered unescaped: escape anything a person typed. Meta sends only the template and its parameters
  (body parameters only, one language for all); without the template the job fails for good with "No
  approved WhatsApp template is set up for this message". Templates per message: `docs/RUNBOOK.md` §5.4.
- TS: `lib/notifications/message.ts` → `queueMessage(admin, {...}): Promise<string | null>`;
  the worker dispatches by template (`invoice_receipt` unchanged, `message` new); providers gain
  `sendMessage({to, text, metaTemplate?})`. Modules **only queue `message` jobs** and call
  `sendSoon()` (`lib/notifications/actions.ts`); they never edit `lib/notifications/*` or `lib/providers/*`.
  Public pages with no signed-in user (guest ratings, QR orders, the stop link) import `sendSoon` from
  `lib/notifications/send-soon.ts` instead; the one in `actions.ts` only runs for a signed-in user.

### 2.3 Later migrations (wave 1 / wave 2) — final signatures

Every function below is `security definer set search_path = public, pg_temp`, checks its permission and
outlet access itself, and is granted to `authenticated` unless it says **service_role** (called only by
server code, usually from a public page). Hints (`using hint = …`) let the UI show friendly messages.

**Day close** (`20261208000300`, W1-DAYCLOSE) — table `day_closes` (one per outlet per IST date; a stored
snapshot of the summary plus the cash count; a trigger makes a closed day unchangeable).
| Function | Perm | Behaviour |
|---|---|---|
| `day_close_summary(p_outlet_id uuid, p_date date) returns jsonb` | `day.close` or `reports.view` | Bills by `invoice_date`, payments by `received_on`, orders / item voids / free dishes by `order_date`. Expected cash = cash on bills + cash tab collections − cash refunds on credit notes (no opening float). Discounts by bill creator, voids by who voided, comps by the last `order.item_comped` audit actor. Top 5 dishes from posted bills. |
| `close_day(p_outlet_id uuid, p_date date, p_counted_cash_paise bigint, p_note text) returns uuid` | `day.close` | Any outlet kind, today or past (future refused). Saves the row, audits `day.closed`, queues the night report to the business email and the business mobile on WhatsApp (Indian mobiles only) through `queue_message`. |
| `queue_auto_night_reports(p_date date default null) returns integer` | **service_role** | For the scheduler (23:45 IST): a "not counted yet" report for every active restaurant outlet that billed that day but was not closed. Separate dedupe key from the close report. |

**Guests** (`20261208000400`, W2-GUESTS) — read-only.
| Function | Perm | Behaviour |
|---|---|---|
| `guest_stats(p_customer_id uuid) returns jsonb` | `customers.view` | Visits, spend, avg bill (spend per visit), first / last visit, top 3 favourites (sizes count for their main dish), usual days and time band (IST, from `created_at`). |
| `guest_segment_counts(p_business_id uuid, p_outlet_id uuid default null) returns jsonb` | `customers.view` or `guests.message` | Count per segment; no names or numbers. |
| `guest_segment_members(p_business_id uuid, p_segment text, p_outlet_id uuid default null, p_limit int default 500) returns table(customer_id uuid, name text, phone text, last_visit date, visits int, spend_paise bigint, marketing_opt_in boolean)` | `customers.view` | |
| `guest_list(p_business_id uuid, p_segment text default 'all', p_outlet_id uuid default null, p_search text default null, p_offset int default 0, p_limit int default 25) returns jsonb` | `customers.view` | `{total, rows}` with both consents, birthday and next birthday. |
| `guest_segment_members_for(p_actor uuid, p_business_id uuid, p_segment text, p_outlet_id uuid default null, p_limit int default 500)` | **service_role** | For sending offers (max 10,000 rows). Never show its rows to a user without `customers.view`. |

Segments: `all` (every customer; with an outlet filter, guests who had a bill there), `slipping_away`
(≥ 2 visits, none in the last 30 days), `new_this_month` (first visit this IST month), `regulars` (≥ 4
visits in 60 days), `big_spenders` (≥ ₹2,000 in 30 days), `birthdays_this_week` (today + 6 days). A visit is
a posted, not-cancelled bill with that `customer_id`; the split bills of one order are one visit (§1.13).
Only bills at outlets the caller can open count. Credit notes are not taken off spend.

**Feedback** (`20261208000500`, W2-FEEDBACK) — table `guest_feedback` (one per bill).
| Function | Perm | Behaviour |
|---|---|---|
| `submit_invoice_feedback(p_token text, p_rating int, p_comment text default null) returns jsonb` | **service_role** | From the public bill page `/i/[token]`. Posted, not-cancelled bills of restaurant outlets only (hint `feedback_closed`); first rating within 30 days, changeable for 24 hours. Returns the outlet's Google review link for **every** rating (no review gating). 1–3 stars queues one alert per bill to the manager (outlet mobile, else business mobile, on WhatsApp; business email); without a note it waits 2 minutes; raising the rating above 3 before it is sent deletes it. |
| `feedback_summary(p_business_id uuid, p_outlet_id uuid default null, p_from date default null, p_to date default null) returns jsonb` | `feedback.view` | Average (2 decimals), counts, `low_count`. Dates = IST date of the first rating. |
| `feedback_list(p_business_id uuid, p_outlet_id uuid default null, p_from date default null, p_to date default null, p_low_only boolean default false, p_limit int default 25, p_offset int default 0) returns jsonb` | `feedback.view` | Bill number and guest name; full phone only with `customers.view`. |

**Campaigns / WhatsApp offers** (`20261208000600`, W2-CAMPAIGNS) — tables `campaigns`,
`campaign_recipients` (read-only for staff; the stop-link token column is never granted).
| Function | Perm | Behaviour |
|---|---|---|
| `campaign_audience(p_business_id uuid, p_outlet_id uuid default null) returns jsonb` | `guests.message` | Per segment: guests, how many said yes, how many skipped as recent; the daily limit and the sender line. |
| `send_campaign(p jsonb) returns jsonb` | `guests.message` | `p`: `client_uuid, business_id, outlet_id?, segment, name, message, channel ('whatsapp'\|'whatsapp_email'), app_url`. Only guests with `marketing_opt_in` and a phone; ≤ 1,000 guests; ≤ 3 offers per business per IST day (hint `too_many_campaigns`, stopped offers count); a guest who got an offer in the last 24 h is skipped. `{name}` → first name; every text ends with the business / outlet and `To stop offers: <app_url>/u/<token>`. Queued with consent `marketing` (re-checked at send). Idempotent on `client_uuid`; audited `campaign.sent`. |
| `campaign_list(p_business_id uuid, p_offset int default 0, p_limit int default 25) returns jsonb` | `guests.message` | Sent offers with sent / waiting / failed and "came back" (a posted bill within 14 days of the offer). |
| `campaign_stats(p_campaign_id uuid) returns jsonb` | `guests.message` | Figures for one offer. |
| `campaign_recipient_list(p_campaign_id uuid, p_offset int default 0, p_limit int default 50) returns jsonb` | `guests.message` | Phones always masked; names only with `customers.view`. |
| `cancel_campaign(p_campaign_id uuid) returns jsonb` | `guests.message` | "Stop sending": takes back messages not sent yet; audited `campaign.cancelled`. |
| `campaign_unsubscribe_info(p_token text) returns jsonb`, `unsubscribe_marketing(p_token text) returns jsonb` | **service_role** | The public stop page `/u/[token]`: opening shows the page, the guest's tap opts out (`marketing_opt_in` off, audited, safe to repeat). Bills on WhatsApp are not affected. |

A trigger on `notification_jobs` marks an offer `sent` when its last message is done.

**Loyalty / reward points** (`20261208000700`, W2-LOYALTY) — tables `loyalty_programs` (one per business,
off by default, 20 points per ₹100, expiry 12 months), `loyalty_rewards` (one per dish or size, never a
main dish with sizes), `loyalty_ledger` (append-only; the balance is `sum(delta)`; kinds earn, reverse,
redeem, refund, adjust, expire).
| Function | Perm | Behaviour |
|---|---|---|
| `loyalty_balance(p_customer_id uuid) returns jsonb` | `customers.view` or `orders.take` | `{points, expiring_soon, next_reward, last_activity, expires_on, expired_points, earned_total, redeemed_total, available_rewards}`. |
| `redeem_reward(p_order_id uuid, p_reward_id uuid, p_client_uuid uuid default null) returns jsonb` | `orders.take` | Order open or billed; guest from the order, else found by the order's phone (and set on the order). Adds the dish as a free (comp) item, quantity 1, reason `Reward: <dish> (N pts)`, on bill 1 or the first unpaid bill, status `new`. Hints `not_enough_points, no_guest, loyalty_off, reward_unavailable, sold_out, order_closed, order_pending, bill_paid`. |
| `adjust_points(p_customer_id uuid, p_delta int, p_note text) returns jsonb` | `loyalty.manage` | Reason required; cannot go below 0; audited. |
| `loyalty_overview(p_business_id uuid) returns jsonb` | `loyalty.manage` | Tiles, top guests, recent activity (names / phones only with `customers.view`). |

Earning is a trigger on `order_bills` when `invoice_id` is set: `floor(total_paise × points_per_100 / 10000)`
(₹412 at 20 → 82). Only restaurant bills earn (the shop POS does not); tab bills earn when settled; a
cancelled invoice writes `reverse` (the balance may go below 0). Removing, voiding or charging a reward dish,
or cancelling its order, refunds once. Expiry is lazy (written the next time points move). Earning never
blocks a payment (errors become a warning). After earning, one WhatsApp per order (consent `transactional`,
dedupe `loyalty:<invoice>`).

**Public ordering** (`20261208000800`, W2-QRORDER) — all **service_role**, called from `/m/[slug]` and
`/o/[token]` through rate-limited server actions.
| Function | Behaviour |
|---|---|
| `place_public_order(p jsonb) returns jsonb` | `p`: `client_uuid, slug, table_token?, items: [{product_id, quantity (1–99), modifier_ids?, note?}] (≤ 30), guest: {name?, phone?, whatsapp_opt_in?, marketing_opt_in?}, note?`. The outlet comes from the slug (menu live, active, restaurant); a table token must be a table **of that outlet**. Prices, GST, add-ons and stations come from the menu exactly as in `add_order_items`. Table QR with `qr_ordering = staff_accept`: free table → new `pending` order; open order → dishes join it unsent (`new`). `auto`: free table → new `open` order and a KOT; open order → dishes join and go to the kitchen at once (only the guest's dishes). A `pending` or `billed` order on the table → hint `table_busy`. Web menu without a table (`online_ordering`): takeaway, always `pending`, phone required. The guest is found or added by +91 phone; consent is only ever switched on; a saved customer is never renamed. Retries with the same `client_uuid` return the same order. |
| `public_order_status(p_token text) returns jsonb` | What the guest page needs (no phones, notes or staff names); the table token only while the order is accepted and the menu is live. |
| `claim_upi_payment(p_token text) returns jsonb` | Sets `payment_claimed_at` once, only on `open` / `billed` orders and only when the business has a UPI ID (hint `upi_off`). Staff still confirm the money when they settle. |

Hints: `invalid, menu_unavailable, ordering_off, table_invalid, table_busy, cart_empty, too_many_items,
name_required, phone_required, phone_invalid, item_unavailable, choose_variant, sold_out,
modifiers_invalid, not_found, not_accepted, order_settled, order_closed, upi_off`.

**Recipes, food cost, wastage** (`20261208000900`, W2-RECIPES) — table `recipe_items` (on a dish or one
size; a size without its own recipe uses its main dish's; quantities in the ingredient's stock unit, or g /
ml for kg / L items).
| Function | Perm | Behaviour |
|---|---|---|
| `save_recipe(p_product_id uuid, p_items jsonb) returns integer` | `menu.manage` | `p_items`: `[{ingredient_id, quantity, unit_code}]`; replaces the recipe; audited `menu.recipe_saved`. |
| `log_wastage(p_outlet_id uuid, p_product_id uuid, p_quantity numeric, p_reason text, p_note text default null) returns uuid` | `inventory.adjust` | A `wastage` movement on a tracked item (reasons expired, spilled, burnt, over-prepared, other); never blocked by the negative-stock rule; audited. |
| `food_cost_report(p_business_id uuid, p_outlet_id uuid, p_from date, p_to date) returns jsonb` | `reports.view` **and** `products.view_cost` | Cost per dish at today's purchase prices (`product_costs`), against what it sold for; ≤ 366 days (hint `range_too_long`). |

Triggers: every posted bill line with a product takes its ingredients out of stock (`consumption`, rounded
to 0.001 of the stock unit, never blocks a sale: a failure is only a server warning); cancelling the bill puts
them back (`consumption_reversal`); credit notes do not. Comps, rewards and paid add-ons are manual lines and
use no ingredients. One level deep (no sub-recipes).

**Menu insights** (`20261208001000`, W2-INSIGHTS) — `menu_insights(p_business_id uuid, p_outlet_id uuid,
p_from date, p_to date) returns jsonb`, `reports.view` (+ outlet access when given; costs and margins only
with `products.view_cost`). Per dish (sizes grouped under the main dish): portions per day and margin %
after the recipe cost, classed `star`, `profitable_slow`, `popular_low_profit`, `neither` or `unknown`
against the menu's averages. Only catalog lines of posted bills count.

**Stock transfers** (`20261208001100`, W2-TRANSFERS) — tables `stock_transfers`, `stock_transfer_items`,
`stock_transfer_counters` (read-only for staff; outlet and product names copied on).
| Function | Perm | Behaviour |
|---|---|---|
| `post_stock_transfer(p jsonb) returns jsonb` | `inventory.adjust` + access to **both** outlets | `p`: `client_uuid, from_outlet_id, to_outlet_id, items: [{product_id, quantity}], note?`. Posted at once in one transaction (`transfer_out` / `transfer_in`), no "in transit"; both outlets active; the sales negative-stock rule (hint `insufficient_stock`); numbered per business; idempotent on `client_uuid`. |
| `cancel_stock_transfer(p_transfer_id uuid, p_reason text) returns void` | `inventory.adjust` + both outlets | Writes the opposite movements with a "Cancelled …" note; allowed while the destination's stock rule holds. |

**Restaurant dashboard** (`20261208001300`, W2-DASHBOARD) — `restaurant_dashboard(p_outlet_id uuid,
p_date date default null) returns jsonb`, `dashboard.view` + outlet access. One outlet, one IST day: sales
against the same weekday last week (and "up to this time" today), orders by type and channel, running
orders and occupied tables (always live), kitchen times and late tickets (`kds_alert_minutes`), top dishes
(order items + shop-screen lines, live during the shift), guests (new = first bill at the business), items
cancelled after the KOT, cancelled orders, free dishes, payment mix including tabs. Item values are the
menu value, as on Day close.

**Scheduler** (`20261208001200`, W1-DAYCLOSE) — cron job `ekdum-night-report` at `15 18 * * *` UTC
(23:45 IST) → `queue_auto_night_reports()`. Bundled into `ekdum_scheduler.sql`; not run in PGlite.

---

## 3. Shared TypeScript (foundation)

| File | Owner | Exports |
|---|---|---|
| `lib/auth/permissions.ts` | F-SHELL | 9 new keys appended to `PERMISSIONS` |
| `lib/types/db.ts` | F-SHELL | `Business.business_type`, `Business.fssai_number`; `Outlet` restaurant columns; `Role.system_key` + captain/kitchen; `Customer` new columns; `Product` menu columns |
| `lib/restaurant/types.ts` | F-LIB | `OrderStatus, ItemStatus, OrderType, OrderChannel, FoodType, OrderRow, OrderItemRow, KotRow, OrderBillRow, DiningTableRow, DiningAreaRow, KitchenStationRow, ModifierGroupRow, ModifierRow, ItemModifier, OrderDiscount, MenuDish, MenuVariant, MenuCategory, OrderMenu` |
| `lib/restaurant/labels.ts` | F-LIB | `ORDER_STATUS`, `ITEM_STATUS`, `ORDER_TYPE`, `CHANNEL`, `FOOD_TYPE` label/tone maps |
| `lib/restaurant/bill.ts` (+ `bill.test.ts`) | F-LIB | `computeOrderBill(items, opts)` → `{ lines: SaleLineInput[], totals, serviceChargePaise, compCount, ... }` — the only place that turns order items into invoice lines (dish lines, priced add-on lines, ₹0 comp lines, bill discount spread into line discounts, service charge line). Used by the check print, the settle screen and the settle action, so the totals always match `postInvoice`. |
| `lib/restaurant/realtime.ts` | F-LIB | `"use client"` `useOutletLive({ outletId, tables, onChange, pollMs? })` → `{ live: boolean }` |
| `lib/restaurant/queries.ts` | F-LIB | `server-only` loaders: `loadOrder(ctx, id)`, `loadActiveOrders(ctx, outletId)`, `loadTables(ctx, outletId)`, `loadStations(ctx)`, `loadOrderMenu(ctx, outletId)`, `loadKitchenTickets(ctx, outletId, stationId?)` |
| `lib/validation/restaurant.ts` | F-LIB | Zod schemas for every RPC input |
| `lib/restaurant/actions.ts` | F-LIB | `"use server"` thin wrappers around every RPC in §2.1 except `ensure_order_bill`/`link_order_bill` (settle owns those): `openOrderAction, addOrderItemsAction, updateOrderItemAction, removeOrderItemAction, voidOrderItemAction, compOrderItemAction, sendKotAction, setItemStatusAction, handOverOrderAction, moveOrderAction, mergeOrdersAction, updateOrderAction, setItemBillAction, setOrderBilledAction, cancelOrderAction, acceptOrderAction, rejectOrderAction, setSoldOutAction` — each `runAction(schema, input, {perm}, …)` → `unwrap(ctx.supabase.rpc(...))` → `revalidatePath`. |
| `components/restaurant/veg-mark.tsx` | F-SHELL | `<VegMark type size? />` — the Indian veg (green) / non-veg (red/brown) / egg (yellow) square-dot mark |
| `components/shared/status-badge.tsx` | F-SHELL | statuses `open, billed, settled, new, sent, preparing, ready, served, void` added |
| `components/app/nav.ts`, `bottom-nav.tsx`, `sidebar-nav.tsx`, `topbar.tsx`, `app/app/(shell)/layout.tsx` | F-SHELL | `NavItem.only?: 'shop' \| 'restaurant'`; `ShellData.outletKind`; restaurant nav items (below); centre button "New order" → `/app/orders/new` on restaurant outlets |
| `lib/auth/context.ts` | F-SHELL | `homePathFor`: restaurant outlet → dashboard (if `dashboard.view`) → `/app/orders` (`orders.take`) → `/app/kitchen` (`kitchen.use`) → existing chain |
| `lib/settings/nav.ts` | F-SHELL | `{ href: "/app/settings/restaurant", label: "Restaurant" }` |
| `lib/settings/audit.ts` | F-SHELL | `order.*` labels and an `order` group |

**Restaurant nav items** (shown when the active outlet is a restaurant; `only: 'restaurant'`):
| href | label | group | perms |
|---|---|---|---|
| `/app/orders` | Orders | Sell | `orders.take` |
| `/app/kitchen` | Kitchen | Sell | `kitchen.use` |
| `/app/day-close` | Day close | Sell | `day.close` |
| `/app/menu` | Menu | Stock | `menu.manage`, `products.view` |
| `/app/tables` | Tables & QR | Business | `tables.manage` |
| `/app/guests` | Guests | People | `customers.view` |
| `/app/feedback` | Feedback | People | `feedback.view` |
| `/app/campaigns` | WhatsApp offers | People | `guests.message` |
| `/app/loyalty` | Rewards | People | `loyalty.manage` |
Shown for every outlet kind: `/app/transfers` Transfers (Stock, `inventory.adjust`).
Phone bottom bar on a restaurant outlet prefers `/app/orders`, `/app/kitchen`, `/app/menu`, `/app/dashboard`
(with the centre "New order" button there is room for Orders, Kitchen, Menu; Home is under More or the logo).
As built: Shipments is shop-only; Customers stays visible next to Guests (tabs and dues live there);
`/app/wastage` has no nav entry (reached from the Menu header and Food cost); the settings Restaurant tab
shows when the business type is restaurant / both or any outlet is a restaurant.

**Module code (as built).** Each module keeps its pure logic (unit-tested) next to server-only loaders
and `"use server"` actions:

| Folder | What |
|---|---|
| `lib/restaurant/` | foundation (above): types, labels (`itemDisplayName`, `orderTitle`), `bill.ts`, realtime, queries, actions |
| `lib/orders/`, `components/orders/` | order board, new order, order screen, KOT slip |
| `lib/settle/`, `components/settle/` | check, split bills, discount, service charge, payments, settle action (`send_kot` → `ensure_order_bill` → `postInvoice` → `link_order_bill`) |
| `lib/kitchen/`, `components/kitchen/` | kitchen screen tickets, pickup screen, sold-out panel |
| `lib/menu/`, `components/menu/`, `lib/validation/menu.ts` | dish editor (size sync planner), add-ons, stations, starter menus (`MENU_PACKS`, `addMenuPackAction`) |
| `lib/tables/`, `components/tables/`, `lib/validation/tables.ts`, `lib/validation/restaurant-settings.ts` | areas, tables, QR tokens and sheet, restaurant settings, outlet mode switch |
| `lib/public-menu/`, `components/public-menu/` | public QR menu (`loadPublicMenu`, `loadPublicTable`) |
| `lib/public-order/`, `components/public-order/` | guest cart, order placing, order status page, UPI link |
| `lib/day-close/`, `components/day-close/` | day close |
| `lib/guests/`, `lib/feedback/`, `lib/campaigns/`, `lib/loyalty/` (+ `components/…`) | guests, ratings, WhatsApp offers, reward points |
| `lib/recipes/`, `components/recipes/`, `lib/transfers/`, `components/transfers/` | recipes, food cost, wastage, stock transfers |
| `lib/insights/`, `components/insights/` | menu insights: what's selling and what isn't |
| `lib/reports/restaurant-dashboard.ts`, `components/dashboard/restaurant-*` | restaurant home |
| `lib/notifications/message.ts`, `send-soon.ts` | the `message` outbox job and the public-page sender |

---

## 4. Routes and screens

| Route | Owner | Notes |
|---|---|---|
| `/app/menu` (+ `/new`, `/[id]`, `/modifiers`, `/stations`) | W1-MENU | shell; dishes by category, sizes, add-ons, station, veg mark, photo, sold-out toggles |
| `/app/orders` | W1-ORDERS | full-screen board: tables by area (free / occupied with timer + running total / check printed), counter & takeaway orders with token, pending QR orders (accept / reject) |
| `/app/orders/new` | W1-ORDERS | quick create (type, table, guests) → redirect to the order |
| `/app/orders/[id]` | W1-ORDERS | order screen: menu picker (categories, search, veg filter, sizes + add-ons dialog, notes), lines, Send KOT, void/comp with reason, move/merge, customer, print KOT, "Bill" → settle |
| `/app/orders/[id]/kot/[kotId]/print` | W1-ORDERS | thermal KOT slip |
| `/app/orders/[id]/settle`, `/app/orders/[id]/check` | W1-SETTLE | check print ("Not a tax invoice", UPI QR with the amount; `?bill=n` one split bill, `?format=thermal_58`, `?print=0` preview without marking billed), split by whole line, discount, service charge on/off, payments (cash, UPI, card, tab, split), WhatsApp/email receipt, rewards panel, success → print invoice. Pay-first: unsent dishes go to the kitchen before posting (§1.11). |
| `/app/kitchen` | W1-KITCHEN | full-screen KDS, station filter (items with no station show on every station), live, late tickets orange, bump / recall, sold-out panel |
| `/app/pickup` | W1-KITCHEN | TV display: "Preparing" / "Ready" tokens (today's orders without a table; sign it in with a Kitchen-role login) |
| `/app/tables`, `/app/tables/qr` | W1-TABLES | areas, tables, QR sheet to print |
| `/app/settings/restaurant` | W1-TABLES | outlet restaurant settings |
| `/app/day-close` | W1-DAYCLOSE | today's summary, cash count, close + night report |
| `/m/[slug]` | W1-QRMENU (view) → W2-QRORDER (ordering) | public menu; `?t=<table qr_token>` (64 hex); cart and ordering when `qr_ordering` / `online_ordering` allow |
| `/o/[token]` | W2-QRORDER | public order status (polls every 8 s), bill, "Pay ₹X by UPI" + "I have paid" once accepted, "Order more" |
| `/app/guests`, `/app/guests/[id]` | W2-GUESTS | |
| `/app/feedback` | W2-FEEDBACK | + rating widget on `/i/[token]` (restaurant bills; Google review link shown to every guest) |
| `/app/campaigns` (+ `/new`, `/[id]`), `/u/[token]` | W2-CAMPAIGNS | `/u/[token]` = public unsubscribe |
| `/app/loyalty` | W2-LOYALTY | + rewards panel on the settle screen, points card on `/app/guests/[id]` |
| `/app/menu/[id]/recipe`, `/app/menu/food-cost`, `/app/wastage` | W2-RECIPES | |
| `/app/menu/insights` | W2-INSIGHTS | "What's selling": stars, slow but profitable, busy but low margin (needs `reports.view`; costs with `products.view_cost`) |
| `/app/transfers` (+ `/new`, `/[id]`) | W2-TRANSFERS | |
| `/app/dashboard` (restaurant variant) | W2-DASHBOARD | |
| onboarding (business type, café flow) | W1-ONBOARD | `/signup?type=restaurant\|both` (kept 7 days in the `sethly_signup_type` cookie), FSSAI, service style, tables T1…Tn, Kitchen station, starter menus |
| marketing site, `/restaurants` | W1-LANDING | café sign-up buttons → `/signup?type=restaurant`, shop + café → `/signup?type=both` |

---

## 5. Rules for every builder (parallel work in one working tree)

1. **Own your paths.** Create or edit only the files your task lists. If you need a change in a file
   someone else owns, do not make it — describe it in your final report under `needs_shared_change`.
2. **Never** run `git` commands that change state (commit, stash, checkout, reset, clean), `pnpm build`,
   `pnpm db:bundle`, `pnpm format`, `pnpm install`/`add`, or `next dev`. No new dependencies.
   Do not apply anything to a real Supabase project.
3. **Heavy checks go through the lock** (8 GB machine, many agents):
   `/private/tmp/claude-501/s/134528794693/scratchpad/bin/heavy.sh pnpm exec tsc --noEmit --incremental false`
   `/private/tmp/claude-501/s/134528794693/scratchpad/bin/heavy.sh pnpm exec eslint <your paths>`
   `/private/tmp/claude-501/s/134528794693/scratchpad/bin/heavy.sh pnpm exec vitest run <your test files>`
   Fix every error in your files. Errors in files you don't own: ignore them, but list them.
4. **Tests.** Pure logic gets unit tests next to it (`lib/**/x.test.ts`). Every migration gets a PGlite
   test (`supabase/tests/NN_*.test.ts`, numbers in §2) covering RLS/tenant isolation, permissions and
   the happy path. Keep `00_migrations` / `01_rls` green.
5. **Conventions.** Follow `docs/ARCHITECTURE.md` and the briefs in
   `/private/tmp/claude-501/s/134528794693/scratchpad/briefs/` (1 tenancy, 2 sales posting, 3 UI shell,
   4 onboarding & marketing, 5 products/public/notifications, 6 tests & Next 16). Next 16: `params` and
   `searchParams` are Promises; `"use server"` files export only async functions; no `"use cache"`.
6. **UX.** Mobile and tablet first (cheap Android tablets at the counter, phones for captains), tap
   targets ≥ 44 px, plain simple English, brand tokens (`bg-saffron text-navy` main action, navy, mint,
   `bg-canvas`), `formatINR(paise)`, IST times, an `EmptyState` with a next action on every list, a
   `loading.tsx` on every route, toasts via `useAction`. Veg marks wherever dishes are listed.
7. **Security.** Every page `requirePage(perm)`; every action `runAction(..., {perm})`; every RPC checks
   permission + outlet access itself. Public routes: admin client, explicit column lists, token shape
   checks, `rateLimitByIp`, strict Zod, server-side prices, `robots` noindex where tokens appear.
8. **Report back** (final answer): files created/changed, migrations, tests added and their result,
   checks run (typecheck/lint/test) with results, known gaps, `needs_shared_change`.

---

## 6. Build status

Built on 2026-12-08 by parallel builders, each followed by an independent reviewer who fixed what they
found. Final state (08 Dec 2026, 03:40 IST): `tsc` 0 errors, eslint 0, vitest 104 files / 1,809 tests
(unit tests plus PGlite database tests that run the real migrations), `pnpm db:bundle` regenerated
`ekdum_schema.sql` (26 migrations) and `ekdum_scheduler.sql`, and `pnpm build` (production build) passes.
Later that day the owner applied all the migrations up to `20261208001300` to the live Supabase project.
A check of every table, column and function each file creates found them all, plus the 35 permissions and
the Captain and Kitchen roles for every business. The night-report cron job (`20261208001200`) is not
confirmed. No screen has been opened in a browser yet.

"Built + reviewed" = a second engineer reviewed the module and its tests. "Review by integration" = no
separate review; only the final integration pass and the shared checks looked at it.

| Module | Status | Routes | Migration | DB test |
|---|---|---|---|---|
| F-DB restaurant core | built + reviewed | (RPCs only) | `20261208000100_restaurant_core.sql` | `09_restaurant_core` |
| F-NOTIFY message outbox | built + reviewed | (worker, providers) | `20261208000200_message_outbox.sql` | `10_message_outbox` |
| F-LIB shared lib (bill, realtime, queries, actions) | built + reviewed | — | — | unit (`lib/restaurant/*.test.ts`) |
| F-SHELL nav, permissions, types | built + reviewed | shell | — | unit |
| W1-MENU | built, review by integration | `/app/menu`, `/new`, `/[id]`, `/modifiers`, `/stations` | (0100) | `lib/menu/menu-db.test.ts` |
| W1-ORDERS | built + reviewed | `/app/orders`, `/new`, `/[id]`, `/[id]/kot/[kotId]/print` | (0100) | `09` |
| W1-SETTLE | built + reviewed | `/app/orders/[id]/settle`, `/[id]/check` | (0100) | unit (`lib/settle/*.test.ts`; no permanent DB test) |
| W1-KITCHEN | built + reviewed | `/app/kitchen`, `/app/pickup` | (0100) | unit (`lib/kitchen/*.test.ts`) |
| W1-TABLES | built + reviewed | `/app/tables`, `/app/tables/qr`, `/app/settings/restaurant` | (0100) | `09` (+ throwaway script) |
| W1-QRMENU | built + reviewed | `/m/[slug]` (view) | (0100) | unit (`lib/public-menu/*.test.ts`) |
| W1-DAYCLOSE | built + reviewed | `/app/day-close` | `20261208000300_day_close.sql`, `20261208001200_restaurant_scheduler.sql` | `11_day_close` |
| W1-ONBOARD | built + reviewed | `/signup?type=`, `/onboarding` café flow | (0100) | `lib/menu/packs.test.ts`; e2e written, not run |
| W1-COMPLIANCE (FSSAI, free lines, SAC on bills) | built, review by integration | bill print / PDF / `/i/` | — | unit |
| W1-LANDING | built + reviewed, reconciled by integration | `/restaurants`, `/`, `/about` | — | — |
| W2-GUESTS | built + reviewed | `/app/guests`, `/app/guests/[id]` | `20261208000400_guests.sql` | `12_guests` |
| W2-FEEDBACK | built + reviewed | `/app/feedback`, widget on `/i/[token]` | `20261208000500_feedback.sql` | `13_feedback` |
| W2-CAMPAIGNS | built + reviewed | `/app/campaigns`, `/new`, `/[id]`, `/u/[token]` | `20261208000600_campaigns.sql` | `14_campaigns` |
| W2-LOYALTY | built + reviewed | `/app/loyalty`, settle rewards panel, guest points card | `20261208000700_loyalty.sql` | `15_loyalty` |
| W2-QRORDER | built + reviewed | `/m/[slug]` (ordering), `/o/[token]` | `20261208000800_public_ordering.sql` | `16_public_ordering` |
| W2-RECIPES | built + reviewed | `/app/menu/[id]/recipe`, `/app/menu/food-cost`, `/app/wastage` | `20261208000900_recipes.sql` | `17_recipes` |
| W2-INSIGHTS | built, review by integration | `/app/menu/insights` | `20261208001000_menu_insights.sql` | `18_menu_insights` |
| W2-TRANSFERS | built + reviewed | `/app/transfers`, `/new`, `/[id]` | `20261208001100_stock_transfers.sql` | `19_stock_transfers` |
| W2-DASHBOARD | built + reviewed | `/app/dashboard` (restaurant outlet) | `20261208001300_restaurant_dashboard.sql` | `20_restaurant_dashboard` |

### Known gaps and next steps

Collected from every build and review report, most important first.

1. **No payment gateway.** Guests pay with a UPI deep link (or the QR on the printed check) to the
   restaurant's own UPI ID, tap "I have paid", and staff confirm the money before settling. The claimed
   amount is not stored: a guest who claims, then orders more, is asked for the full new amount, so staff must
   reconcile. Next: a gateway with automatic matching.
2. **A discount approved on the order is re-checked against the settling user's limit.** A cashier (limit
   0 %) cannot settle an order a manager discounted; the screen says "Ask a manager to take this payment".
   Fix: record who approved the discount on the order (e.g. `orders.discount_by`) and honour that limit in
   `post_sales_invoice` / `postInvoice` for order-bill keys.
3. **Before going live: run the migrations, then deploy.** Run every file in `docs/RUNBOOK.md` §2.2 in order
   *before* deploying this code (the shop POS reads `products.has_variants`). `ekdum_schema.sql` /
   `ekdum_scheduler.sql` are already regenerated for fresh projects.
4. **Meta templates must be approved per message.** Night report (11 parameters), low-rating alert (5),
   points (6) are Utility; offers (3) are Marketing. Until each is approved and its `META_WA_*_TEMPLATE_NAME`
   set, that message fails for good on Meta (`docs/RUNBOOK.md` §5.4). Evolution sends plain text, no templates.
5. **Install the pg_cron scheduler** (`ekdum_scheduler.sql` plus the restaurant scheduler): without it there
   is no automatic 23:45 night report, large offers and failed messages wait for the next bill, and a
   low-rating alert's two-minute timer is lost if the app restarts.
6. **Evolution `sendText` is untested against a live gateway** (it follows the v2 docs). Check the first
   night report or offer after switching.
7. **Concurrency is reasoned, not load-tested.** PGlite has one connection, so two tills, captains or guests at
   once (order locks, merges, loyalty, offer sending, transfers) were reviewed by reading the lock order only.
   A transfer and a multi-line sale could in theory deadlock; a deadlock while taking recipe ingredients out of
   stock is caught and only logged, so stock can drift silently.
8. **No browser or e2e run tonight.** The production build passes, but no screen was opened in a browser
   (there is no database with these migrations yet); the café e2e journey is written but not run; the QR sheet, KOT and thermal bills were not printed
   on real paper; realtime, chimes, wake lock and full screen were not seen on a device; two PostgREST aliased
   embed filters (pickup screen, transfer quick list) were not run against a real PostgREST.
9. **Sold out is business-wide**: a dish marked sold out stops at every outlet for that IST day.
10. **Service charge is opt-out once switched on**: an outlet that sets a percentage gets it on every dine-in
    order (staff remove it per guest). Check the CCPA 2022 guidance with a lawyer, or make it opt-in per bill.
11. **Split bills** move whole lines only (no "split equally").
12. **Kitchen paper**: no silent printing to station printers (needs a print bridge); KOTs sent
    automatically for QR guests are never printed, only shown on the kitchen screen.
13. **QR ordering abuse**: table QR tokens are fixed (anyone who once scanned can order to that table, in
    automatic mode straight to the kitchen; issue a new QR to revoke); no OTP on the guest's phone or consent;
    prank takeaway orders are limited only by per-IP / per-menu rate limits, which a busy café's shared
    Wi-Fi could also hit (menu 120/min, orders 10/min, ratings 10/min).
14. **Menu changes while an order is open**: a changed GST rate makes posting fail for every role (set the
    old rate back); a changed price needs `sales.price_override`. A dish on a retired GST rate (12 %, 28 %)
    breaks its add-on and comp lines.
15. **Comps and rewards are ₹0 manual lines**: they move no stock and use no recipe ingredients.
16. **Day close**: a closed day cannot be reopened or corrected; no opening float; a tab collected at another
    outlet counts at the bill's outlet; the 23:45 report and a later close send two messages; no print view
    of the night report.
17. **Menu save is not atomic** (main row, sizes, add-on links in separate calls); a `save_dish` RPC would fix
    it. Starter-menu undo is best effort.
18. **Order screen**: no screen for an open item (a dish not on the menu); no search to link a saved customer;
    discount and service charge only on the settle screen.
19. **Guests and offers**: replying STOP on WhatsApp is not handled (the link works); staff can tick
    "offers" again after a guest stopped them; a 1,000-guest send was not timed against Supabase's
    statement timeout (offer jobs, which hold the guests' stop links, are hidden from staff by a restrictive
    policy and cannot be re-sent through the receipt retry); there is no
    "low rating" guest group yet.
20. **Ratings** are reachable only through the bill link (WhatsApp / email receipt); a QR to `/i/…` on the
    printed bill would reach walk-in guests.
21. **Loyalty**: only restaurant bills earn; a guest gets two WhatsApps per visit (receipt + points).
22. **No "your order is ready" WhatsApp** (`META_WA_ORDER_READY_TEMPLATE_NAME` reserved); the guest order page
    polls every 8 s.
23. **Offline**: restaurant screens are online-only (offline banner); bills printed by the shop POS while
    offline and the email receipt body do not show the FSSAI line.
24. **Recipes**: one level (no sub-recipes or batch production); wastage only on tracked items and without an
    idempotency key; food cost uses today's purchase prices.
25. **Custom roles**: a role with `tables.manage` or `settings.manage` but no order permission could delete a
    busy table or switch an outlet with running orders back to a shop (no built-in role has this mix).
26. **Settle**: no address field, so a B2C bill with taxable value ≥ ₹50,000 fails with the server's message.
27. **Landing**: no public contact for "send us a photo of your menu card" (`PLACEHOLDER.email` on `/about`);
    the offer-fee estimate shows only when `WHATSAPP_MARKETING_FEE_PAISE` is set.
