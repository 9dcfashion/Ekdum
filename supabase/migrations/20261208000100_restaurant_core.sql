-- ════════════════════════════════════════════════════════════════════════════
-- Sethly · 16 · Restaurant core: menus, tables, orders and kitchen tickets
-- ════════════════════════════════════════════════════════════════════════════
-- Cafés and quick-service restaurants (contract: docs/RESTAURANTS.md §2.1).
--
--   * An outlet is a shop or a restaurant (outlets.kind). A business says what
--     it is (businesses.business_type) only to drive onboarding.
--   * An order is not an invoice. A table's running order lives in orders /
--     order_items / kots and stays editable. When the guest pays, the order (or
--     one split bill of it) is posted through the normal post_sales_invoice
--     path and linked back here with link_order_bill.
--   * Signed-in users only READ orders. Every change goes through the security
--     definer functions at the end of this file, which check the permission and
--     the outlet, and take prices from the menu, never from the client.
--   * New permissions and two new system roles (Captain, Kitchen), also added
--     to businesses created before this migration.

-- ── Businesses and outlets ──────────────────────────────────────────────────

alter table public.businesses
  add column business_type text not null default 'retail'
    check (business_type in ('retail', 'restaurant', 'both')),
  add column fssai_number text
    check (fssai_number is null or fssai_number ~ '^[0-9]{14}$');

-- Restaurant settings of an outlet (changed with settings.manage, like the rest of the outlet).
alter table public.outlets
  add column kind text not null default 'shop' check (kind in ('shop', 'restaurant')),
  -- Null → the business's FSSAI number is printed.
  add column fssai_number text check (fssai_number is null or fssai_number ~ '^[0-9]{14}$'),
  add column service_mode text not null default 'counter' check (service_mode in ('counter', 'table', 'both')),
  -- Optional and off by default (CCPA guidelines, 2022). Dine-in only; staff can remove it for a guest.
  add column service_charge_percent numeric(5,2) not null default 0 check (service_charge_percent between 0 and 20),
  add column kot_print_enabled boolean not null default false,
  -- A kitchen ticket older than this turns orange on the kitchen screen.
  add column kds_alert_minutes integer not null default 10 check (kds_alert_minutes between 1 and 120),
  -- Public menu address: /m/{public_slug}.
  add column public_slug text unique
    check (public_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(public_slug) between 3 and 60),
  add column menu_public boolean not null default false,
  add column qr_ordering text not null default 'off' check (qr_ordering in ('off', 'staff_accept', 'auto')),
  add column online_ordering boolean not null default false,
  add column google_review_url text check (google_review_url is null or google_review_url ~ '^https://');

-- ── Guests ──────────────────────────────────────────────────────────────────

alter table public.customers
  add column marketing_opt_in boolean not null default false,
  add column marketing_opt_in_at timestamptz,
  add column birthday date,
  add column anniversary date;

-- Same rule as whatsapp_opt_in_at: the timestamp follows the flag whichever code path flips it.
create or replace function public.stamp_marketing_opt_in()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.marketing_opt_in and (tg_op = 'INSERT' or not old.marketing_opt_in) then
    new.marketing_opt_in_at := coalesce(new.marketing_opt_in_at, now());
  elsif not new.marketing_opt_in then
    new.marketing_opt_in_at := null;
  end if;
  return new;
end;
$$;

create trigger customers_stamp_marketing_opt_in before insert or update on public.customers
  for each row execute function public.stamp_marketing_opt_in();

revoke execute on function public.stamp_marketing_opt_in() from public, anon, authenticated;

-- ── Stock movement types used by recipes and outlet transfers ───────────────
-- Widened once, here. Later migrations must not touch this constraint.

alter table public.stock_movements drop constraint stock_movements_movement_type_check;
alter table public.stock_movements add constraint stock_movements_movement_type_check check (movement_type in (
  'opening', 'purchase', 'sale', 'sale_return', 'adjustment', 'sale_cancel', 'purchase_cancel',
  'consumption', 'consumption_reversal', 'wastage', 'transfer_out', 'transfer_in'));

-- ── Permissions ─────────────────────────────────────────────────────────────

insert into public.permissions (key, group_name, label, sort_order) values
  ('orders.take',    'Restaurant', 'Take orders and send KOTs',                         100),
  ('orders.void',    'Restaurant', 'Cancel items after the KOT and give dishes free',   101),
  ('kitchen.use',    'Restaurant', 'Use the kitchen and pickup screens',                102),
  ('menu.manage',    'Restaurant', 'Manage the menu, add-ons, stations and sold-out',   103),
  ('tables.manage',  'Restaurant', 'Manage tables, areas and table QR codes',           104),
  ('day.close',      'Restaurant', 'Close the day and count cash',                      105),
  ('guests.message', 'Guests',     'Send WhatsApp offers to guests',                    110),
  ('loyalty.manage', 'Guests',     'Manage reward points and rewards',                  111),
  ('feedback.view',  'Guests',     'See guest ratings and feedback',                    112)
on conflict (key) do nothing;

-- ── System roles: Captain and Kitchen ───────────────────────────────────────

alter table public.roles drop constraint roles_system_key_check;
alter table public.roles add constraint roles_system_key_check
  check (system_key in ('owner', 'manager', 'cashier', 'dispatch', 'captain', 'kitchen'));

-- Same as before, plus the restaurant keys for the cashier and the two new roles.
-- (create or replace keeps the existing privileges: server-only.)
create or replace function public.seed_system_roles(p_business_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner uuid;
  v_manager uuid;
  v_cashier uuid;
  v_dispatch uuid;
  v_captain uuid;
  v_kitchen uuid;
begin
  perform set_config('ekdum.seeding', '1', true);

  insert into public.roles (business_id, name, is_system, system_key, max_discount_percent)
  values (p_business_id, 'Owner', true, 'owner', 100) returning id into v_owner;
  insert into public.roles (business_id, name, is_system, system_key, max_discount_percent)
  values (p_business_id, 'Manager', true, 'manager', 25) returning id into v_manager;
  insert into public.roles (business_id, name, is_system, system_key, max_discount_percent)
  values (p_business_id, 'Cashier', true, 'cashier', 0) returning id into v_cashier;
  insert into public.roles (business_id, name, is_system, system_key, max_discount_percent)
  values (p_business_id, 'Dispatch', true, 'dispatch', 0) returning id into v_dispatch;
  insert into public.roles (business_id, name, is_system, system_key, max_discount_percent)
  values (p_business_id, 'Captain', true, 'captain', 0) returning id into v_captain;
  insert into public.roles (business_id, name, is_system, system_key, max_discount_percent)
  values (p_business_id, 'Kitchen', true, 'kitchen', 0) returning id into v_kitchen;

  insert into public.role_permissions (role_id, permission)
  select v_owner, key from public.permissions;

  insert into public.role_permissions (role_id, permission)
  select v_manager, key from public.permissions
  where key not in ('staff.manage', 'settings.manage');

  -- Spec list + shipments.view, so a cashier can see the shipment they just created,
  -- + the counter's restaurant work: take orders, run the pickup screen, close the day.
  insert into public.role_permissions (role_id, permission)
  select v_cashier, unnest(array[
    'sales.create', 'sales.view_own', 'products.view', 'customers.view', 'customers.manage',
    'shipments.create', 'shipments.view', 'inventory.view',
    'orders.take', 'kitchen.use', 'day.close'
  ]);

  insert into public.role_permissions (role_id, permission)
  select v_dispatch, unnest(array[
    'shipments.view', 'shipments.create', 'shipments.update', 'sales.view_all'
  ]);

  -- Waiter: takes orders at the table and notes the guest's number. Cannot bill.
  insert into public.role_permissions (role_id, permission)
  select v_captain, unnest(array['orders.take', 'products.view', 'customers.view', 'customers.manage']);

  -- Kitchen screen: bumps tickets and marks dishes sold out.
  insert into public.role_permissions (role_id, permission)
  select v_kitchen, unnest(array['kitchen.use', 'products.view']);

  perform set_config('ekdum.seeding', '0', true);
end;
$$;

revoke execute on function public.seed_system_roles(uuid) from public, anon, authenticated;

-- Creates a business, seeds its system roles and makes the caller its Owner.
-- Now also records what kind of business it is (retail, restaurant or both).
create or replace function public.create_business(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_business uuid;
  v_owner_role uuid;
  v_scheme text := coalesce(p ->> 'gst_scheme', 'unregistered');
  v_type text := coalesce(nullif(trim(coalesce(p ->> 'business_type', '')), ''), 'retail');
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  if (select count(*) from public.business_members where user_id = v_user and is_active) >= 20 then
    raise exception 'You have reached the limit of businesses for one account';
  end if;

  if v_type not in ('retail', 'restaurant', 'both') then
    raise exception 'Choose shop, restaurant or both' using hint = 'invalid';
  end if;

  insert into public.businesses (
    legal_name, trade_name, gst_scheme, gstin, pan, state_code,
    address_line1, address_line2, city, pincode, phone, email, created_by, onboarding_step, business_type
  ) values (
    trim(p ->> 'legal_name'),
    nullif(trim(coalesce(p ->> 'trade_name', '')), ''),
    v_scheme,
    case when v_scheme = 'unregistered' then null else nullif(upper(trim(coalesce(p ->> 'gstin', ''))), '') end,
    nullif(upper(trim(coalesce(p ->> 'pan', ''))), ''),
    p ->> 'state_code',
    nullif(trim(coalesce(p ->> 'address_line1', '')), ''),
    nullif(trim(coalesce(p ->> 'address_line2', '')), ''),
    nullif(trim(coalesce(p ->> 'city', '')), ''),
    nullif(trim(coalesce(p ->> 'pincode', '')), ''),
    nullif(trim(coalesce(p ->> 'phone', '')), ''),
    nullif(lower(trim(coalesce(p ->> 'email', ''))), ''),
    v_user,
    2,
    v_type
  ) returning id into v_business;

  perform public.seed_system_roles(v_business);

  select id into v_owner_role from public.roles
  where business_id = v_business and system_key = 'owner';

  insert into public.business_members (business_id, user_id, role_id, is_active, all_outlets, created_by)
  values (v_business, v_user, v_owner_role, true, true, v_user);

  perform public.write_audit(v_business, v_user, 'business.created', 'businesses', v_business, null,
    jsonb_build_object('legal_name', p ->> 'legal_name', 'gst_scheme', v_scheme, 'business_type', v_type));

  return v_business;
end;
$$;

revoke execute on function public.create_business(jsonb) from public, anon;
grant execute on function public.create_business(jsonb) to authenticated;

-- ── Captain and Kitchen for businesses created before this migration ────────
-- Safe to run more than once. A custom role already called "Captain" or
-- "Kitchen" keeps its staff and permissions under the name "<name> (custom)".
do $$
declare
  r record;
  v_name text;
  v_n integer;
begin
  perform set_config('ekdum.seeding', '1', true);

  for r in
    select c.id, c.business_id, c.name
    from public.roles c
    where not c.is_system and lower(trim(c.name)) in ('captain', 'kitchen')
  loop
    v_name := r.name || ' (custom)';
    v_n := 1;
    while exists (select 1 from public.roles x where x.business_id = r.business_id and x.name = v_name) loop
      v_n := v_n + 1;
      v_name := r.name || ' (custom ' || v_n || ')';
    end loop;
    update public.roles set name = v_name where id = r.id;
  end loop;

  insert into public.roles (business_id, name, is_system, system_key, max_discount_percent)
  select b.id, 'Captain', true, 'captain', 0 from public.businesses b
  where not exists (select 1 from public.roles r2 where r2.business_id = b.id and r2.system_key = 'captain');

  insert into public.roles (business_id, name, is_system, system_key, max_discount_percent)
  select b.id, 'Kitchen', true, 'kitchen', 0 from public.businesses b
  where not exists (select 1 from public.roles r2 where r2.business_id = b.id and r2.system_key = 'kitchen');

  -- Owner: every permission. Manager: every permission but staff and settings.
  insert into public.role_permissions (role_id, permission)
  select ro.id, p.key from public.roles ro cross join public.permissions p
  where ro.system_key = 'owner'
  on conflict do nothing;

  insert into public.role_permissions (role_id, permission)
  select ro.id, p.key from public.roles ro cross join public.permissions p
  where ro.system_key = 'manager' and p.key not in ('staff.manage', 'settings.manage')
  on conflict do nothing;

  insert into public.role_permissions (role_id, permission)
  select ro.id, k from public.roles ro cross join unnest(array['orders.take', 'kitchen.use', 'day.close']) k
  where ro.system_key = 'cashier'
  on conflict do nothing;

  insert into public.role_permissions (role_id, permission)
  select ro.id, k from public.roles ro
  cross join unnest(array['orders.take', 'products.view', 'customers.view', 'customers.manage']) k
  where ro.system_key = 'captain'
  on conflict do nothing;

  insert into public.role_permissions (role_id, permission)
  select ro.id, k from public.roles ro cross join unnest(array['kitchen.use', 'products.view']) k
  where ro.system_key = 'kitchen'
  on conflict do nothing;

  perform set_config('ekdum.seeding', '0', true);
end;
$$;

-- ── Kitchen stations ────────────────────────────────────────────────────────
-- Where a dish is made (Hot kitchen, Barista, Bar …). The kitchen screen filters by station.

create table public.kitchen_stations (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses (id) on delete cascade,
  name         text not null check (length(trim(name)) between 1 and 40),
  sort_order   integer not null default 0,
  is_active    boolean not null default true,
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create unique index kitchen_stations_name_uniq on public.kitchen_stations (business_id, lower(name));
create trigger kitchen_stations_set_updated_at before update on public.kitchen_stations
  for each row execute function public.set_updated_at();

create or replace function public.guard_kitchen_stations()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.business_id <> old.business_id then
    raise exception 'A kitchen station cannot be moved to another business';
  end if;
  return new;
end;
$$;

create trigger kitchen_stations_guard before update on public.kitchen_stations
  for each row execute function public.guard_kitchen_stations();

revoke execute on function public.guard_kitchen_stations() from public, anon, authenticated;

-- ── Menu columns on products ────────────────────────────────────────────────
-- Sizes are their own product rows (own price, GST, stock and report line)
-- linked to a parent dish. A parent with has_variants is a menu card only and
-- is never sold itself.

alter table public.products
  add column food_type text check (food_type in ('veg', 'non_veg', 'egg')),
  add column description text check (description is null or length(description) <= 300),
  add column station_id uuid references public.kitchen_stations (id) on delete set null,
  add column is_menu_item boolean not null default false,
  add column variant_of uuid references public.products (id) on delete cascade,
  add column variant_label text check (variant_label is null or length(trim(variant_label)) between 1 and 40),
  add column has_variants boolean not null default false,
  add column menu_sort integer not null default 0,
  -- Sold out for that IST date only: it clears itself the next day.
  add column sold_out_on date,
  add constraint products_variant_label_pair check ((variant_of is null) = (variant_label is null)),
  add constraint products_variant_not_parent check (not (variant_of is not null and has_variants)),
  add constraint products_variant_not_self check (variant_of is null or variant_of <> id);

create index products_station_idx on public.products (station_id);
create index products_variant_of_idx on public.products (variant_of);
create index products_menu_idx on public.products (business_id, menu_sort) where is_menu_item;

alter table public.product_categories
  add column sort_order integer not null default 0;

create or replace function public.guard_product_menu()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_parent public.products;
begin
  if new.variant_of is not null then
    select * into v_parent from public.products where id = new.variant_of;
    if not found or v_parent.business_id <> new.business_id then
      raise exception 'The main dish of a size must be in the same business';
    end if;
    if v_parent.variant_of is not null then
      raise exception 'A size cannot have sizes of its own';
    end if;
    if exists (select 1 from public.products c where c.variant_of = new.id) then
      raise exception 'This dish has sizes, so it cannot become a size of another dish';
    end if;
  end if;
  if new.station_id is not null and not exists (
    select 1 from public.kitchen_stations s where s.id = new.station_id and s.business_id = new.business_id
  ) then
    raise exception 'Kitchen station does not belong to this business';
  end if;
  return new;
end;
$$;

create trigger products_guard_menu before insert or update of variant_of, station_id, business_id on public.products
  for each row execute function public.guard_product_menu();

revoke execute on function public.guard_product_menu() from public, anon, authenticated;

-- ── Add-ons (modifiers) ─────────────────────────────────────────────────────
-- A group ("Milk", "Extras") with how many choices a guest must / may pick.
-- Groups attach to the parent dish when it has sizes.

create table public.modifier_groups (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses (id) on delete cascade,
  name         text not null check (length(trim(name)) between 1 and 60),
  min_select   integer not null default 0 check (min_select >= 0),
  -- Null = no limit.
  max_select   integer,
  sort_order   integer not null default 0,
  is_active    boolean not null default true,
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint modifier_groups_max_select_check check (max_select is null or max_select >= greatest(min_select, 1))
);

create unique index modifier_groups_name_uniq on public.modifier_groups (business_id, lower(name));
create trigger modifier_groups_set_updated_at before update on public.modifier_groups
  for each row execute function public.set_updated_at();

create table public.modifiers (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses (id) on delete cascade,
  group_id     uuid not null references public.modifier_groups (id) on delete cascade,
  name         text not null check (length(trim(name)) between 1 and 60),
  price_paise  bigint not null default 0 check (price_paise >= 0),
  sort_order   integer not null default 0,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create unique index modifiers_name_uniq on public.modifiers (group_id, lower(name));
create index modifiers_business_idx on public.modifiers (business_id);
create trigger modifiers_set_updated_at before update on public.modifiers
  for each row execute function public.set_updated_at();

create table public.product_modifier_groups (
  product_id   uuid not null references public.products (id) on delete cascade,
  group_id     uuid not null references public.modifier_groups (id) on delete cascade,
  business_id  uuid not null references public.businesses (id) on delete cascade,
  sort_order   integer not null default 0,
  primary key (product_id, group_id)
);

create index product_modifier_groups_group_idx on public.product_modifier_groups (group_id);
create index product_modifier_groups_business_idx on public.product_modifier_groups (business_id);

create or replace function public.guard_modifier_groups()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.business_id <> old.business_id then
    raise exception 'An add-on group cannot be moved to another business';
  end if;
  return new;
end;
$$;

create trigger modifier_groups_guard before update on public.modifier_groups
  for each row execute function public.guard_modifier_groups();

create or replace function public.guard_modifiers()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from public.modifier_groups g where g.id = new.group_id and g.business_id = new.business_id) then
    raise exception 'Add-on group does not belong to this business';
  end if;
  return new;
end;
$$;

create trigger modifiers_guard before insert or update of business_id, group_id on public.modifiers
  for each row execute function public.guard_modifiers();

create or replace function public.guard_product_modifier_groups()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from public.products p where p.id = new.product_id and p.business_id = new.business_id)
     or not exists (select 1 from public.modifier_groups g where g.id = new.group_id and g.business_id = new.business_id) then
    raise exception 'Dish and add-on group must belong to this business';
  end if;
  return new;
end;
$$;

create trigger product_modifier_groups_guard before insert or update on public.product_modifier_groups
  for each row execute function public.guard_product_modifier_groups();

revoke execute on function public.guard_modifier_groups() from public, anon, authenticated;
revoke execute on function public.guard_modifiers() from public, anon, authenticated;
revoke execute on function public.guard_product_modifier_groups() from public, anon, authenticated;

-- ── Dining areas and tables ─────────────────────────────────────────────────

create table public.dining_areas (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses (id) on delete cascade,
  outlet_id    uuid not null references public.outlets (id) on delete restrict,
  name         text not null check (length(trim(name)) between 1 and 40),
  sort_order   integer not null default 0,
  is_active    boolean not null default true,
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create unique index dining_areas_name_uniq on public.dining_areas (outlet_id, lower(name));
create index dining_areas_business_idx on public.dining_areas (business_id);
create trigger dining_areas_set_updated_at before update on public.dining_areas
  for each row execute function public.set_updated_at();

create table public.dining_tables (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses (id) on delete cascade,
  outlet_id    uuid not null references public.outlets (id) on delete restrict,
  area_id      uuid references public.dining_areas (id) on delete set null,
  name         text not null check (length(trim(name)) between 1 and 20),
  seats        smallint not null default 4 check (seats between 1 and 50),
  sort_order   integer not null default 0,
  is_active    boolean not null default true,
  -- In the table's QR code: /m/{slug}?t={qr_token}. Replace it to retire printed codes.
  -- Long and URL-safe whoever sets it, so a printed code cannot be guessed.
  qr_token     text not null unique default public.random_token()
               check (qr_token ~ '^[A-Za-z0-9_-]{32,128}$'),
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create unique index dining_tables_name_uniq on public.dining_tables (outlet_id, lower(name));
create index dining_tables_business_idx on public.dining_tables (business_id);
create index dining_tables_area_idx on public.dining_tables (area_id);
create trigger dining_tables_set_updated_at before update on public.dining_tables
  for each row execute function public.set_updated_at();

-- Staff with tables.manage insert tables directly, so the qr_token default must be callable.
grant execute on function public.random_token() to authenticated;

create or replace function public.guard_dining_areas()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and (new.business_id <> old.business_id or new.outlet_id <> old.outlet_id) then
    raise exception 'An area cannot be moved to another business or outlet';
  end if;
  if not exists (select 1 from public.outlets o where o.id = new.outlet_id and o.business_id = new.business_id) then
    raise exception 'Outlet does not belong to this business';
  end if;
  return new;
end;
$$;

create trigger dining_areas_guard before insert or update on public.dining_areas
  for each row execute function public.guard_dining_areas();

create or replace function public.guard_dining_tables()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and (new.business_id <> old.business_id or new.outlet_id <> old.outlet_id) then
    raise exception 'A table cannot be moved to another business or outlet';
  end if;
  if not exists (select 1 from public.outlets o where o.id = new.outlet_id and o.business_id = new.business_id) then
    raise exception 'Outlet does not belong to this business';
  end if;
  if new.area_id is not null and not exists (
    select 1 from public.dining_areas a where a.id = new.area_id and a.outlet_id = new.outlet_id
  ) then
    raise exception 'Area does not belong to this outlet';
  end if;
  return new;
end;
$$;

create trigger dining_tables_guard before insert or update on public.dining_tables
  for each row execute function public.guard_dining_tables();

revoke execute on function public.guard_dining_areas() from public, anon, authenticated;
revoke execute on function public.guard_dining_tables() from public, anon, authenticated;

-- ── Orders ──────────────────────────────────────────────────────────────────

create table public.orders (
  id                      uuid primary key default gen_random_uuid(),
  business_id             uuid not null references public.businesses (id) on delete cascade,
  outlet_id               uuid not null references public.outlets (id) on delete restrict,
  order_date              date not null default public.ist_today(),
  -- Counts from 1 each day per outlet; also the pickup token.
  order_no                integer not null check (order_no > 0),
  order_type              text not null check (order_type in ('dine_in', 'takeaway', 'delivery')),
  channel                 text not null check (channel in ('counter', 'captain', 'qr', 'online', 'phone')),
  status                  text not null default 'open'
                          check (status in ('pending', 'open', 'billed', 'settled', 'cancelled')),
  table_id                uuid references public.dining_tables (id) on delete set null,
  guests                  smallint check (guests between 1 and 99),
  customer_id             uuid references public.customers (id) on delete set null,
  customer_name           text check (customer_name is null or length(customer_name) <= 100),
  customer_phone          text check (customer_phone is null or customer_phone ~ '^\+91[6-9][0-9]{9}$'),
  delivery_address        text check (delivery_address is null or length(delivery_address) <= 400),
  note                    text check (note is null or length(note) <= 300),
  -- null | {"kind":"amount","paise":n} | {"kind":"percent","percent":n}
  discount                jsonb,
  service_charge_percent  numeric(5,2) not null default 0 check (service_charge_percent between 0 and 20),
  captain_id              uuid references auth.users (id) on delete set null,
  ready_at                timestamptz,
  handed_over_at          timestamptz,
  billed_at               timestamptz,
  settled_at              timestamptz,
  -- The guest tapped "I have paid by UPI" (QR flow); staff still confirm.
  payment_claimed_at      timestamptz,
  cancelled_at            timestamptz,
  cancelled_by            uuid references auth.users (id) on delete set null,
  cancel_reason           text,
  public_token            text not null unique default public.random_token(),
  client_uuid             uuid not null unique,
  created_by              uuid references auth.users (id) on delete set null,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  unique (outlet_id, order_date, order_no),
  constraint orders_discount_shape check (
    discount is null
    or case discount ->> 'kind'
         when 'amount' then case when jsonb_typeof(discount -> 'paise') = 'number'
                                 then (discount ->> 'paise')::numeric >= 0 else false end
         when 'percent' then case when jsonb_typeof(discount -> 'percent') = 'number'
                                  then (discount ->> 'percent')::numeric > 0 and (discount ->> 'percent')::numeric <= 100
                                  else false end
         else false
       end
  )
);

-- One running order per table.
create unique index orders_one_active_per_table on public.orders (table_id)
  where table_id is not null and status in ('pending', 'open', 'billed');
create index orders_table_idx on public.orders (table_id);
create index orders_business_date_idx on public.orders (business_id, order_date desc);
create index orders_outlet_active_idx on public.orders (outlet_id, created_at) where status in ('pending', 'open', 'billed');
create index orders_customer_idx on public.orders (customer_id);
create index orders_captain_idx on public.orders (captain_id);
create trigger orders_set_updated_at before update on public.orders
  for each row execute function public.set_updated_at();

-- Kitchen order tickets: one per "Send KOT"; numbered per outlet per day.
create table public.kots (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses (id) on delete cascade,
  outlet_id    uuid not null references public.outlets (id) on delete restrict,
  order_id     uuid not null references public.orders (id) on delete cascade,
  kot_date     date not null default public.ist_today(),
  kot_no       integer not null check (kot_no > 0),
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  printed_at   timestamptz,
  unique (outlet_id, kot_date, kot_no)
);

create index kots_business_idx on public.kots (business_id);
create index kots_order_idx on public.kots (order_id);

create table public.order_items (
  id                  uuid primary key default gen_random_uuid(),
  order_id            uuid not null references public.orders (id) on delete cascade,
  business_id         uuid not null references public.businesses (id) on delete cascade,
  outlet_id           uuid not null references public.outlets (id) on delete restrict,
  -- Null = open item (typed in by a manager).
  product_id          uuid references public.products (id) on delete restrict,
  -- Snapshot when the item was added; a later menu change does not touch a running order.
  name                text not null check (length(trim(name)) between 1 and 200),
  variant_label       text,
  unit_price_paise    bigint not null check (unit_price_paise >= 0),
  price_includes_tax  boolean not null,
  gst_rate            numeric(5,2) not null check (gst_rate >= 0 and gst_rate <= 100),
  cess_rate           numeric(5,2) not null default 0 check (cess_rate >= 0 and cess_rate <= 100),
  hsn_code            text,
  unit_code           text not null,
  quantity            numeric(12,3) not null check (quantity > 0),
  -- [{modifier_id, group_id, name, price_paise}]
  modifiers           jsonb not null default '[]'::jsonb check (jsonb_typeof(modifiers) = 'array'),
  note                text check (note is null or length(note) <= 200),
  station_id          uuid references public.kitchen_stations (id) on delete set null,
  status              text not null default 'new'
                      check (status in ('pending', 'new', 'sent', 'preparing', 'ready', 'served', 'void')),
  kot_id              uuid references public.kots (id) on delete set null,
  -- Split by item: which bill of the order this item goes on.
  bill_no             smallint not null default 1 check (bill_no between 1 and 20),
  is_comp             boolean not null default false,
  comp_reason         text,
  void_reason         text,
  voided_by           uuid references auth.users (id) on delete set null,
  voided_at           timestamptz,
  sent_at             timestamptz,
  ready_at            timestamptz,
  served_at           timestamptz,
  client_uuid         uuid unique,
  created_by          uuid references auth.users (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index order_items_order_idx on public.order_items (order_id, created_at);
create index order_items_business_idx on public.order_items (business_id, created_at desc);
-- The kitchen screen: what is cooking at an outlet.
create index order_items_outlet_status_idx on public.order_items (outlet_id, status);
create index order_items_product_idx on public.order_items (product_id);
create index order_items_station_idx on public.order_items (station_id);
create index order_items_kot_idx on public.order_items (kot_id);
create index order_items_voided_by_idx on public.order_items (voided_by) where voided_by is not null;
create trigger order_items_set_updated_at before update on public.order_items
  for each row execute function public.set_updated_at();

-- Settlement link: one row per (split) bill. Its client_uuid is the invoice's
-- idempotency key, so a retried settle returns the invoice already posted.
create table public.order_bills (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses (id) on delete cascade,
  outlet_id    uuid not null references public.outlets (id) on delete restrict,
  order_id     uuid not null references public.orders (id) on delete cascade,
  bill_no      smallint not null check (bill_no between 1 and 20),
  client_uuid  uuid not null unique default gen_random_uuid(),
  invoice_id   uuid references public.sales_invoices (id) on delete restrict,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (order_id, bill_no)
);

create index order_bills_business_idx on public.order_bills (business_id);
create index order_bills_outlet_idx on public.order_bills (outlet_id);
create index order_bills_invoice_idx on public.order_bills (invoice_id);
create trigger order_bills_set_updated_at before update on public.order_bills
  for each row execute function public.set_updated_at();

-- Daily order and KOT numbers per outlet. Only next_restaurant_number() touches it.
create table public.restaurant_counters (
  outlet_id     uuid not null references public.outlets (id) on delete cascade,
  kind          text not null check (kind in ('order', 'kot')),
  counter_date  date not null,
  last_value    integer not null default 0 check (last_value >= 0),
  primary key (outlet_id, kind, counter_date)
);

-- Items taken off an order before the kitchen got them (remove_order_item deletes
-- the row). Only lock_restaurant_item reads it: a second device changing that
-- dish is told the order changed, not "Not allowed".
create table public.order_item_removals (
  item_id     uuid primary key,
  order_id    uuid not null references public.orders (id) on delete cascade,
  removed_at  timestamptz not null default now()
);

create index order_item_removals_order_idx on public.order_item_removals (order_id);

-- Rows written by any code path (RPCs, later public ordering) stay consistent.
create or replace function public.guard_orders()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' then
    if new.business_id <> old.business_id or new.outlet_id <> old.outlet_id then
      raise exception 'An order cannot be moved to another business or outlet';
    end if;
    if new.table_id is not distinct from old.table_id and new.customer_id is not distinct from old.customer_id then
      return new;
    end if;
  elsif not exists (select 1 from public.outlets o where o.id = new.outlet_id and o.business_id = new.business_id) then
    raise exception 'Outlet does not belong to this business';
  end if;
  if new.table_id is not null and not exists (
    select 1 from public.dining_tables t where t.id = new.table_id and t.outlet_id = new.outlet_id
  ) then
    raise exception 'Table does not belong to this outlet';
  end if;
  if new.customer_id is not null and not exists (
    select 1 from public.customers c where c.id = new.customer_id and c.business_id = new.business_id
  ) then
    raise exception 'Customer does not belong to this business';
  end if;
  return new;
end;
$$;

create trigger orders_guard before insert or update on public.orders
  for each row execute function public.guard_orders();

-- order_items, kots and order_bills carry the order's business and outlet.
create or replace function public.guard_order_children()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1 from public.orders o
    where o.id = new.order_id and o.business_id = new.business_id and o.outlet_id = new.outlet_id
  ) then
    raise exception 'Order does not belong to this business and outlet';
  end if;
  return new;
end;
$$;

create trigger order_items_guard before insert or update of order_id, business_id, outlet_id on public.order_items
  for each row execute function public.guard_order_children();
create trigger kots_guard before insert or update of order_id, business_id, outlet_id on public.kots
  for each row execute function public.guard_order_children();
create trigger order_bills_guard before insert or update of order_id, business_id, outlet_id on public.order_bills
  for each row execute function public.guard_order_children();

revoke execute on function public.guard_orders() from public, anon, authenticated;
revoke execute on function public.guard_order_children() from public, anon, authenticated;

-- ── Row Level Security and privileges ───────────────────────────────────────

alter table public.kitchen_stations         enable row level security;
alter table public.modifier_groups          enable row level security;
alter table public.modifiers                enable row level security;
alter table public.product_modifier_groups  enable row level security;
alter table public.dining_areas             enable row level security;
alter table public.dining_tables            enable row level security;
alter table public.orders                   enable row level security;
alter table public.kots                     enable row level security;
alter table public.order_items              enable row level security;
alter table public.order_bills              enable row level security;
alter table public.restaurant_counters      enable row level security; -- no policies: server only
alter table public.order_item_removals      enable row level security; -- no policies: server only

-- Menu: every member reads it (captains, kitchen); menu.manage changes it.
create policy kitchen_stations_select on public.kitchen_stations for select to authenticated
  using (public.is_member(business_id));
create policy kitchen_stations_insert on public.kitchen_stations for insert to authenticated
  with check (public.has_perm(business_id, 'menu.manage'));
create policy kitchen_stations_update on public.kitchen_stations for update to authenticated
  using (public.has_perm(business_id, 'menu.manage')) with check (public.has_perm(business_id, 'menu.manage'));
create policy kitchen_stations_delete on public.kitchen_stations for delete to authenticated
  using (public.has_perm(business_id, 'menu.manage'));

create policy modifier_groups_select on public.modifier_groups for select to authenticated
  using (public.is_member(business_id));
create policy modifier_groups_insert on public.modifier_groups for insert to authenticated
  with check (public.has_perm(business_id, 'menu.manage'));
create policy modifier_groups_update on public.modifier_groups for update to authenticated
  using (public.has_perm(business_id, 'menu.manage')) with check (public.has_perm(business_id, 'menu.manage'));
create policy modifier_groups_delete on public.modifier_groups for delete to authenticated
  using (public.has_perm(business_id, 'menu.manage'));

create policy modifiers_select on public.modifiers for select to authenticated
  using (public.is_member(business_id));
create policy modifiers_insert on public.modifiers for insert to authenticated
  with check (public.has_perm(business_id, 'menu.manage'));
create policy modifiers_update on public.modifiers for update to authenticated
  using (public.has_perm(business_id, 'menu.manage')) with check (public.has_perm(business_id, 'menu.manage'));
create policy modifiers_delete on public.modifiers for delete to authenticated
  using (public.has_perm(business_id, 'menu.manage'));

create policy product_modifier_groups_select on public.product_modifier_groups for select to authenticated
  using (public.is_member(business_id));
create policy product_modifier_groups_insert on public.product_modifier_groups for insert to authenticated
  with check (public.has_perm(business_id, 'menu.manage'));
create policy product_modifier_groups_update on public.product_modifier_groups for update to authenticated
  using (public.has_perm(business_id, 'menu.manage')) with check (public.has_perm(business_id, 'menu.manage'));
create policy product_modifier_groups_delete on public.product_modifier_groups for delete to authenticated
  using (public.has_perm(business_id, 'menu.manage'));

-- Tables: members of the outlet read them; tables.manage changes them.
create policy dining_areas_select on public.dining_areas for select to authenticated
  using (public.is_member(business_id) and public.can_access_outlet(outlet_id));
create policy dining_areas_insert on public.dining_areas for insert to authenticated
  with check (public.has_perm(business_id, 'tables.manage') and public.can_access_outlet(outlet_id));
create policy dining_areas_update on public.dining_areas for update to authenticated
  using (public.has_perm(business_id, 'tables.manage') and public.can_access_outlet(outlet_id))
  with check (public.has_perm(business_id, 'tables.manage') and public.can_access_outlet(outlet_id));
create policy dining_areas_delete on public.dining_areas for delete to authenticated
  using (public.has_perm(business_id, 'tables.manage') and public.can_access_outlet(outlet_id));

create policy dining_tables_select on public.dining_tables for select to authenticated
  using (public.is_member(business_id) and public.can_access_outlet(outlet_id));
create policy dining_tables_insert on public.dining_tables for insert to authenticated
  with check (public.has_perm(business_id, 'tables.manage') and public.can_access_outlet(outlet_id));
create policy dining_tables_update on public.dining_tables for update to authenticated
  using (public.has_perm(business_id, 'tables.manage') and public.can_access_outlet(outlet_id))
  with check (public.has_perm(business_id, 'tables.manage') and public.can_access_outlet(outlet_id));
create policy dining_tables_delete on public.dining_tables for delete to authenticated
  using (public.has_perm(business_id, 'tables.manage') and public.can_access_outlet(outlet_id));

-- Orders: read-only for signed-in users; written only by the functions below.
create policy orders_select on public.orders for select to authenticated
  using (public.is_member(business_id) and public.can_access_outlet(outlet_id) and (
    public.has_perm(business_id, 'orders.take') or public.has_perm(business_id, 'kitchen.use')
    or public.has_perm(business_id, 'sales.create') or public.has_perm(business_id, 'sales.view_all')));
create policy order_items_select on public.order_items for select to authenticated
  using (public.is_member(business_id) and public.can_access_outlet(outlet_id) and (
    public.has_perm(business_id, 'orders.take') or public.has_perm(business_id, 'kitchen.use')
    or public.has_perm(business_id, 'sales.create') or public.has_perm(business_id, 'sales.view_all')));
create policy kots_select on public.kots for select to authenticated
  using (public.is_member(business_id) and public.can_access_outlet(outlet_id) and (
    public.has_perm(business_id, 'orders.take') or public.has_perm(business_id, 'kitchen.use')
    or public.has_perm(business_id, 'sales.create') or public.has_perm(business_id, 'sales.view_all')));
create policy order_bills_select on public.order_bills for select to authenticated
  using (public.is_member(business_id) and public.can_access_outlet(outlet_id) and (
    public.has_perm(business_id, 'orders.take') or public.has_perm(business_id, 'kitchen.use')
    or public.has_perm(business_id, 'sales.create') or public.has_perm(business_id, 'sales.view_all')));

-- Supabase grants ALL on new tables by default (and TRUNCATE ignores RLS): start from nothing.
revoke all on public.kitchen_stations, public.modifier_groups, public.modifiers, public.product_modifier_groups,
              public.dining_areas, public.dining_tables, public.orders, public.kots, public.order_items,
              public.order_bills, public.restaurant_counters, public.order_item_removals
  from public, anon, authenticated;
grant select, insert, update, delete on public.kitchen_stations, public.modifier_groups, public.modifiers,
                                        public.product_modifier_groups, public.dining_areas, public.dining_tables
  to authenticated;
grant select on public.orders, public.kots, public.order_items, public.order_bills to authenticated;
grant all on public.kitchen_stations, public.modifier_groups, public.modifiers, public.product_modifier_groups,
             public.dining_areas, public.dining_tables, public.orders, public.kots, public.order_items,
             public.order_bills, public.restaurant_counters, public.order_item_removals
  to service_role;

-- ── Realtime ────────────────────────────────────────────────────────────────
-- Order screens, captains' phones and the kitchen follow these tables live.
-- Guarded so PGlite and projects without the Supabase publication still work.
do $$
declare
  v_table text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime' and not puballtables) then
    foreach v_table in array array['orders', 'order_items', 'kots'] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = v_table
      ) then
        execute format('alter publication supabase_realtime add table public.%I', v_table);
      end if;
    end loop;
  end if;
end;
$$;

-- ── Internal helpers (not callable through the API) ─────────────────────────

-- Next order or KOT number of the day for an outlet. The upsert takes a row
-- lock, so two tills never get the same number.
create or replace function public.next_restaurant_number(p_outlet_id uuid, p_kind text)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_n integer;
begin
  if p_kind is null or p_kind not in ('order', 'kot') then
    raise exception 'Unknown counter %', p_kind;
  end if;
  insert into public.restaurant_counters as c (outlet_id, kind, counter_date, last_value)
  values (p_outlet_id, p_kind, public.ist_today(), 1)
  on conflict (outlet_id, kind, counter_date) do update set last_value = c.last_value + 1
  returning c.last_value into v_n;
  return v_n;
end;
$$;

-- Lock an order for a change after checking that the caller holds one of the
-- permissions and may use its outlet. Unknown and forbidden look the same.
create or replace function public.lock_restaurant_order(p_order_id uuid, p_perms text[])
returns public.orders
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
begin
  select o.* into v_order
  from public.orders o
  where o.id = p_order_id
    and public.can_access_outlet(o.outlet_id)
    and exists (select 1 from unnest(p_perms) k where public.has_perm(o.business_id, k))
  for update of o;
  if not found then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return v_order;
end;
$$;

-- Lock an item's order (always order first, then items), then the item.
-- An item removed on another device answers "stale" to someone who may change
-- its order (lock_restaurant_order checks that first); an id that never
-- existed, or belongs to an order the caller may not change, stays "Not allowed".
create or replace function public.lock_restaurant_item(p_item_id uuid, p_perms text[])
returns public.order_items
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order_id uuid;
  v_item public.order_items;
begin
  select order_id into v_order_id from public.order_items where id = p_item_id;
  if not found then
    select r.order_id into v_order_id from public.order_item_removals r where r.item_id = p_item_id;
    if found then
      perform public.lock_restaurant_order(v_order_id, p_perms);
      raise exception 'This order has just changed. Refresh and try again.' using hint = 'stale';
    end if;
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform public.lock_restaurant_order(v_order_id, p_perms);
  select * into v_item from public.order_items where id = p_item_id and order_id = v_order_id for update;
  if not found then
    raise exception 'This order has just changed. Refresh and try again.' using hint = 'stale';
  end if;
  return v_item;
end;
$$;

-- Items can be added or changed only while the order is open (or waiting to be accepted).
create or replace function public.assert_restaurant_order_editable(p_status text)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if p_status = 'billed' then
    raise exception 'The check for this order has been printed. Reopen the order to change it.'
      using hint = 'order_billed';
  elsif p_status in ('settled', 'cancelled') then
    raise exception 'This order is closed' using hint = 'order_closed';
  end if;
end;
$$;

-- orders.ready_at: set when every item sent to the kitchen is ready or served,
-- cleared again when an item is recalled or a new KOT goes in.
create or replace function public.refresh_restaurant_order_ready(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ready boolean;
begin
  select coalesce(bool_or(status in ('sent', 'preparing', 'ready', 'served'))
                  and not bool_or(status in ('sent', 'preparing')), false)
  into v_ready
  from public.order_items where order_id = p_order_id;

  update public.orders
  set ready_at = case when v_ready then now() else null end
  where id = p_order_id and (ready_at is null) = v_ready;
end;
$$;

-- A cancel / void / comp needs a short reason.
create or replace function public.restaurant_reason(p_reason text)
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if length(v_reason) < 3 then
    raise exception 'Give a reason (at least 3 letters)' using hint = 'reason_required';
  end if;
  if length(v_reason) > 200 then
    raise exception 'Keep the reason under 200 letters' using hint = 'invalid';
  end if;
  return v_reason;
end;
$$;

-- A bill is paid once its invoice is linked, or as soon as an invoice was
-- posted with its key: the settle screen posts first and links after, and a
-- failed link must not let the order change under the invoice. A key whose
-- invoice was cancelled again does not count. Null p_bill_no = any bill.
create or replace function public.restaurant_bill_paid(p_order_id uuid, p_bill_no integer)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.order_bills b
    where b.order_id = p_order_id
      and (p_bill_no is null or b.bill_no = p_bill_no)
      and (b.invoice_id is not null
           or exists (select 1 from public.sales_invoices s
                      where s.client_uuid = b.client_uuid and s.business_id = b.business_id and s.status = 'posted'))
  );
$$;

revoke execute on function public.next_restaurant_number(uuid, text) from public, anon, authenticated;
revoke execute on function public.restaurant_bill_paid(uuid, integer) from public, anon, authenticated;
revoke execute on function public.lock_restaurant_order(uuid, text[]) from public, anon, authenticated;
revoke execute on function public.lock_restaurant_item(uuid, text[]) from public, anon, authenticated;
revoke execute on function public.assert_restaurant_order_editable(text) from public, anon, authenticated;
revoke execute on function public.refresh_restaurant_order_ready(uuid) from public, anon, authenticated;
revoke execute on function public.restaurant_reason(text) from public, anon, authenticated;
grant execute on function public.next_restaurant_number(uuid, text) to service_role;

-- ── Order RPCs ──────────────────────────────────────────────────────────────

-- Open a counter, captain or phone order. Retrying with the same client_uuid
-- returns the same order.
create or replace function public.open_order(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_client_uuid uuid := nullif(p ->> 'client_uuid', '')::uuid;
  v_type text := p ->> 'order_type';
  v_channel text := p ->> 'channel';
  v_table_id uuid := nullif(p ->> 'table_id', '')::uuid;
  v_customer_id uuid := nullif(p ->> 'customer_id', '')::uuid;
  v_guests integer := nullif(p ->> 'guests', '')::integer;
  v_phone text := nullif(trim(coalesce(p ->> 'customer_phone', '')), '');
  v_outlet public.outlets;
  v_order public.orders;
begin
  select * into v_outlet from public.outlets where id = nullif(p ->> 'outlet_id', '')::uuid;
  if not found or not public.has_perm(v_outlet.business_id, 'orders.take')
     or not public.can_access_outlet(v_outlet.id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_client_uuid is null then
    raise exception 'A request id is required' using hint = 'invalid';
  end if;

  -- 1. Idempotency: a retried request returns the order it already opened.
  --    The lock makes a double tap wait for the first call instead of failing.
  perform pg_advisory_xact_lock(hashtextextended('open_order:' || v_client_uuid::text, 0));
  select * into v_order from public.orders where client_uuid = v_client_uuid;
  if found then
    if v_order.outlet_id <> v_outlet.id then
      raise exception 'Duplicate request id' using hint = 'invalid';
    end if;
    return jsonb_build_object('id', v_order.id, 'order_no', v_order.order_no, 'public_token', v_order.public_token);
  end if;

  -- 2. Where and what.
  if not v_outlet.is_active then
    raise exception 'This outlet is not active' using hint = 'outlet_inactive';
  end if;
  if v_outlet.kind <> 'restaurant' then
    raise exception 'This outlet does not take restaurant orders. Turn on restaurant mode in its settings.'
      using hint = 'not_restaurant';
  end if;
  if v_type is null or v_type not in ('dine_in', 'takeaway', 'delivery') then
    raise exception 'Choose dine-in, takeaway or delivery' using hint = 'invalid';
  end if;
  if v_channel is null or v_channel not in ('counter', 'captain', 'phone') then
    raise exception 'Unknown order channel' using hint = 'invalid';
  end if;
  if v_guests is not null and v_guests not between 1 and 99 then
    raise exception 'Guests must be between 1 and 99' using hint = 'invalid';
  end if;
  if v_phone is not null and v_phone !~ '^\+91[6-9][0-9]{9}$' then
    raise exception 'Enter a valid 10-digit mobile number' using hint = 'invalid';
  end if;
  if v_customer_id is not null and not exists (
    select 1 from public.customers c where c.id = v_customer_id and c.business_id = v_outlet.business_id
  ) then
    raise exception 'Customer not found' using hint = 'invalid';
  end if;

  -- 3. Table: same outlet, active and free. The row lock makes two captains
  --    opening the same table at once wait for each other.
  if v_table_id is not null then
    if v_type <> 'dine_in' then
      raise exception 'Only dine-in orders can have a table' using hint = 'invalid';
    end if;
    perform 1 from public.dining_tables t
    where t.id = v_table_id and t.outlet_id = v_outlet.id and t.is_active
    for update;
    if not found then
      raise exception 'This table is not available' using hint = 'table_invalid';
    end if;
    if exists (select 1 from public.orders o where o.table_id = v_table_id and o.status in ('pending', 'open', 'billed')) then
      raise exception 'This table already has a running order' using hint = 'table_busy';
    end if;
  end if;

  insert into public.orders (
    business_id, outlet_id, order_date, order_no, order_type, channel, status, table_id, guests,
    customer_id, customer_name, customer_phone, delivery_address, note,
    service_charge_percent, captain_id, client_uuid, created_by
  ) values (
    v_outlet.business_id, v_outlet.id, public.ist_today(), public.next_restaurant_number(v_outlet.id, 'order'),
    v_type, v_channel, 'open', v_table_id, v_guests,
    v_customer_id,
    nullif(trim(coalesce(p ->> 'customer_name', '')), ''),
    v_phone,
    nullif(trim(coalesce(p ->> 'delivery_address', '')), ''),
    nullif(trim(coalesce(p ->> 'note', '')), ''),
    case when v_type = 'dine_in' then v_outlet.service_charge_percent else 0 end,
    case when v_channel = 'captain' then v_user end,
    v_client_uuid, v_user
  ) returning * into v_order;

  return jsonb_build_object('id', v_order.id, 'order_no', v_order.order_no, 'public_token', v_order.public_token);
end;
$$;

-- Add dishes (or open items) to an order. Prices, GST and add-ons are taken
-- from the menu; anything the client sends for a menu item is ignored.
create or replace function public.add_order_items(p_order_id uuid, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_today date := public.ist_today();
  v_order public.orders;
  v_item jsonb;
  v_product public.products;
  v_parent public.products;
  v_existing public.order_items;
  v_group record;
  v_client uuid;
  v_qty numeric;
  v_bill integer;
  v_note text;
  v_mod_ids uuid[];
  v_mods jsonb;
  v_picked integer;
  v_name text;
  v_price numeric;
  v_rate numeric;
  v_can_open boolean;
  v_status text;
  v_id uuid;
  v_ids uuid[] := '{}';
begin
  v_order := public.lock_restaurant_order(p_order_id, array['orders.take']);
  perform public.assert_restaurant_order_editable(v_order.status);

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one item' using hint = 'invalid';
  end if;
  if jsonb_array_length(p_items) > 100 then
    raise exception 'Add at most 100 items at a time' using hint = 'invalid';
  end if;

  v_can_open := public.has_perm(v_order.business_id, 'sales.price_override')
             or public.has_perm(v_order.business_id, 'menu.manage');
  v_status := case when v_order.status = 'pending' then 'pending' else 'new' end;

  for v_item in select * from jsonb_array_elements(p_items) loop
    -- Idempotency: an item already added by an earlier try is skipped.
    v_client := nullif(v_item ->> 'client_uuid', '')::uuid;
    if v_client is not null then
      select * into v_existing from public.order_items where client_uuid = v_client;
      if found then
        if v_existing.order_id <> v_order.id then
          raise exception 'Duplicate request id' using hint = 'invalid';
        end if;
        v_ids := v_ids || v_existing.id;
        continue;
      end if;
    end if;

    v_qty := nullif(v_item ->> 'quantity', '')::numeric;
    if v_qty is null or v_qty <= 0 or v_qty > 9999 or v_qty <> round(v_qty, 3) then
      raise exception 'Enter a quantity between 0.001 and 9999' using hint = 'invalid';
    end if;
    v_bill := coalesce(nullif(v_item ->> 'bill_no', '')::integer, 1);
    if v_bill not between 1 and 20 then
      raise exception 'Bill number must be between 1 and 20' using hint = 'invalid';
    end if;
    if public.restaurant_bill_paid(v_order.id, v_bill) then
      raise exception 'Bill % of this order has already been paid', v_bill using hint = 'bill_paid';
    end if;
    v_note := nullif(trim(coalesce(v_item ->> 'note', '')), '');
    if length(v_note) > 200 then
      raise exception 'Keep the note under 200 letters' using hint = 'invalid';
    end if;
    v_mod_ids := case when jsonb_typeof(v_item -> 'modifier_ids') = 'array'
                      then array(select x::uuid from jsonb_array_elements_text(v_item -> 'modifier_ids') x)
                      else '{}'::uuid[] end;
    if cardinality(v_mod_ids) <> (select count(distinct x) from unnest(v_mod_ids) x) then
      raise exception 'An add-on was chosen twice' using hint = 'modifiers_invalid';
    end if;

    if nullif(v_item ->> 'product_id', '') is not null then
      -- Menu item.
      select * into v_product from public.products
      where id = (v_item ->> 'product_id')::uuid and business_id = v_order.business_id;
      if not found or not v_product.is_active then
        raise exception 'This item is no longer on the menu' using hint = 'item_unavailable';
      end if;
      v_parent := null;
      if v_product.variant_of is not null then
        select * into v_parent from public.products where id = v_product.variant_of;
        if not v_parent.is_active then
          raise exception 'This item is no longer on the menu' using hint = 'item_unavailable';
        end if;
      end if;
      -- A main dish with sizes is only a menu card (also when its flag was left off).
      if v_product.has_variants
         or exists (select 1 from public.products c where c.variant_of = v_product.id and c.is_active) then
        raise exception 'Choose a size for "%"', v_product.name using hint = 'choose_variant';
      end if;
      if v_product.sold_out_on = v_today or v_parent.sold_out_on = v_today then
        raise exception '"%" is sold out today', coalesce(v_parent.name, v_product.name) using hint = 'sold_out';
      end if;

      -- Every add-on group of the dish (or of its main dish): between min and max picked …
      -- A group whose add-ons are all switched off is skipped, so a required
      -- group with nothing left to choose does not block the dish.
      for v_group in
        select g.id, g.name, g.min_select, g.max_select
        from public.modifier_groups g
        where g.business_id = v_order.business_id and g.is_active
          and exists (select 1 from public.product_modifier_groups pmg
                      where pmg.group_id = g.id and pmg.product_id in (v_product.id, v_product.variant_of))
          and exists (select 1 from public.modifiers m where m.group_id = g.id and m.is_active)
      loop
        select count(*) into v_picked
        from public.modifiers m
        where m.group_id = v_group.id and m.is_active and m.id = any (v_mod_ids);
        if v_picked < v_group.min_select then
          raise exception 'Choose at least % from "%"', v_group.min_select, v_group.name using hint = 'modifiers_invalid';
        end if;
        if v_group.max_select is not null and v_picked > v_group.max_select then
          raise exception 'Choose at most % from "%"', v_group.max_select, v_group.name using hint = 'modifiers_invalid';
        end if;
      end loop;

      -- … and every add-on picked must be an active one of those groups.
      select coalesce(jsonb_agg(jsonb_build_object('modifier_id', m.id, 'group_id', m.group_id,
                                                   'name', m.name, 'price_paise', m.price_paise)
                                order by g.sort_order, g.name, m.sort_order, m.name), '[]'::jsonb)
      into v_mods
      from public.modifiers m
      join public.modifier_groups g on g.id = m.group_id
      where m.id = any (v_mod_ids) and m.is_active and g.is_active and g.business_id = v_order.business_id
        and exists (select 1 from public.product_modifier_groups pmg
                    where pmg.group_id = g.id and pmg.product_id in (v_product.id, v_product.variant_of));
      if jsonb_array_length(v_mods) <> cardinality(v_mod_ids) then
        raise exception 'An add-on you picked is not available for "%"', coalesce(v_parent.name, v_product.name)
          using hint = 'modifiers_invalid';
      end if;

      insert into public.order_items (
        order_id, business_id, outlet_id, product_id, name, variant_label,
        unit_price_paise, price_includes_tax, gst_rate, cess_rate, hsn_code, unit_code,
        quantity, modifiers, note, station_id, status, bill_no, client_uuid, created_by
      ) values (
        v_order.id, v_order.business_id, v_order.outlet_id, v_product.id,
        -- A size is named after its main dish; the size goes in variant_label.
        coalesce(v_parent.name, v_product.name), v_product.variant_label,
        v_product.sale_price_paise, v_product.price_includes_tax, v_product.gst_rate, v_product.cess_rate,
        coalesce(v_product.hsn_code, v_parent.hsn_code), v_product.unit_code,
        v_qty, v_mods, v_note, coalesce(v_product.station_id, v_parent.station_id),
        v_status, v_bill, v_client, v_user
      ) returning id into v_id;
    else
      -- Open item: typed in with its own price, by someone who may set prices.
      if not v_can_open then
        raise exception 'Not allowed' using errcode = '42501';
      end if;
      if cardinality(v_mod_ids) > 0 then
        raise exception 'An open item cannot have add-ons' using hint = 'modifiers_invalid';
      end if;
      v_name := nullif(trim(coalesce(v_item ->> 'name', '')), '');
      if v_name is null or length(v_name) > 200 then
        raise exception 'Enter a name for the item (up to 200 letters)' using hint = 'invalid';
      end if;
      v_price := nullif(v_item ->> 'unit_price_paise', '')::numeric;
      if v_price is null or v_price < 0 or v_price <> trunc(v_price) or v_price > 99999999999 then
        raise exception 'Enter a valid price for "%"', v_name using hint = 'invalid';
      end if;
      v_rate := nullif(v_item ->> 'gst_rate', '')::numeric;
      if v_rate is null or not exists (select 1 from public.gst_rates r where r.rate = v_rate and r.is_active) then
        raise exception 'Choose a valid GST rate for "%"', v_name using hint = 'invalid';
      end if;

      insert into public.order_items (
        order_id, business_id, outlet_id, product_id, name, variant_label,
        unit_price_paise, price_includes_tax, gst_rate, cess_rate, hsn_code, unit_code,
        quantity, modifiers, note, station_id, status, bill_no, client_uuid, created_by
      ) values (
        v_order.id, v_order.business_id, v_order.outlet_id, null, v_name, null,
        v_price::bigint, coalesce(nullif(v_item ->> 'price_includes_tax', '')::boolean, true), v_rate, 0, null, 'NOS',
        v_qty, '[]'::jsonb, v_note, null,
        v_status, v_bill, v_client, v_user
      ) returning id into v_id;
    end if;

    v_ids := v_ids || v_id;
  end loop;

  -- A bill holds at most 300 lines (add-ons and service charge add lines).
  if (select count(*) from public.order_items where order_id = v_order.id and status <> 'void') > 250 then
    raise exception 'An order can have at most 250 items. Start a new order.' using hint = 'too_many_items';
  end if;

  return jsonb_build_object('item_ids', to_jsonb(v_ids));
end;
$$;

-- Change the quantity or note of an item not yet sent to the kitchen.
-- p_quantity null keeps the quantity; p_note null or blank clears the note.
create or replace function public.update_order_item(p_item_id uuid, p_quantity numeric, p_note text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item public.order_items;
  v_status text;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  v_item := public.lock_restaurant_item(p_item_id, array['orders.take']);
  select status into v_status from public.orders where id = v_item.order_id;
  perform public.assert_restaurant_order_editable(v_status);
  if v_item.status not in ('new', 'pending') then
    raise exception 'This item has gone to the kitchen. Void it instead.' using hint = 'item_sent';
  end if;
  -- Paid at the counter before the KOT went out: the invoice is final.
  if public.restaurant_bill_paid(v_item.order_id, v_item.bill_no) then
    raise exception 'This item is on a bill that has been paid' using hint = 'bill_paid';
  end if;
  if p_quantity is not null and (p_quantity <= 0 or p_quantity > 9999 or p_quantity <> round(p_quantity, 3)) then
    raise exception 'Enter a quantity between 0.001 and 9999' using hint = 'invalid';
  end if;
  if length(v_note) > 200 then
    raise exception 'Keep the note under 200 letters' using hint = 'invalid';
  end if;

  update public.order_items
  set quantity = coalesce(p_quantity, quantity), note = v_note
  where id = v_item.id;
end;
$$;

-- Take an item off the order before it goes to the kitchen.
create or replace function public.remove_order_item(p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item public.order_items;
  v_status text;
begin
  v_item := public.lock_restaurant_item(p_item_id, array['orders.take']);
  select status into v_status from public.orders where id = v_item.order_id;
  perform public.assert_restaurant_order_editable(v_status);
  if v_item.status not in ('new', 'pending') then
    raise exception 'This item has gone to the kitchen. Void it instead.' using hint = 'item_sent';
  end if;
  if public.restaurant_bill_paid(v_item.order_id, v_item.bill_no) then
    raise exception 'This item is on a bill that has been paid' using hint = 'bill_paid';
  end if;
  delete from public.order_items where id = v_item.id;
  insert into public.order_item_removals (item_id, order_id) values (v_item.id, v_item.order_id)
  on conflict (item_id) do nothing;
  -- Realtime does not deliver deletes through the outlet filter: touching the
  -- order tells the other screens to refresh.
  update public.orders set updated_at = now() where id = v_item.order_id;
end;
$$;

-- Cancel an item that the kitchen already has (needs orders.void, audited).
create or replace function public.void_order_item(p_item_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_item public.order_items;
  v_order public.orders;
  v_reason text;
begin
  v_item := public.lock_restaurant_item(p_item_id, array['orders.void']);
  select * into v_order from public.orders where id = v_item.order_id;
  if v_order.status not in ('open', 'billed') then
    raise exception 'This order is closed' using hint = 'order_closed';
  end if;
  if v_item.status = 'void' then
    raise exception 'This item is already cancelled' using hint = 'item_void';
  end if;
  if v_item.status not in ('sent', 'preparing', 'ready', 'served') then
    raise exception 'This item has not gone to the kitchen yet. Remove it instead.' using hint = 'item_not_sent';
  end if;
  v_reason := public.restaurant_reason(p_reason);
  if public.restaurant_bill_paid(v_order.id, v_item.bill_no) then
    raise exception 'This item is on a bill that has been paid' using hint = 'bill_paid';
  end if;

  update public.order_items
  set status = 'void', void_reason = v_reason, voided_by = v_user, voided_at = now()
  where id = v_item.id;

  perform public.write_audit(v_order.business_id, v_user, 'order.item_voided', 'order_items', v_item.id,
    jsonb_build_object('status', v_item.status),
    jsonb_build_object('order_id', v_order.id, 'order_no', v_order.order_no, 'name', v_item.name,
                       'variant_label', v_item.variant_label, 'quantity', v_item.quantity,
                       'unit_price_paise', v_item.unit_price_paise, 'reason', v_reason));

  perform public.refresh_restaurant_order_ready(v_order.id);
end;
$$;

-- Give a dish free (or take that back). Billed as a ₹0 line; audited.
create or replace function public.comp_order_item(p_item_id uuid, p_comp boolean, p_reason text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_item public.order_items;
  v_order public.orders;
  v_reason text;
begin
  if p_comp is null then
    raise exception 'Say whether the dish is free or not' using hint = 'invalid';
  end if;
  v_item := public.lock_restaurant_item(p_item_id, array['orders.void']);
  select * into v_order from public.orders where id = v_item.order_id;
  if v_order.status not in ('open', 'billed') then
    raise exception 'This order is closed' using hint = 'order_closed';
  end if;
  if v_item.status = 'void' then
    raise exception 'This item is cancelled' using hint = 'item_void';
  end if;
  if public.restaurant_bill_paid(v_order.id, v_item.bill_no) then
    raise exception 'This item is on a bill that has been paid' using hint = 'bill_paid';
  end if;
  if not p_comp and not v_item.is_comp then
    return;
  end if;
  if p_comp then
    v_reason := public.restaurant_reason(p_reason);
  end if;

  update public.order_items set is_comp = p_comp, comp_reason = v_reason where id = v_item.id;

  perform public.write_audit(v_order.business_id, v_user, 'order.item_comped', 'order_items', v_item.id,
    jsonb_build_object('is_comp', v_item.is_comp, 'comp_reason', v_item.comp_reason),
    jsonb_build_object('is_comp', p_comp, 'reason', v_reason, 'order_id', v_order.id, 'order_no', v_order.order_no,
                       'name', v_item.name, 'variant_label', v_item.variant_label, 'quantity', v_item.quantity,
                       'unit_price_paise', v_item.unit_price_paise));
end;
$$;

-- Send every new item to the kitchen as one KOT.
create or replace function public.send_kot(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_order public.orders;
  v_count integer;
  v_kot_id uuid;
  v_kot_no integer;
begin
  v_order := public.lock_restaurant_order(p_order_id, array['orders.take']);
  if v_order.status = 'cancelled' then
    raise exception 'This order is closed' using hint = 'order_closed';
  end if;

  -- Sending a waiting QR order to the kitchen accepts it.
  if v_order.status = 'pending' then
    update public.orders set status = 'open' where id = v_order.id;
    update public.order_items set status = 'new' where order_id = v_order.id and status = 'pending';
  end if;

  select count(*) into v_count from public.order_items where order_id = v_order.id and status = 'new';
  if v_count = 0 then
    raise exception 'There is nothing new to send to the kitchen' using hint = 'nothing_to_send';
  end if;

  v_kot_no := public.next_restaurant_number(v_order.outlet_id, 'kot');
  insert into public.kots (business_id, outlet_id, order_id, kot_date, kot_no, created_by)
  values (v_order.business_id, v_order.outlet_id, v_order.id, public.ist_today(), v_kot_no, v_user)
  returning id into v_kot_id;

  update public.order_items
  set status = 'sent', kot_id = v_kot_id, sent_at = now()
  where order_id = v_order.id and status = 'new';

  -- More food is coming: the pickup screen shows the token again.
  update public.orders set handed_over_at = null where id = v_order.id and handed_over_at is not null;
  perform public.refresh_restaurant_order_ready(v_order.id);

  return jsonb_build_object('kot_id', v_kot_id, 'kot_no', v_kot_no, 'item_count', v_count);
end;
$$;

-- The KOT print page records when a ticket first went to the printer.
-- A reprint keeps the first time.
create or replace function public.mark_kot_printed(p_kot_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_kot_id uuid;
begin
  select k.id into v_kot_id
  from public.kots k
  where k.id = p_kot_id
    and public.can_access_outlet(k.outlet_id)
    and (public.has_perm(k.business_id, 'orders.take') or public.has_perm(k.business_id, 'kitchen.use'));
  if not found then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.kots set printed_at = now() where id = v_kot_id and printed_at is null;
end;
$$;

-- Kitchen progress: sent → preparing → ready → served (ready → preparing recalls).
create or replace function public.set_item_status(p_item_ids uuid[], p_status text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_orders uuid[];
  v_order_id uuid;
  v_item public.order_items;
begin
  if p_status is null or p_status not in ('preparing', 'ready', 'served') then
    raise exception 'Unknown kitchen status' using hint = 'invalid';
  end if;
  if p_item_ids is null or cardinality(p_item_ids) = 0 then
    return;
  end if;

  select array_agg(distinct order_id order by order_id) into v_orders
  from public.order_items where id = any (p_item_ids);
  if v_orders is null
     or (select count(*) from public.order_items where id = any (p_item_ids))
        <> (select count(distinct x) from unnest(p_item_ids) x) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  foreach v_order_id in array v_orders loop
    perform public.lock_restaurant_order(v_order_id, array['kitchen.use', 'orders.take']);
  end loop;

  for v_item in
    select * from public.order_items where id = any (p_item_ids) order by id for update
  loop
    -- Already there (another screen was quicker) or cancelled: nothing to do.
    continue when v_item.status = p_status or v_item.status = 'void';
    if not ((v_item.status = 'sent' and p_status in ('preparing', 'ready'))
         or (v_item.status = 'preparing' and p_status = 'ready')
         or (v_item.status = 'ready' and p_status in ('preparing', 'served'))) then
      raise exception '"%" cannot be marked % now (it is %)', v_item.name, p_status, v_item.status
        using hint = 'status_invalid';
    end if;
  end loop;

  update public.order_items
  set status = p_status,
      ready_at = case when p_status = 'ready' then now() when p_status = 'preparing' then null else ready_at end,
      served_at = case when p_status = 'served' then now() else served_at end
  where id = any (p_item_ids) and status <> 'void' and status <> p_status;

  foreach v_order_id in array v_orders loop
    perform public.refresh_restaurant_order_ready(v_order_id);
  end loop;
end;
$$;

-- The guest collected the order: ready items become served and the token leaves the pickup screen.
create or replace function public.hand_over_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
begin
  v_order := public.lock_restaurant_order(p_order_id, array['orders.take', 'kitchen.use']);
  if v_order.status = 'pending' then
    raise exception 'Accept the order first' using hint = 'order_pending';
  end if;
  if v_order.status = 'cancelled' then
    raise exception 'This order is closed' using hint = 'order_closed';
  end if;

  update public.order_items set status = 'served', served_at = now()
  where order_id = v_order.id and status = 'ready';
  update public.orders set handed_over_at = now() where id = v_order.id;
  perform public.refresh_restaurant_order_ready(v_order.id);
end;
$$;

-- Move an order to another table of the outlet (null = no table, e.g. the takeaway shelf).
create or replace function public.move_order(p_order_id uuid, p_table_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
begin
  v_order := public.lock_restaurant_order(p_order_id, array['orders.take']);
  if v_order.status not in ('pending', 'open', 'billed') then
    raise exception 'This order is closed' using hint = 'order_closed';
  end if;
  if p_table_id is not distinct from v_order.table_id then
    return;
  end if;

  if p_table_id is not null then
    if v_order.order_type <> 'dine_in' then
      raise exception 'Only dine-in orders can have a table' using hint = 'invalid';
    end if;
    perform 1 from public.dining_tables t
    where t.id = p_table_id and t.outlet_id = v_order.outlet_id and t.is_active
    for update;
    if not found then
      raise exception 'This table is not available' using hint = 'table_invalid';
    end if;
    if exists (
      select 1 from public.orders o
      where o.table_id = p_table_id and o.id <> v_order.id and o.status in ('pending', 'open', 'billed')
    ) then
      raise exception 'This table already has a running order' using hint = 'table_busy';
    end if;
  end if;

  update public.orders set table_id = p_table_id where id = v_order.id;
end;
$$;

-- Merge one open order into another (e.g. two tables joined). Audited.
create or replace function public.merge_orders(p_from_order_id uuid, p_into_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_from public.orders;
  v_into public.orders;
  v_moved integer;
begin
  if p_from_order_id is null or p_into_order_id is null or p_from_order_id = p_into_order_id then
    raise exception 'Choose two different orders' using hint = 'merge_invalid';
  end if;
  -- Lock both in a fixed order so two people merging at once cannot deadlock.
  if p_from_order_id < p_into_order_id then
    v_from := public.lock_restaurant_order(p_from_order_id, array['orders.take']);
    v_into := public.lock_restaurant_order(p_into_order_id, array['orders.take']);
  else
    v_into := public.lock_restaurant_order(p_into_order_id, array['orders.take']);
    v_from := public.lock_restaurant_order(p_from_order_id, array['orders.take']);
  end if;

  if v_from.outlet_id <> v_into.outlet_id then
    raise exception 'Orders of different outlets cannot be merged' using hint = 'merge_invalid';
  end if;
  if v_from.status <> 'open' or v_into.status <> 'open' then
    raise exception 'Only open orders can be merged' using hint = 'merge_invalid';
  end if;
  if public.restaurant_bill_paid(v_from.id, null) or public.restaurant_bill_paid(v_into.id, null) then
    raise exception 'Part of one of these orders has been paid. Settle it first.' using hint = 'order_part_paid';
  end if;

  update public.order_items set order_id = v_into.id where order_id = v_from.id;
  get diagnostics v_moved = row_count;
  update public.kots set order_id = v_into.id where order_id = v_from.id;
  delete from public.order_bills where order_id = v_from.id;

  update public.orders
  set guests = case when v_from.guests is null then guests
                    else least(99, coalesce(guests, 0) + v_from.guests) end,
      handed_over_at = null
  where id = v_into.id;

  update public.orders
  set status = 'cancelled', cancelled_at = now(), cancelled_by = v_user,
      cancel_reason = 'Merged into #' || v_into.order_no, ready_at = null
  where id = v_from.id;

  perform public.write_audit(v_into.business_id, v_user, 'order.merged', 'orders', v_into.id,
    jsonb_build_object('order_id', v_from.id, 'order_no', v_from.order_no, 'table_id', v_from.table_id),
    jsonb_build_object('order_id', v_into.id, 'order_no', v_into.order_no, 'table_id', v_into.table_id,
                       'items_moved', v_moved));

  perform public.refresh_restaurant_order_ready(v_into.id);
end;
$$;

-- Change the details of a running order. Only the keys present in p change.
create or replace function public.update_order(p_order_id uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
  v_outlet public.outlets;
  v_type text;
  v_table_id uuid;
  v_guests integer;
  v_customer_id uuid;
  v_name text;
  v_phone text;
  v_address text;
  v_note text;
  v_discount jsonb;
  v_amount numeric;
  v_percent numeric;
  v_sc numeric;
begin
  v_order := public.lock_restaurant_order(p_order_id, array['orders.take']);
  if v_order.status in ('settled', 'cancelled') then
    raise exception 'This order is closed' using hint = 'order_closed';
  end if;
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'Nothing to change' using hint = 'invalid';
  end if;
  select * into v_outlet from public.outlets where id = v_order.outlet_id;

  v_type := v_order.order_type;
  v_table_id := v_order.table_id;
  v_guests := v_order.guests;
  v_customer_id := v_order.customer_id;
  v_name := v_order.customer_name;
  v_phone := v_order.customer_phone;
  v_address := v_order.delivery_address;
  v_note := v_order.note;
  v_discount := v_order.discount;
  v_sc := v_order.service_charge_percent;

  if p ? 'order_type' then
    v_type := p ->> 'order_type';
    if v_type is null or v_type not in ('dine_in', 'takeaway', 'delivery') then
      raise exception 'Choose dine-in, takeaway or delivery' using hint = 'invalid';
    end if;
    if v_type <> v_order.order_type then
      -- Service charge applies to dine-in only; a takeaway has no table.
      if v_type = 'dine_in' then
        v_sc := v_outlet.service_charge_percent;
      else
        v_sc := 0;
        v_table_id := null;
      end if;
    end if;
  end if;

  if p ? 'guests' then
    v_guests := nullif(p ->> 'guests', '')::integer;
    if v_guests is not null and v_guests not between 1 and 99 then
      raise exception 'Guests must be between 1 and 99' using hint = 'invalid';
    end if;
  end if;

  if p ? 'customer_id' then
    v_customer_id := nullif(p ->> 'customer_id', '')::uuid;
    if v_customer_id is not null and not exists (
      select 1 from public.customers c where c.id = v_customer_id and c.business_id = v_order.business_id
    ) then
      raise exception 'Customer not found' using hint = 'invalid';
    end if;
  end if;
  if p ? 'customer_name' then
    v_name := nullif(trim(coalesce(p ->> 'customer_name', '')), '');
  end if;
  if p ? 'customer_phone' then
    v_phone := nullif(trim(coalesce(p ->> 'customer_phone', '')), '');
    if v_phone is not null and v_phone !~ '^\+91[6-9][0-9]{9}$' then
      raise exception 'Enter a valid 10-digit mobile number' using hint = 'invalid';
    end if;
  end if;
  if p ? 'delivery_address' then
    v_address := nullif(trim(coalesce(p ->> 'delivery_address', '')), '');
  end if;
  if p ? 'note' then
    v_note := nullif(trim(coalesce(p ->> 'note', '')), '');
  end if;

  if p ? 'discount' then
    if not public.has_perm(v_order.business_id, 'sales.discount') then
      raise exception 'Not allowed' using errcode = '42501';
    end if;
    v_discount := p -> 'discount';
    if jsonb_typeof(v_discount) = 'null' then
      v_discount := null;
    elsif jsonb_typeof(v_discount) = 'object' and v_discount ->> 'kind' = 'amount'
          and jsonb_typeof(v_discount -> 'paise') = 'number' then
      v_amount := (v_discount ->> 'paise')::numeric;
      if v_amount < 0 or v_amount <> trunc(v_amount) or v_amount > 99999999999 then
        raise exception 'Enter a valid discount' using hint = 'invalid';
      end if;
      v_discount := case when v_amount = 0 then null
                         else jsonb_build_object('kind', 'amount', 'paise', v_amount::bigint) end;
    elsif jsonb_typeof(v_discount) = 'object' and v_discount ->> 'kind' = 'percent'
          and jsonb_typeof(v_discount -> 'percent') = 'number' then
      v_percent := round((v_discount ->> 'percent')::numeric, 2);
      if v_percent < 0 or v_percent > 100 then
        raise exception 'Enter a valid discount' using hint = 'invalid';
      end if;
      if v_percent > public.max_discount_for(auth.uid(), v_order.business_id) then
        raise exception '%', format('Discount of %s%% is above your limit of %s%%',
                                    v_percent, public.max_discount_for(auth.uid(), v_order.business_id))
          using hint = 'discount_over_limit';
      end if;
      v_discount := case when v_percent = 0 then null
                         else jsonb_build_object('kind', 'percent', 'percent', v_percent) end;
    else
      raise exception 'Enter a valid discount' using hint = 'invalid';
    end if;
  end if;

  if p ? 'service_charge_percent' then
    v_sc := coalesce(nullif(p ->> 'service_charge_percent', '')::numeric, 0);
    if v_sc <> 0 and (v_type <> 'dine_in' or v_sc <> v_outlet.service_charge_percent) then
      raise exception 'Service charge can only be removed or set back to the outlet''s rate' using hint = 'invalid';
    end if;
  end if;

  -- A paid bill was priced with the discount and service charge as they are:
  -- changing either (directly, or through the order type) would make the other
  -- bills disagree with it.
  if (v_discount is distinct from v_order.discount or v_sc is distinct from v_order.service_charge_percent)
     and public.restaurant_bill_paid(v_order.id, null) then
    raise exception 'Part of this order has been paid. The discount and service charge cannot change now.'
      using hint = 'bill_paid';
  end if;

  update public.orders
  set order_type = v_type, table_id = v_table_id, guests = v_guests, customer_id = v_customer_id,
      customer_name = v_name, customer_phone = v_phone, delivery_address = v_address, note = v_note,
      discount = v_discount, service_charge_percent = v_sc
  where id = v_order.id;
end;
$$;

-- Split by item: put items on bill 1, 2, … of their order.
create or replace function public.set_item_bill(p_item_ids uuid[], p_bill_no smallint)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_orders uuid[];
  v_order_id uuid;
  v_order public.orders;
begin
  if p_bill_no is null or p_bill_no not between 1 and 20 then
    raise exception 'Bill number must be between 1 and 20' using hint = 'invalid';
  end if;
  if p_item_ids is null or cardinality(p_item_ids) = 0 then
    return;
  end if;

  select array_agg(distinct order_id order by order_id) into v_orders
  from public.order_items where id = any (p_item_ids);
  if v_orders is null
     or (select count(*) from public.order_items where id = any (p_item_ids))
        <> (select count(distinct x) from unnest(p_item_ids) x) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  foreach v_order_id in array v_orders loop
    v_order := public.lock_restaurant_order(v_order_id, array['orders.take']);
    if v_order.status in ('settled', 'cancelled') then
      raise exception 'This order is closed' using hint = 'order_closed';
    end if;
  end loop;

  if exists (
    select 1 from public.order_items i
    where i.id = any (p_item_ids)
      and (public.restaurant_bill_paid(i.order_id, i.bill_no) or public.restaurant_bill_paid(i.order_id, p_bill_no))
  ) then
    raise exception 'That bill has already been paid' using hint = 'bill_paid';
  end if;

  update public.order_items set bill_no = p_bill_no
  where id = any (p_item_ids) and bill_no <> p_bill_no;
end;
$$;

-- Print the check (open → billed) or reopen it (billed → open).
create or replace function public.set_order_billed(p_order_id uuid, p_billed boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
begin
  if p_billed is null then
    raise exception 'Say whether the check is printed' using hint = 'invalid';
  end if;
  v_order := public.lock_restaurant_order(p_order_id, array['orders.take']);
  if v_order.status = 'pending' then
    raise exception 'Accept the order first' using hint = 'order_pending';
  end if;
  if v_order.status in ('settled', 'cancelled') then
    raise exception 'This order is closed' using hint = 'order_closed';
  end if;

  if p_billed then
    if v_order.status = 'billed' then
      return;
    end if;
    if not exists (select 1 from public.order_items i where i.order_id = v_order.id and i.status <> 'void') then
      raise exception 'Add items before printing the check' using hint = 'order_empty';
    end if;
    update public.orders set status = 'billed', billed_at = now() where id = v_order.id;
  else
    if v_order.status = 'open' then
      return;
    end if;
    update public.orders set status = 'open', billed_at = null where id = v_order.id;
  end if;
end;
$$;

-- Cancel a whole order. Once anything went to the kitchen this needs orders.void.
create or replace function public.cancel_order(p_order_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_order public.orders;
  v_reason text;
  v_sent integer;
begin
  v_order := public.lock_restaurant_order(p_order_id, array['orders.take']);
  if v_order.status = 'cancelled' then
    return;
  end if;
  if v_order.status = 'settled' then
    raise exception 'This order has been paid. Cancel its bill from Sales instead.' using hint = 'order_closed';
  end if;

  select count(*) into v_sent from public.order_items
  where order_id = v_order.id and status in ('sent', 'preparing', 'ready', 'served');
  if v_sent > 0 and not public.has_perm(v_order.business_id, 'orders.void') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_reason := public.restaurant_reason(p_reason);
  if public.restaurant_bill_paid(v_order.id, null) then
    raise exception 'A bill of this order has been paid. Finish settling the order instead.' using hint = 'order_part_paid';
  end if;

  -- Nothing more is made: the kitchen screen drops the items.
  update public.order_items
  set status = 'void', void_reason = 'Order cancelled: ' || v_reason, voided_by = v_user, voided_at = now()
  where order_id = v_order.id and status in ('pending', 'new', 'sent', 'preparing', 'ready');

  update public.orders
  set status = 'cancelled', cancelled_at = now(), cancelled_by = v_user, cancel_reason = v_reason, ready_at = null
  where id = v_order.id;

  perform public.write_audit(v_order.business_id, v_user, 'order.cancelled', 'orders', v_order.id,
    jsonb_build_object('status', v_order.status),
    jsonb_build_object('order_no', v_order.order_no, 'order_date', v_order.order_date, 'reason', v_reason,
                       'items_sent', v_sent));
end;
$$;

-- Accept a waiting QR order: its items become new (ready to send to the kitchen).
create or replace function public.accept_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
begin
  v_order := public.lock_restaurant_order(p_order_id, array['orders.take']);
  if v_order.status in ('open', 'billed') then
    return; -- someone else accepted it already
  end if;
  if v_order.status <> 'pending' then
    raise exception 'This order is closed' using hint = 'order_closed';
  end if;
  update public.orders set status = 'open' where id = v_order.id;
  update public.order_items set status = 'new' where order_id = v_order.id and status = 'pending';
end;
$$;

-- Turn down a waiting QR order. Audited.
create or replace function public.reject_order(p_order_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_order public.orders;
  v_reason text;
begin
  v_order := public.lock_restaurant_order(p_order_id, array['orders.take']);
  if v_order.status = 'cancelled' then
    return;
  end if;
  if v_order.status <> 'pending' then
    raise exception 'This order has already been accepted' using hint = 'order_not_pending';
  end if;
  v_reason := public.restaurant_reason(p_reason);

  update public.order_items
  set status = 'void', void_reason = 'Order rejected: ' || v_reason, voided_by = v_user, voided_at = now()
  where order_id = v_order.id and status = 'pending';

  update public.orders
  set status = 'cancelled', cancelled_at = now(), cancelled_by = v_user, cancel_reason = v_reason
  where id = v_order.id;

  perform public.write_audit(v_order.business_id, v_user, 'order.rejected', 'orders', v_order.id,
    jsonb_build_object('status', v_order.status),
    jsonb_build_object('order_no', v_order.order_no, 'channel', v_order.channel, 'reason', v_reason));
end;
$$;

-- The idempotency key for posting bill n of an order through post_sales_invoice.
create or replace function public.ensure_order_bill(p_order_id uuid, p_bill_no smallint)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
  v_bill public.order_bills;
  v_uuid uuid;
begin
  v_order := public.lock_restaurant_order(p_order_id, array['sales.create']);
  if p_bill_no is null or p_bill_no not between 1 and 20 then
    raise exception 'Bill number must be between 1 and 20' using hint = 'invalid';
  end if;

  select * into v_bill from public.order_bills where order_id = v_order.id and bill_no = p_bill_no for update;
  if found and v_order.status in ('open', 'billed', 'settled') then
    -- The invoice posted with this key was cancelled before it was linked (say from
    -- Sales after a settle that failed half-way): a fresh key, so the bill can be paid again.
    if v_bill.invoice_id is null and v_order.status <> 'settled' and exists (
      select 1 from public.sales_invoices s
      where s.client_uuid = v_bill.client_uuid and s.business_id = v_bill.business_id and s.status = 'cancelled'
    ) then
      update public.order_bills set client_uuid = gen_random_uuid() where id = v_bill.id
      returning client_uuid into v_uuid;
      return v_uuid;
    end if;
    return v_bill.client_uuid; -- a retried settle gets the same key (and so the same invoice)
  end if;
  if v_order.status = 'pending' then
    raise exception 'Accept the order first' using hint = 'order_pending';
  end if;
  if v_order.status not in ('open', 'billed') then
    raise exception 'This order is closed' using hint = 'order_closed';
  end if;
  if not exists (
    select 1 from public.order_items i where i.order_id = v_order.id and i.bill_no = p_bill_no and i.status <> 'void'
  ) then
    raise exception 'Bill % of this order has no items', p_bill_no using hint = 'bill_empty';
  end if;

  insert into public.order_bills (business_id, outlet_id, order_id, bill_no)
  values (v_order.business_id, v_order.outlet_id, v_order.id, p_bill_no)
  returning client_uuid into v_uuid;
  return v_uuid;
end;
$$;

-- Record that bill n was paid with this invoice. When every bill with items
-- is paid the order is settled.
create or replace function public.link_order_bill(p_order_id uuid, p_bill_no smallint, p_invoice_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
  v_bill public.order_bills;
  v_invoice public.sales_invoices;
  v_settled boolean;
begin
  v_order := public.lock_restaurant_order(p_order_id, array['sales.create']);
  if v_order.status = 'pending' then
    raise exception 'Accept the order first' using hint = 'order_pending';
  end if;
  if v_order.status = 'cancelled' then
    raise exception 'This order is closed' using hint = 'order_closed';
  end if;

  select * into v_bill from public.order_bills
  where order_id = v_order.id and bill_no = p_bill_no
  for update;
  if not found then
    raise exception 'Start the bill before linking an invoice to it' using hint = 'bill_missing';
  end if;

  -- The invoice must be the one posted with this bill's key, for this business and outlet.
  select * into v_invoice from public.sales_invoices where id = p_invoice_id;
  if not found or v_invoice.business_id <> v_order.business_id or v_invoice.outlet_id <> v_order.outlet_id
     or v_invoice.client_uuid <> v_bill.client_uuid then
    raise exception 'This invoice does not belong to this bill' using hint = 'invoice_mismatch';
  end if;
  if v_invoice.status <> 'posted' then
    raise exception 'This invoice has been cancelled' using hint = 'invoice_mismatch';
  end if;
  if v_bill.invoice_id is not null and v_bill.invoice_id <> p_invoice_id then
    raise exception 'This bill has already been paid with another invoice' using hint = 'bill_paid';
  end if;

  if v_bill.invoice_id is null then
    update public.order_bills set invoice_id = p_invoice_id where id = v_bill.id;
  end if;

  v_settled := not exists (
    select 1 from public.order_items i
    where i.order_id = v_order.id and i.status <> 'void'
      and not exists (
        select 1 from public.order_bills b
        where b.order_id = i.order_id and b.bill_no = i.bill_no and b.invoice_id is not null
      )
  );
  if v_settled and v_order.status <> 'settled' then
    update public.orders set status = 'settled', settled_at = now() where id = v_order.id;
  end if;

  return jsonb_build_object('settled', v_settled or v_order.status = 'settled');
end;
$$;

-- Mark dishes sold out for today (or available again). A main dish takes its sizes with it.
create or replace function public.set_sold_out(p_product_ids uuid[], p_sold_out boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_product public.products;
  v_count integer := 0;
  v_today date := public.ist_today();
begin
  if p_sold_out is null then
    raise exception 'Say whether the dish is sold out' using hint = 'invalid';
  end if;
  if p_product_ids is null or cardinality(p_product_ids) = 0 then
    return;
  end if;

  for v_product in select * from public.products where id = any (p_product_ids) loop
    v_count := v_count + 1;
    if not (public.has_perm(v_product.business_id, 'menu.manage')
            or public.has_perm(v_product.business_id, 'kitchen.use')) then
      raise exception 'Not allowed' using errcode = '42501';
    end if;
  end loop;
  if v_count <> (select count(distinct x) from unnest(p_product_ids) x) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  if p_sold_out then
    update public.products set sold_out_on = v_today
    where (id = any (p_product_ids) or variant_of = any (p_product_ids))
      and sold_out_on is distinct from v_today;
  else
    -- Back in stock: the dish, its sizes, and the main dish of a size.
    update public.products set sold_out_on = null
    where (id = any (p_product_ids) or variant_of = any (p_product_ids)
           or id in (select p.variant_of from public.products p where p.id = any (p_product_ids)))
      and sold_out_on is not null;
  end if;
end;
$$;

-- ── Privileges for the order functions ──────────────────────────────────────

revoke execute on function public.open_order(jsonb) from public, anon, authenticated;
revoke execute on function public.add_order_items(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.update_order_item(uuid, numeric, text) from public, anon, authenticated;
revoke execute on function public.remove_order_item(uuid) from public, anon, authenticated;
revoke execute on function public.void_order_item(uuid, text) from public, anon, authenticated;
revoke execute on function public.comp_order_item(uuid, boolean, text) from public, anon, authenticated;
revoke execute on function public.send_kot(uuid) from public, anon, authenticated;
revoke execute on function public.mark_kot_printed(uuid) from public, anon, authenticated;
revoke execute on function public.set_item_status(uuid[], text) from public, anon, authenticated;
revoke execute on function public.hand_over_order(uuid) from public, anon, authenticated;
revoke execute on function public.move_order(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.merge_orders(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.update_order(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.set_item_bill(uuid[], smallint) from public, anon, authenticated;
revoke execute on function public.set_order_billed(uuid, boolean) from public, anon, authenticated;
revoke execute on function public.cancel_order(uuid, text) from public, anon, authenticated;
revoke execute on function public.accept_order(uuid) from public, anon, authenticated;
revoke execute on function public.reject_order(uuid, text) from public, anon, authenticated;
revoke execute on function public.ensure_order_bill(uuid, smallint) from public, anon, authenticated;
revoke execute on function public.link_order_bill(uuid, smallint, uuid) from public, anon, authenticated;
revoke execute on function public.set_sold_out(uuid[], boolean) from public, anon, authenticated;

grant execute on function public.open_order(jsonb) to authenticated;
grant execute on function public.add_order_items(uuid, jsonb) to authenticated;
grant execute on function public.update_order_item(uuid, numeric, text) to authenticated;
grant execute on function public.remove_order_item(uuid) to authenticated;
grant execute on function public.void_order_item(uuid, text) to authenticated;
grant execute on function public.comp_order_item(uuid, boolean, text) to authenticated;
grant execute on function public.send_kot(uuid) to authenticated;
grant execute on function public.mark_kot_printed(uuid) to authenticated;
grant execute on function public.set_item_status(uuid[], text) to authenticated;
grant execute on function public.hand_over_order(uuid) to authenticated;
grant execute on function public.move_order(uuid, uuid) to authenticated;
grant execute on function public.merge_orders(uuid, uuid) to authenticated;
grant execute on function public.update_order(uuid, jsonb) to authenticated;
grant execute on function public.set_item_bill(uuid[], smallint) to authenticated;
grant execute on function public.set_order_billed(uuid, boolean) to authenticated;
grant execute on function public.cancel_order(uuid, text) to authenticated;
grant execute on function public.accept_order(uuid) to authenticated;
grant execute on function public.reject_order(uuid, text) to authenticated;
grant execute on function public.ensure_order_bill(uuid, smallint) to authenticated;
grant execute on function public.link_order_bill(uuid, smallint, uuid) to authenticated;
grant execute on function public.set_sold_out(uuid[], boolean) to authenticated;
