-- ════════════════════════════════════════════════════════════════════════════
-- Sethly · 26 · Stock transfers between outlets
-- ════════════════════════════════════════════════════════════════════════════
-- Move stock from one outlet of a business to another: a central kitchen
-- sending prepared items to its cafés, a shop sending packed goods to its café
-- counter (contract: docs/RESTAURANTS.md, W2-TRANSFERS).
--
--   * A transfer is posted at once. In one transaction stock goes down at the
--     source (movement transfer_out) and up at the destination (transfer_in).
--     There is no "in transit" state.
--   * Posted transfers are locked. A mistake is undone by cancelling the
--     transfer, which writes the opposite movements (still transfer_out /
--     transfer_in, with a "Cancelled …" note) so the ledger keeps the story.
--   * Signed-in users only READ transfers. post_stock_transfer and
--     cancel_stock_transfer check inventory.adjust and access to BOTH outlets.
--   * The negative-stock rule is the one sales use (businesses.allow_negative_stock).
--   * Outlet and product names are copied onto the transfer, because a member
--     who works at only one of the two outlets cannot read the other outlet's row.
--   * stock_movements.movement_type already allows transfer_out / transfer_in
--     (widened once in 20261208000100_restaurant_core.sql); not touched here.

-- ── Tables ──────────────────────────────────────────────────────────────────

create table public.stock_transfers (
  id                uuid primary key default gen_random_uuid(),
  business_id       uuid not null references public.businesses (id) on delete cascade,
  -- Counts from 1 per business; cancelled transfers keep their number.
  transfer_no       integer not null check (transfer_no > 0),
  from_outlet_id    uuid not null references public.outlets (id) on delete restrict,
  to_outlet_id      uuid not null references public.outlets (id) on delete restrict,
  from_outlet_name  text not null,
  to_outlet_name    text not null,
  status            text not null default 'posted' check (status in ('posted', 'cancelled')),
  note              text check (note is null or length(note) <= 300),
  -- Idempotency key: a retried "Move stock" returns the transfer already posted.
  client_uuid       uuid not null unique,
  created_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  cancelled_at      timestamptz,
  cancelled_by      uuid references auth.users (id) on delete set null,
  cancel_reason     text check (cancel_reason is null or length(cancel_reason) <= 200),
  updated_at        timestamptz not null default now(),
  unique (business_id, transfer_no),
  constraint stock_transfers_two_outlets check (from_outlet_id <> to_outlet_id),
  constraint stock_transfers_cancel_shape check ((status = 'cancelled') = (cancelled_at is not null))
);

create index stock_transfers_business_created_idx on public.stock_transfers (business_id, created_at desc);
create index stock_transfers_from_outlet_idx on public.stock_transfers (from_outlet_id, created_at desc);
create index stock_transfers_to_outlet_idx on public.stock_transfers (to_outlet_id, created_at desc);
create trigger stock_transfers_set_updated_at before update on public.stock_transfers
  for each row execute function public.set_updated_at();

create table public.stock_transfer_items (
  id            uuid primary key default gen_random_uuid(),
  transfer_id   uuid not null references public.stock_transfers (id) on delete cascade,
  business_id   uuid not null references public.businesses (id) on delete cascade,
  line_no       smallint not null check (line_no between 1 and 200),
  product_id    uuid not null references public.products (id) on delete restrict,
  product_name  text not null,
  quantity      numeric(12,3) not null check (quantity > 0),
  unit_code     text not null references public.units (code),
  created_at    timestamptz not null default now(),
  unique (transfer_id, line_no),
  -- One line per product: the full quantity goes on that line.
  unique (transfer_id, product_id)
);

create index stock_transfer_items_business_idx on public.stock_transfer_items (business_id);
create index stock_transfer_items_product_idx on public.stock_transfer_items (product_id);

-- Transfer numbers per business. Only post_stock_transfer() touches it.
create table public.stock_transfer_counters (
  business_id  uuid primary key references public.businesses (id) on delete cascade,
  last_value   integer not null default 0 check (last_value >= 0)
);

-- ── Guards ──────────────────────────────────────────────────────────────────
-- Whatever code path writes these rows, they stay consistent and locked.

create or replace function public.guard_stock_transfers()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_mutable text[] := array['status', 'cancelled_at', 'cancelled_by', 'cancel_reason', 'updated_at'];
begin
  if tg_op = 'DELETE' then
    -- Only as part of deleting the whole business.
    if exists (select 1 from public.businesses b where b.id = old.business_id) then
      raise exception 'A stock transfer cannot be deleted. Cancel it instead.';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'posted' then
      raise exception 'A new stock transfer must be posted';
    end if;
    if not exists (select 1 from public.outlets o where o.id = new.from_outlet_id and o.business_id = new.business_id)
       or not exists (select 1 from public.outlets o where o.id = new.to_outlet_id and o.business_id = new.business_id) then
      raise exception 'Outlet does not belong to this business';
    end if;
    return new;
  end if;

  if old.status = 'cancelled' then
    raise exception 'A cancelled stock transfer cannot be changed';
  end if;
  if (to_jsonb(new) - v_mutable) is distinct from (to_jsonb(old) - v_mutable) then
    raise exception 'A posted stock transfer cannot be edited. Cancel it and make a new one.';
  end if;
  return new;
end;
$$;

create trigger stock_transfers_guard before insert or update or delete on public.stock_transfers
  for each row execute function public.guard_stock_transfers();

create or replace function public.guard_stock_transfer_items()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1 from public.stock_transfers t
    where t.id = new.transfer_id and t.business_id = new.business_id and t.status = 'posted'
  ) then
    raise exception 'Transfer does not belong to this business';
  end if;
  if not exists (select 1 from public.products p where p.id = new.product_id and p.business_id = new.business_id) then
    raise exception 'Product does not belong to this business';
  end if;
  return new;
end;
$$;

create trigger stock_transfer_items_guard before insert on public.stock_transfer_items
  for each row execute function public.guard_stock_transfer_items();
-- Lines of a posted transfer never change (forbid_change lets a business delete cascade).
create trigger stock_transfer_items_immutable before update or delete on public.stock_transfer_items
  for each row execute function public.forbid_change();

revoke execute on function public.guard_stock_transfers() from public, anon, authenticated;
revoke execute on function public.guard_stock_transfer_items() from public, anon, authenticated;

-- ── Row Level Security and privileges ───────────────────────────────────────

alter table public.stock_transfers          enable row level security;
alter table public.stock_transfer_items     enable row level security;
alter table public.stock_transfer_counters  enable row level security; -- no policies: server only

-- Read-only through the API: inventory.view and access to either outlet.
create policy stock_transfers_select on public.stock_transfers for select to authenticated
  using (public.has_perm(business_id, 'inventory.view')
         and (public.can_access_outlet(from_outlet_id) or public.can_access_outlet(to_outlet_id)));
-- Lines are visible when their transfer is (the transfer's policy applies inside the subquery).
create policy stock_transfer_items_select on public.stock_transfer_items for select to authenticated
  using (exists (select 1 from public.stock_transfers t where t.id = transfer_id));

-- Supabase grants ALL on new tables by default (and TRUNCATE ignores RLS): start from nothing.
revoke all on public.stock_transfers, public.stock_transfer_items, public.stock_transfer_counters
  from public, anon, authenticated;
grant select on public.stock_transfers, public.stock_transfer_items to authenticated;
grant all on public.stock_transfers, public.stock_transfer_items, public.stock_transfer_counters to service_role;

-- ── Internal helper (not callable through the API) ──────────────────────────

-- The sales rule: unless the business allows negative stock, a decrease must
-- not take the level below zero. p_moved is the quantity just taken out, so the
-- message can say what was there.
create or replace function public.transfer_stock_check(p_business_id uuid, p_outlet_id uuid, p_product_id uuid, p_moved numeric)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_qty numeric;
  v_name text;
  v_unit text;
  v_outlet text;
begin
  if (select allow_negative_stock from public.businesses where id = p_business_id) then
    return;
  end if;
  select quantity into v_qty from public.stock_levels where product_id = p_product_id and outlet_id = p_outlet_id;
  if coalesce(v_qty, 0) >= 0 then
    return;
  end if;
  select name, unit_code into v_name, v_unit from public.products where id = p_product_id;
  select name into v_outlet from public.outlets where id = p_outlet_id;
  raise exception 'Not enough stock of "%" at %: % % there, % % needed',
    v_name, v_outlet, trim_scale(coalesce(v_qty, 0) + p_moved), v_unit, trim_scale(p_moved), v_unit
    using errcode = 'P0001', hint = 'insufficient_stock';
end;
$$;

revoke execute on function public.transfer_stock_check(uuid, uuid, uuid, numeric) from public, anon, authenticated;

-- ── Post a transfer ─────────────────────────────────────────────────────────
-- p: {client_uuid, from_outlet_id, to_outlet_id, note?, items: [{product_id, quantity}]}
-- Returns {id, transfer_no}. Safe to retry with the same client_uuid.
create or replace function public.post_stock_transfer(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_client_uuid uuid;
  v_from_id uuid;
  v_to_id uuid;
  v_from public.outlets;
  v_to public.outlets;
  v_transfer public.stock_transfers;
  v_items jsonb;
  v_item jsonb;
  v_line integer := 0;
  v_product public.products;
  v_qty_text text;
  v_qty numeric;
  v_no integer;
  v_note text;
  v_row record;
  v_lines jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'Nothing to transfer' using hint = 'invalid';
  end if;
  v_from_id := nullif(p ->> 'from_outlet_id', '')::uuid;
  v_to_id := nullif(p ->> 'to_outlet_id', '')::uuid;
  if v_from_id is null or v_to_id is null then
    raise exception 'Choose the outlet the stock leaves and the outlet it goes to' using hint = 'invalid';
  end if;

  -- 1. Who: inventory.adjust in the business and access to BOTH outlets.
  --    Unknown and forbidden look the same.
  select * into v_from from public.outlets where id = v_from_id;
  if not found or not public.has_perm(v_from.business_id, 'inventory.adjust')
     or not public.can_access_outlet(v_from.id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into v_to from public.outlets where id = v_to_id;
  if not found or v_to.business_id <> v_from.business_id or not public.can_access_outlet(v_to.id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  -- 2. Idempotency: a retried request returns the transfer it already posted.
  --    The lock makes a double tap wait for the first call instead of failing.
  v_client_uuid := nullif(p ->> 'client_uuid', '')::uuid;
  if v_client_uuid is null then
    raise exception 'A request id is required' using hint = 'invalid';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('post_stock_transfer:' || v_client_uuid::text, 0));
  select * into v_transfer from public.stock_transfers where client_uuid = v_client_uuid;
  if found then
    if v_transfer.business_id <> v_from.business_id or v_transfer.from_outlet_id <> v_from.id
       or v_transfer.to_outlet_id <> v_to.id then
      raise exception 'This request was already used for another transfer. Refresh the page and try again.'
        using hint = 'invalid';
    end if;
    return jsonb_build_object('id', v_transfer.id, 'transfer_no', v_transfer.transfer_no);
  end if;

  -- 3. Where and what.
  if v_from.id = v_to.id then
    raise exception 'Pick two different outlets' using hint = 'same_outlet';
  end if;
  if not v_from.is_active or not v_to.is_active then
    raise exception 'Both outlets must be active' using hint = 'outlet_inactive';
  end if;
  v_items := p -> 'items';
  if v_items is null or jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then
    raise exception 'Add at least one item to move' using hint = 'no_items';
  end if;
  if jsonb_array_length(v_items) > 200 then
    raise exception 'A transfer can have at most 200 items. Split it into two.' using hint = 'too_many_items';
  end if;
  v_note := nullif(trim(coalesce(p ->> 'note', '')), '');
  if v_note is not null and length(v_note) > 300 then
    raise exception 'Keep the note under 300 letters' using hint = 'invalid';
  end if;

  -- 4. The transfer. The counter upsert takes a row lock, so two transfers
  --    never get the same number.
  insert into public.stock_transfer_counters as c (business_id, last_value)
  values (v_from.business_id, 1)
  on conflict (business_id) do update set last_value = c.last_value + 1
  returning c.last_value into v_no;

  insert into public.stock_transfers (business_id, transfer_no, from_outlet_id, to_outlet_id, from_outlet_name,
                                      to_outlet_name, status, note, client_uuid, created_by)
  values (v_from.business_id, v_no, v_from.id, v_to.id, v_from.name, v_to.name, 'posted', v_note, v_client_uuid, v_user)
  returning * into v_transfer;

  -- 5. Lines: products of this business that track stock, one line each.
  for v_item in select value from jsonb_array_elements(v_items) loop
    v_line := v_line + 1;
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Line % is not valid', v_line using hint = 'invalid';
    end if;
    select * into v_product from public.products
    where id = nullif(v_item ->> 'product_id', '')::uuid and business_id = v_from.business_id;
    if not found then
      raise exception 'Line %: product not found', v_line using hint = 'invalid';
    end if;
    if not v_product.track_inventory then
      raise exception 'Stock is not tracked for "%". Turn on stock tracking for it first.', v_product.name
        using hint = 'not_tracked';
    end if;
    v_qty_text := trim(coalesce(v_item ->> 'quantity', ''));
    v_qty := null;
    if v_qty_text ~ '^[0-9]{1,9}(\.[0-9]{1,3})?$' then
      v_qty := v_qty_text::numeric;
    end if;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Enter a quantity greater than zero for "%" (up to 3 decimals)', v_product.name
        using hint = 'invalid_quantity';
    end if;
    if exists (select 1 from public.stock_transfer_items i where i.transfer_id = v_transfer.id and i.product_id = v_product.id) then
      raise exception '"%" is listed twice. Put the full quantity on one line.', v_product.name
        using hint = 'duplicate_item';
    end if;
    insert into public.stock_transfer_items (transfer_id, business_id, line_no, product_id, product_name, quantity, unit_code)
    values (v_transfer.id, v_transfer.business_id, v_line, v_product.id, v_product.name, v_qty, v_product.unit_code);
  end loop;

  -- 6. Stock: out at the source, in at the destination. The movements are
  --    written in (product, outlet) order, so two transfers running at once,
  --    even in opposite directions, lock stock_levels rows in the same order
  --    and cannot deadlock. Then the negative-stock rule at the source, in
  --    line order so the first short line is the one reported.
  insert into public.stock_movements (business_id, outlet_id, product_id, quantity_delta, movement_type,
                                      source_table, source_id, note, created_by)
  select v_transfer.business_id, m.outlet_id, i.product_id, m.sign * i.quantity, m.movement_type,
         'stock_transfers', v_transfer.id, m.note, v_user
  from public.stock_transfer_items i
  cross join (values
    (v_from.id, -1, 'transfer_out', format('Transfer #%s to %s', v_no, v_to.name)),
    (v_to.id,    1, 'transfer_in',  format('Transfer #%s from %s', v_no, v_from.name))
  ) as m (outlet_id, sign, movement_type, note)
  where i.transfer_id = v_transfer.id
  order by i.product_id, m.outlet_id;

  for v_row in
    select i.product_id, i.quantity from public.stock_transfer_items i
    where i.transfer_id = v_transfer.id order by i.line_no
  loop
    perform public.transfer_stock_check(v_transfer.business_id, v_from.id, v_row.product_id, v_row.quantity);
  end loop;

  -- 7. Audit.
  select coalesce(jsonb_agg(jsonb_build_object('product_id', i.product_id, 'product', i.product_name,
                                               'quantity', i.quantity, 'unit', i.unit_code) order by i.line_no), '[]'::jsonb)
  into v_lines
  from public.stock_transfer_items i where i.transfer_id = v_transfer.id;

  perform public.write_audit(v_transfer.business_id, v_user, 'stock.transfer_posted', 'stock_transfers', v_transfer.id, null,
    jsonb_build_object('transfer_no', v_no, 'from_outlet_id', v_from.id, 'from', v_from.name,
                       'to_outlet_id', v_to.id, 'to', v_to.name, 'note', v_note, 'items', v_lines));

  return jsonb_build_object('id', v_transfer.id, 'transfer_no', v_no);
end;
$$;

-- ── Cancel a transfer ───────────────────────────────────────────────────────
-- Writes the opposite movements: out of the destination, back into the source.
-- Fails when the destination has already used the stock and the business does
-- not allow negative stock.
create or replace function public.cancel_stock_transfer(p_transfer_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_transfer public.stock_transfers;
  v_reason text := trim(coalesce(p_reason, ''));
  v_from_name text;
  v_to_name text;
  v_row record;
begin
  -- Who first (unknown and forbidden look the same), then lock the row: a
  -- second cancel at the same moment waits here and then sees it cancelled.
  select * into v_transfer from public.stock_transfers where id = p_transfer_id;
  if not found or not public.has_perm(v_transfer.business_id, 'inventory.adjust')
     or not public.can_access_outlet(v_transfer.from_outlet_id)
     or not public.can_access_outlet(v_transfer.to_outlet_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into v_transfer from public.stock_transfers where id = p_transfer_id for update;
  if v_transfer.status = 'cancelled' then
    raise exception 'This transfer is already cancelled' using hint = 'already_cancelled';
  end if;
  if length(v_reason) < 3 then
    raise exception 'Give a reason (at least 3 letters)' using hint = 'reason_required';
  end if;
  if length(v_reason) > 200 then
    raise exception 'Keep the reason under 200 letters' using hint = 'invalid';
  end if;

  select name into v_from_name from public.outlets where id = v_transfer.from_outlet_id;
  select name into v_to_name from public.outlets where id = v_transfer.to_outlet_id;

  -- The opposite movements, in the same (product, outlet) lock order as posting,
  -- then the negative-stock rule at the destination.
  insert into public.stock_movements (business_id, outlet_id, product_id, quantity_delta, movement_type,
                                      source_table, source_id, note, created_by)
  select v_transfer.business_id, m.outlet_id, i.product_id, m.sign * i.quantity, m.movement_type,
         'stock_transfers', v_transfer.id, m.note, v_user
  from public.stock_transfer_items i
  cross join (values
    (v_transfer.to_outlet_id,   -1, 'transfer_out',
     format('Cancelled transfer #%s: sent back to %s', v_transfer.transfer_no, v_from_name)),
    (v_transfer.from_outlet_id,  1, 'transfer_in',
     format('Cancelled transfer #%s: back from %s', v_transfer.transfer_no, v_to_name))
  ) as m (outlet_id, sign, movement_type, note)
  where i.transfer_id = v_transfer.id
  order by i.product_id, m.outlet_id;

  for v_row in
    select i.product_id, i.quantity from public.stock_transfer_items i
    where i.transfer_id = v_transfer.id order by i.line_no
  loop
    perform public.transfer_stock_check(v_transfer.business_id, v_transfer.to_outlet_id, v_row.product_id, v_row.quantity);
  end loop;

  update public.stock_transfers
  set status = 'cancelled', cancelled_at = now(), cancelled_by = v_user, cancel_reason = v_reason
  where id = v_transfer.id;

  perform public.write_audit(v_transfer.business_id, v_user, 'stock.transfer_cancelled', 'stock_transfers', v_transfer.id,
    jsonb_build_object('status', 'posted', 'transfer_no', v_transfer.transfer_no),
    jsonb_build_object('status', 'cancelled', 'transfer_no', v_transfer.transfer_no, 'reason', v_reason,
                       'from', v_from_name, 'to', v_to_name));
end;
$$;

-- ── Privileges for the transfer functions ───────────────────────────────────

revoke execute on function public.post_stock_transfer(jsonb) from public, anon, authenticated;
revoke execute on function public.cancel_stock_transfer(uuid, text) from public, anon, authenticated;

grant execute on function public.post_stock_transfer(jsonb) to authenticated;
grant execute on function public.cancel_stock_transfer(uuid, text) to authenticated;
