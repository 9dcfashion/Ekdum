-- ════════════════════════════════════════════════════════════════════════════
-- Sethly · 22 · Reward points: programme, rewards, points history, earn and redeem
-- ════════════════════════════════════════════════════════════════════════════
-- Contract: docs/RESTAURANTS.md §2 (W2-LOYALTY).
--
--   * Programme (one per business, off by default): guests earn
--     points_per_100 points for every ₹100 of a restaurant bill
--     (floor(total_paise × points_per_100 / 10000): ₹412 at 20 → 82 points).
--   * Rewards are real dishes the owner picks (a dish or one size of it, never
--     a main dish that only has sizes), each worth some points.
--   * loyalty_ledger is the points history and the only source of a balance
--     (balance = sum(delta)). It is append-only: nobody can change or delete a
--     row (a deleted business or guest takes its rows with it).
--       earn     +  a restaurant bill was paid (order_bills.invoice_id set)
--       reverse  -  that bill was cancelled
--       redeem   -  a reward dish was given free on an order
--       refund   +  that dish was removed, cancelled or charged after all,
--                   or its order was cancelled
--       adjust   ±  the owner added or took away points (audited)
--       expire   -  "Points expire if a guest doesn't visit for N months": written
--                   for the whole balance the next time points move, when the
--                   guest's last activity (earn, redeem or adjust) is older
--                   than expiry_months. Until then the balance reads as 0.
--     One earn and one reverse per bill, one redeem and one refund per order
--     item (unique indexes), so a retry can never count twice. Every change
--     to a guest's points takes a per-guest lock first.
--   * Earning never blocks a payment: a failure inside it is logged as a
--     warning and the bill is still marked paid.
--   * After earning, the guest gets a WhatsApp message (consent
--     'transactional': only guests who said yes to bills on WhatsApp), once
--     per bill (dedupe 'loyalty:<invoice>') and at most once per order (a split
--     bill with the same guest on every part sends the first one only). A
--     message that cannot be queued never undoes the points:
--       "Thanks for coming in, Rohan! You earned 82 points on today's bill of
--        ₹412 at Brew & Bun. Balance: 1,000 points — that's a free Brownie."
--     Meta WhatsApp needs an approved UTILITY template named in
--     META_WA_LOYALTY_TEMPLATE_NAME with 6 body parameters, e.g.
--       "Hi {{1}}, thanks for coming in to {{2}}! You earned {{3}} points on your
--        bill of {{4}}. Balance: {{5}} points. {{6}}"
--     {{1}} first name ("there" when unknown), {{2}} business, {{3}} points
--     earned, {{4}} bill amount, {{5}} balance, {{6}} the reward line.
--   * A reward dish is added to the order as a free (comp) item, quantity 1,
--     snapshotted like add_order_items; its quantity cannot be changed.
--
-- Functions for signed-in users (each checks permissions itself):
--   loyalty_balance(p_customer_id)                customers.view or orders.take
--   redeem_reward(p_order_id, p_reward_id, p_client_uuid default null)
--                                                 orders.take; a retry with the
--                                                 same p_client_uuid returns the
--                                                 reward already given
--   adjust_points(p_customer_id, p_delta, p_note) loyalty.manage (audited)
--   loyalty_overview(p_business_id)               loyalty.manage
-- Programme and rewards are written directly under RLS (loyalty.manage).

-- ── Tables ──────────────────────────────────────────────────────────────────

create table public.loyalty_programs (
  business_id     uuid primary key references public.businesses (id) on delete cascade,
  enabled         boolean not null default false,
  points_per_100  integer not null default 20 check (points_per_100 between 1 and 1000),
  expiry_months   integer not null default 12 check (expiry_months between 1 and 60),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid references auth.users (id) on delete set null
);

create table public.loyalty_rewards (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses (id) on delete cascade,
  -- What the guest sees: "a free <name>".
  name         text not null check (length(btrim(name)) between 1 and 60),
  points       integer not null check (points between 1 and 1000000),
  -- A sellable dish or size. A dish deleted from the menu takes its reward with it.
  product_id   uuid not null references public.products (id) on delete cascade,
  is_active    boolean not null default true,
  sort_order   integer not null default 0,
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- One reward per dish (or size).
create unique index loyalty_rewards_product_uniq on public.loyalty_rewards (business_id, product_id);
create index loyalty_rewards_product_idx on public.loyalty_rewards (product_id);
create trigger loyalty_rewards_set_updated_at before update on public.loyalty_rewards
  for each row execute function public.set_updated_at();

create table public.loyalty_ledger (
  id             uuid primary key default gen_random_uuid(),
  business_id    uuid not null references public.businesses (id) on delete cascade,
  customer_id    uuid not null references public.customers (id) on delete cascade,
  delta          bigint not null check (delta <> 0),
  kind           text not null check (kind in ('earn', 'redeem', 'refund', 'reverse', 'adjust', 'expire')),
  -- No ON DELETE action: invoices, orders and used rewards are never deleted
  -- on their own (a whole business goes in one statement).
  invoice_id     uuid references public.sales_invoices (id),
  order_id       uuid references public.orders (id),
  -- Not a foreign key: the history of a removed dish stays.
  order_item_id  uuid,
  reward_id      uuid references public.loyalty_rewards (id),
  note           text check (note is null or length(note) <= 200),
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  constraint loyalty_ledger_sign check (
    (kind in ('earn', 'refund') and delta > 0)
    or (kind in ('redeem', 'reverse', 'expire') and delta < 0)
    or kind = 'adjust'
  ),
  constraint loyalty_ledger_links check (
    (kind not in ('earn', 'reverse') or invoice_id is not null)
    and (kind not in ('redeem', 'refund') or order_item_id is not null)
  )
);

create index loyalty_ledger_business_idx on public.loyalty_ledger (business_id, created_at desc);
create index loyalty_ledger_customer_idx on public.loyalty_ledger (customer_id, created_at desc);
create index loyalty_ledger_invoice_idx on public.loyalty_ledger (invoice_id) where invoice_id is not null;
create index loyalty_ledger_order_idx on public.loyalty_ledger (order_id) where order_id is not null;
create index loyalty_ledger_reward_idx on public.loyalty_ledger (reward_id) where reward_id is not null;
-- A bill earns once and is reversed once; a reward dish is paid for once and refunded once.
create unique index loyalty_ledger_earn_uniq on public.loyalty_ledger (invoice_id) where kind = 'earn';
create unique index loyalty_ledger_reverse_uniq on public.loyalty_ledger (invoice_id) where kind = 'reverse';
create unique index loyalty_ledger_redeem_uniq on public.loyalty_ledger (order_item_id) where kind = 'redeem';
create unique index loyalty_ledger_refund_uniq on public.loyalty_ledger (order_item_id) where kind = 'refund';

-- ── Guards ──────────────────────────────────────────────────────────────────

create or replace function public.guard_loyalty_programs()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and new.business_id <> old.business_id then
    raise exception 'A reward programme cannot be moved to another business';
  end if;
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;

create trigger loyalty_programs_guard before insert or update on public.loyalty_programs
  for each row execute function public.guard_loyalty_programs();

-- A reward must be a dish of the same business that can be sold as it is.
create or replace function public.guard_loyalty_rewards()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_product public.products;
begin
  if tg_op = 'UPDATE' and new.business_id <> old.business_id then
    raise exception 'A reward cannot be moved to another business';
  end if;
  new.name := btrim(new.name);
  -- Who added it is the signed-in user, never a value sent by the browser; it
  -- does not change later (a deleted user still clears it).
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_at := now();
  else
    new.created_at := old.created_at;
    if new.created_by is not null then
      new.created_by := old.created_by;
    end if;
  end if;
  if tg_op = 'UPDATE' and new.product_id = old.product_id then
    return new;
  end if;
  select * into v_product from public.products where id = new.product_id and business_id = new.business_id;
  if not found then
    raise exception 'Pick a dish from your menu' using hint = 'reward_dish_invalid';
  end if;
  if v_product.has_variants
     or exists (select 1 from public.products c where c.variant_of = v_product.id and c.is_active) then
    raise exception 'Pick a size of "%" for the reward', v_product.name using hint = 'choose_variant';
  end if;
  return new;
end;
$$;

create trigger loyalty_rewards_guard before insert or update on public.loyalty_rewards
  for each row execute function public.guard_loyalty_rewards();

-- Points history is append-only. A deleted business or guest takes its rows
-- with it, and a deleted user leaves created_by empty; nothing else changes.
create or replace function public.guard_loyalty_ledger()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.customers c where c.id = new.customer_id and c.business_id = new.business_id) then
      raise exception 'Guest does not belong to this business';
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.businesses b where b.id = old.business_id)
       or not exists (select 1 from public.customers c where c.id = old.customer_id) then
      return old;
    end if;
    raise exception 'Points history cannot be deleted. Add an adjustment instead.';
  end if;
  if new.created_by is null and old.created_by is not null
     and (to_jsonb(new) - 'created_by') = (to_jsonb(old) - 'created_by') then
    return new;
  end if;
  raise exception 'Points history cannot be changed. Add an adjustment instead.';
end;
$$;

create trigger loyalty_ledger_guard before insert or update or delete on public.loyalty_ledger
  for each row execute function public.guard_loyalty_ledger();

-- Who changed the programme or a reward, and how (Settings → Activity).
create or replace function public.audit_loyalty_settings()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_business uuid := case when tg_op = 'DELETE' then old.business_id else new.business_id end;
  v_keep text[];
begin
  -- A business being deleted takes its audit log with it.
  if not exists (select 1 from public.businesses b where b.id = v_business) then
    return null;
  end if;
  if tg_table_name = 'loyalty_programs' then
    v_keep := array['enabled', 'points_per_100', 'expiry_months'];
    perform public.write_audit(v_business, auth.uid(), 'loyalty.programme_saved', 'loyalty_programs', v_business,
      case when tg_op = 'UPDATE' then (select jsonb_object_agg(k, to_jsonb(old) -> k) from unnest(v_keep) k) end,
      (select jsonb_object_agg(k, to_jsonb(new) -> k) from unnest(v_keep) k));
    return null;
  end if;
  v_keep := array['name', 'points', 'product_id', 'is_active'];
  perform public.write_audit(v_business, auth.uid(),
    case tg_op when 'INSERT' then 'loyalty.reward_added' when 'UPDATE' then 'loyalty.reward_changed'
               else 'loyalty.reward_removed' end,
    'loyalty_rewards', case when tg_op = 'DELETE' then old.id else new.id end,
    case when tg_op <> 'INSERT' then (select jsonb_object_agg(k, to_jsonb(old) -> k) from unnest(v_keep) k) end,
    case when tg_op <> 'DELETE' then (select jsonb_object_agg(k, to_jsonb(new) -> k) from unnest(v_keep) k) end);
  return null;
end;
$$;

create trigger loyalty_programs_audit after insert or update on public.loyalty_programs
  for each row execute function public.audit_loyalty_settings();
create trigger loyalty_rewards_audit after insert or update or delete on public.loyalty_rewards
  for each row execute function public.audit_loyalty_settings();

revoke execute on function public.guard_loyalty_programs() from public, anon, authenticated;
revoke execute on function public.guard_loyalty_rewards() from public, anon, authenticated;
revoke execute on function public.guard_loyalty_ledger() from public, anon, authenticated;
revoke execute on function public.audit_loyalty_settings() from public, anon, authenticated;

-- ── Row Level Security and privileges ───────────────────────────────────────

alter table public.loyalty_programs enable row level security;
alter table public.loyalty_rewards enable row level security;
alter table public.loyalty_ledger enable row level security;

create policy loyalty_programs_select on public.loyalty_programs for select to authenticated
  using (public.is_member(business_id));
create policy loyalty_programs_insert on public.loyalty_programs for insert to authenticated
  with check (public.has_perm(business_id, 'loyalty.manage'));
create policy loyalty_programs_update on public.loyalty_programs for update to authenticated
  using (public.has_perm(business_id, 'loyalty.manage'))
  with check (public.has_perm(business_id, 'loyalty.manage'));

create policy loyalty_rewards_select on public.loyalty_rewards for select to authenticated
  using (public.is_member(business_id));
create policy loyalty_rewards_insert on public.loyalty_rewards for insert to authenticated
  with check (public.has_perm(business_id, 'loyalty.manage'));
create policy loyalty_rewards_update on public.loyalty_rewards for update to authenticated
  using (public.has_perm(business_id, 'loyalty.manage'))
  with check (public.has_perm(business_id, 'loyalty.manage'));
create policy loyalty_rewards_delete on public.loyalty_rewards for delete to authenticated
  using (public.has_perm(business_id, 'loyalty.manage'));

-- Read only, like the guest list. Every write goes through the functions below.
create policy loyalty_ledger_select on public.loyalty_ledger for select to authenticated
  using (public.has_perm(business_id, 'customers.view'));

revoke all on public.loyalty_programs from public, anon, authenticated;
revoke all on public.loyalty_rewards from public, anon, authenticated;
revoke all on public.loyalty_ledger from public, anon, authenticated;
grant select, insert, update on public.loyalty_programs to authenticated;
grant select, insert, update, delete on public.loyalty_rewards to authenticated;
grant select on public.loyalty_ledger to authenticated;
grant all on public.loyalty_programs to service_role;
grant all on public.loyalty_rewards to service_role;
grant all on public.loyalty_ledger to service_role;

-- ── Small helpers (internal) ────────────────────────────────────────────────

-- Points with Indian digit grouping: 1000 → '1,000', 123456 → '1,23,456'.
create or replace function public.loyalty_points_text(p_points bigint)
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_digits text := abs(coalesce(p_points, 0))::text;
  v_head text;
begin
  if length(v_digits) > 3 then
    v_head := left(v_digits, length(v_digits) - 3);
    v_head := regexp_replace(v_head, '(\d)(?=(\d\d)+$)', '\1,', 'g');
    v_digits := v_head || ',' || right(v_digits, 3);
  end if;
  return case when coalesce(p_points, 0) < 0 then '-' else '' end || v_digits;
end;
$$;

-- "Free Brownie" → "Brownie", so a message reads "a free Brownie".
create or replace function public.loyalty_dish_label(p_name text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select regexp_replace(btrim(coalesce(p_name, '')), '^free\s+', '', 'i');
$$;

-- One change to a guest's points at a time.
create or replace function public.loyalty_lock(p_customer_id uuid)
returns void
language sql
set search_path = public, pg_temp
as $$
  select pg_advisory_xact_lock(hashtextextended('loyalty:' || p_customer_id::text, 0));
$$;

-- The raw balance and the last activity (earn, redeem or adjust) of a guest.
create or replace function public.loyalty_state(p_customer_id uuid)
returns table (balance bigint, last_activity timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(l.delta), 0)::bigint,
         max(l.created_at) filter (where l.kind in ('earn', 'redeem', 'adjust'))
  from public.loyalty_ledger l
  where l.customer_id = p_customer_id;
$$;

-- Write off the balance of a guest who has not been active for expiry_months
-- (call with the guest locked). Returns the balance after that.
create or replace function public.loyalty_apply_expiry(p_business_id uuid, p_customer_id uuid, p_actor uuid)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_months integer;
  v_balance bigint;
  v_last timestamptz;
begin
  select expiry_months into v_months from public.loyalty_programs where business_id = p_business_id;
  v_months := coalesce(v_months, 12);
  select s.balance, s.last_activity into v_balance, v_last from public.loyalty_state(p_customer_id) s;
  if v_balance > 0 and v_last is not null and v_last < now() - make_interval(months => v_months) then
    insert into public.loyalty_ledger (business_id, customer_id, delta, kind, note, created_by)
    values (p_business_id, p_customer_id, -v_balance, 'expire', 'No visit for ' || v_months || ' months', p_actor);
    return 0;
  end if;
  return v_balance;
end;
$$;

-- Points for a paid restaurant bill, then the WhatsApp message with the
-- balance. Never raises: the payment must go through whatever happens here.
create or replace function public.loyalty_earn(p_invoice_id uuid, p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_inv       public.sales_invoices;
  v_prog      public.loyalty_programs;
  v_business  public.businesses;
  v_customer  public.customers;
  v_order_cid uuid;
  v_actor     uuid;
  v_points    bigint;
  v_balance   bigint;
  v_entry     uuid;
  v_best      record;
  v_next      record;
  v_first     text;
  v_brand     text;
  v_line      text := '';
  v_text      text;
begin
  select * into v_inv from public.sales_invoices where id = p_invoice_id;
  if not found or v_inv.status <> 'posted' then
    return;
  end if;
  select * into v_prog from public.loyalty_programs where business_id = v_inv.business_id;
  if not found or not v_prog.enabled then
    return;
  end if;
  -- The guest on the bill, else the guest on the order.
  select customer_id into v_order_cid from public.orders where id = p_order_id;
  select * into v_customer from public.customers c
  where c.id = coalesce(v_inv.customer_id, v_order_cid) and c.business_id = v_inv.business_id;
  if not found then
    return;
  end if;
  v_points := floor(v_inv.total_paise::numeric * v_prog.points_per_100 / 10000)::bigint;
  if v_points <= 0 then
    return;
  end if;
  v_actor := coalesce(auth.uid(), v_inv.created_by);

  perform public.loyalty_lock(v_customer.id);
  if exists (select 1 from public.loyalty_ledger where invoice_id = v_inv.id and kind = 'earn') then
    return;
  end if;
  perform public.loyalty_apply_expiry(v_inv.business_id, v_customer.id, v_actor);

  insert into public.loyalty_ledger (business_id, customer_id, delta, kind, invoice_id, order_id, note, created_by)
  values (v_inv.business_id, v_customer.id, v_points, 'earn', v_inv.id, p_order_id,
          'Bill ' || v_inv.invoice_number, v_actor)
  on conflict (invoice_id) where kind = 'earn' do nothing
  returning id into v_entry;
  if v_entry is null or v_customer.phone is null then
    return;
  end if;
  -- One message per guest per order: a table that splits its bill but keeps
  -- the same guest on every part gets the first message only.
  if exists (select 1 from public.loyalty_ledger l
             where l.order_id = p_order_id and l.customer_id = v_customer.id and l.kind = 'earn'
               and l.id <> v_entry) then
    return;
  end if;

  -- The message: what they earned, the balance and what it gets them. A
  -- message that cannot be queued never takes the points away.
  begin
    select s.balance into v_balance from public.loyalty_state(v_customer.id) s;
    select r.name, r.points into v_best
    from public.loyalty_rewards r join public.products p on p.id = r.product_id
    where r.business_id = v_inv.business_id and r.is_active and p.is_active and r.points <= v_balance
    order by r.points desc, r.sort_order, r.name
    limit 1;
    if found then
      v_line := 'that''s a free ' || public.loyalty_dish_label(v_best.name) || '.';
    else
      select r.name, r.points into v_next
      from public.loyalty_rewards r join public.products p on p.id = r.product_id
      where r.business_id = v_inv.business_id and r.is_active and p.is_active and r.points > v_balance
      order by r.points, r.sort_order, r.name
      limit 1;
      if found then
        v_line := 'only ' || public.loyalty_points_text(v_next.points - v_balance) || ' more for a free '
               || public.loyalty_dish_label(v_next.name) || '.';
      end if;
    end if;

    select * into v_business from public.businesses where id = v_inv.business_id;
    v_brand := coalesce(nullif(btrim(coalesce(v_business.trade_name, '')), ''), v_business.legal_name);
    v_first := public.campaign_first_name(v_customer.name);
    v_text := case when v_first = 'there' then 'Thanks for coming in!' else 'Thanks for coming in, ' || v_first || '!' end
           || ' You earned ' || public.loyalty_points_text(v_points) || ' points on today''s bill of '
           || public.day_close_inr(v_inv.total_paise) || ' at ' || v_brand || '. Balance: '
           || public.loyalty_points_text(v_balance) || ' points'
           || case when v_line = '' then '.' else ' — ' || v_line end;

    perform public.queue_message(
      v_inv.business_id, 'whatsapp', v_customer.phone,
      jsonb_build_object(
        'kind', 'loyalty',
        'subject', 'Your points at ' || v_brand,
        'text', v_text,
        'html', null,
        'business_name', v_brand,
        'brand_color', v_business.brand_color,
        'consent', 'transactional',
        'customer_id', v_customer.id,
        'meta_template', jsonb_build_object(
          'name_env', 'META_WA_LOYALTY_TEMPLATE_NAME',
          'params', jsonb_build_array(
            v_first, v_brand, public.loyalty_points_text(v_points), public.day_close_inr(v_inv.total_paise),
            public.loyalty_points_text(v_balance),
            case when v_line = '' then 'Thank you!' else upper(left(v_line, 1)) || substr(v_line, 2) end))),
      'sales_invoices', v_inv.id, v_actor, 'loyalty:' || v_inv.id);
  exception when others then
    raise warning 'The points message for bill % was not queued: %', p_invoice_id, sqlerrm;
  end;
exception when others then
  raise warning 'Reward points were not added for bill %: %', p_invoice_id, sqlerrm;
end;
$$;

-- Give back the points of a reward dish (removed, cancelled, charged after
-- all, or its order cancelled). Does nothing for other dishes or twice.
create or replace function public.loyalty_refund_item(p_item_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_redeem public.loyalty_ledger;
begin
  select * into v_redeem from public.loyalty_ledger where order_item_id = p_item_id and kind = 'redeem';
  if not found then
    return;
  end if;
  perform public.loyalty_lock(v_redeem.customer_id);
  insert into public.loyalty_ledger (business_id, customer_id, delta, kind, order_id, order_item_id, reward_id,
                                     note, created_by)
  values (v_redeem.business_id, v_redeem.customer_id, -v_redeem.delta, 'refund', v_redeem.order_id, p_item_id,
          v_redeem.reward_id, p_note, auth.uid())
  on conflict (order_item_id) where kind = 'refund' do nothing;
end;
$$;

-- An unrefunded reward dish: its points are still spent.
create or replace function public.loyalty_is_reward_item(p_item_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.loyalty_ledger l where l.order_item_id = p_item_id and l.kind = 'redeem')
     and not exists (select 1 from public.loyalty_ledger l where l.order_item_id = p_item_id and l.kind = 'refund');
$$;

revoke execute on function public.loyalty_points_text(bigint) from public, anon, authenticated;
revoke execute on function public.loyalty_dish_label(text) from public, anon, authenticated;
revoke execute on function public.loyalty_lock(uuid) from public, anon, authenticated;
revoke execute on function public.loyalty_state(uuid) from public, anon, authenticated;
revoke execute on function public.loyalty_apply_expiry(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.loyalty_earn(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.loyalty_refund_item(uuid, text) from public, anon, authenticated;
revoke execute on function public.loyalty_is_reward_item(uuid) from public, anon, authenticated;

-- ── Triggers on bills, invoices and orders ──────────────────────────────────

-- Earn when a bill of an order is paid.
create or replace function public.loyalty_on_bill_paid()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.loyalty_earn(new.invoice_id, new.order_id);
  return null;
end;
$$;

create trigger order_bills_loyalty_earn_insert after insert on public.order_bills
  for each row when (new.invoice_id is not null) execute function public.loyalty_on_bill_paid();
create trigger order_bills_loyalty_earn after update of invoice_id on public.order_bills
  for each row when (old.invoice_id is null and new.invoice_id is not null)
  execute function public.loyalty_on_bill_paid();

-- Take the points back when that bill is cancelled (the balance may go below 0).
create or replace function public.loyalty_on_invoice_cancelled()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_earn public.loyalty_ledger;
begin
  select * into v_earn from public.loyalty_ledger where invoice_id = new.id and kind = 'earn';
  if not found then
    return null;
  end if;
  perform public.loyalty_lock(v_earn.customer_id);
  insert into public.loyalty_ledger (business_id, customer_id, delta, kind, invoice_id, order_id, note, created_by)
  values (v_earn.business_id, v_earn.customer_id, -v_earn.delta, 'reverse', new.id, v_earn.order_id,
          'Bill ' || new.invoice_number || ' cancelled', coalesce(auth.uid(), new.cancelled_by))
  on conflict (invoice_id) where kind = 'reverse' do nothing;
  return null;
exception when others then
  raise warning 'Reward points were not taken back for bill %: %', new.id, sqlerrm;
  return null;
end;
$$;

create trigger sales_invoices_loyalty_reverse after update of status on public.sales_invoices
  for each row when (old.status = 'posted' and new.status = 'cancelled')
  execute function public.loyalty_on_invoice_cancelled();

-- Points back for a reward dish that is removed, cancelled or charged after all.
create or replace function public.loyalty_on_item_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    -- A whole order (or business) being deleted: nothing to give back.
    if not exists (select 1 from public.businesses b where b.id = old.business_id)
       or not exists (select 1 from public.orders o where o.id = old.order_id) then
      return null;
    end if;
    perform public.loyalty_refund_item(old.id, 'Points back: reward dish removed');
  elsif new.status = 'void' and old.status <> 'void' then
    perform public.loyalty_refund_item(new.id, 'Points back: reward dish cancelled');
  elsif old.is_comp and not new.is_comp then
    perform public.loyalty_refund_item(new.id, 'Points back: reward dish charged');
  end if;
  return null;
end;
$$;

create trigger order_items_loyalty_refund_delete after delete on public.order_items
  for each row when (old.is_comp) execute function public.loyalty_on_item_change();
create trigger order_items_loyalty_refund after update of status, is_comp on public.order_items
  for each row when ((new.status = 'void' and old.status <> 'void') or (old.is_comp and not new.is_comp))
  execute function public.loyalty_on_item_change();

-- A reward is one dish: its quantity cannot change.
create or replace function public.guard_loyalty_reward_item()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.loyalty_is_reward_item(new.id) then
    raise exception 'A reward is one dish. Remove it and give the reward again.' using hint = 'reward_item';
  end if;
  return new;
end;
$$;

create trigger order_items_loyalty_quantity before update of quantity on public.order_items
  for each row when (old.is_comp and new.quantity <> old.quantity)
  execute function public.guard_loyalty_reward_item();

-- Points back for every reward dish still on an order that is cancelled.
create or replace function public.loyalty_on_order_cancelled()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item uuid;
begin
  for v_item in
    select l.order_item_id
    from public.loyalty_ledger l
    join public.order_items i on i.id = l.order_item_id
    where i.order_id = new.id and l.kind = 'redeem'
  loop
    perform public.loyalty_refund_item(v_item, 'Points back: order cancelled');
  end loop;
  return null;
end;
$$;

create trigger orders_loyalty_refund after update of status on public.orders
  for each row when (new.status = 'cancelled' and old.status <> 'cancelled')
  execute function public.loyalty_on_order_cancelled();

revoke execute on function public.loyalty_on_bill_paid() from public, anon, authenticated;
revoke execute on function public.loyalty_on_invoice_cancelled() from public, anon, authenticated;
revoke execute on function public.loyalty_on_item_change() from public, anon, authenticated;
revoke execute on function public.guard_loyalty_reward_item() from public, anon, authenticated;
revoke execute on function public.loyalty_on_order_cancelled() from public, anon, authenticated;

-- ── Functions for signed-in users ───────────────────────────────────────────

-- A guest's points: the balance (0 once lapsed), when they expire, the next
-- reward and every active reward with whether the guest can have it now.
create or replace function public.loyalty_balance(p_customer_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_customer public.customers;
  v_prog     public.loyalty_programs;
  v_months   integer;
  v_balance  bigint;
  v_last     timestamptz;
  v_lapsed   boolean;
  v_points   bigint;
  v_expires  timestamptz;
  v_rewards  jsonb;
  v_next     jsonb;
  v_earned   bigint;
  v_spent    bigint;
begin
  select * into v_customer from public.customers where id = p_customer_id;
  if not found or not (public.has_perm(v_customer.business_id, 'customers.view')
                       or public.has_perm(v_customer.business_id, 'orders.take')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  select * into v_prog from public.loyalty_programs where business_id = v_customer.business_id;
  v_months := coalesce(v_prog.expiry_months, 12);
  select s.balance, s.last_activity into v_balance, v_last from public.loyalty_state(v_customer.id) s;
  v_lapsed := v_balance > 0 and v_last is not null and v_last < now() - make_interval(months => v_months);
  v_points := case when v_lapsed then 0 else v_balance end;
  v_expires := case when v_points > 0 and v_last is not null then v_last + make_interval(months => v_months) end;

  select coalesce(sum(delta) filter (where kind in ('earn', 'reverse')), 0)::bigint,
         coalesce(-sum(delta) filter (where kind in ('redeem', 'refund')), 0)::bigint
  into v_earned, v_spent
  from public.loyalty_ledger where customer_id = v_customer.id;

  with r as (
    select rw.id, rw.name, rw.points, rw.product_id, rw.sort_order,
           coalesce(p.food_type, parent.food_type) as food_type,
           (p.sold_out_on = public.ist_today() or parent.sold_out_on = public.ist_today()) is true as sold_out,
           p.is_active and coalesce(parent.is_active, true)
             and not p.has_variants
             and not exists (select 1 from public.products c where c.variant_of = p.id and c.is_active) as on_menu
    from public.loyalty_rewards rw
    join public.products p on p.id = rw.product_id
    left join public.products parent on parent.id = p.variant_of
    where rw.business_id = v_customer.business_id and rw.is_active
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id, 'name', r.name, 'points', r.points, 'product_id', r.product_id, 'food_type', r.food_type,
           'sold_out', r.sold_out, 'available', r.on_menu and not r.sold_out,
           'can_afford', r.points <= v_points)
         order by r.points, r.sort_order, r.name), '[]'::jsonb),
         (select jsonb_build_object('id', n.id, 'name', n.name, 'points', n.points, 'short_by', n.points - v_points)
          from r n where n.on_menu and n.points > v_points
          order by n.points, n.sort_order, n.name limit 1)
  into v_rewards, v_next
  from r;

  return jsonb_build_object(
    'customer_id', v_customer.id,
    'enabled', coalesce(v_prog.enabled, false),
    'points_per_100', coalesce(v_prog.points_per_100, 20),
    'expiry_months', v_months,
    'points', v_points,
    'expired_points', case when v_lapsed then v_balance else 0 end,
    'last_activity', v_last,
    'expires_on', case when v_expires is not null then public.ist_date(v_expires) end,
    'expiring_soon', v_expires is not null and v_expires < now() + interval '30 days',
    'earned_total', v_earned,
    'redeemed_total', v_spent,
    'next_reward', v_next,
    'available_rewards', v_rewards
  );
end;
$$;

-- Give a reward: its dish goes on the order as a free item and the points are
-- taken. The guest is the order's guest, or the guest whose phone is on the order.
-- p_client_uuid (the screen makes one per tap) makes a retry safe: the same id
-- returns the reward already given instead of giving it twice.
create or replace function public.redeem_reward(p_order_id uuid, p_reward_id uuid, p_client_uuid uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user     uuid := auth.uid();
  v_today    date := public.ist_today();
  v_order    public.orders;
  v_prog     public.loyalty_programs;
  v_reward   public.loyalty_rewards;
  v_product  public.products;
  v_parent   public.products;
  v_existing public.order_items;
  v_spent    public.loyalty_ledger;
  v_customer uuid;
  v_bill     integer;
  v_try      integer;
  v_balance  bigint;
  v_item     uuid;
begin
  v_order := public.lock_restaurant_order(p_order_id, array['orders.take']);

  -- A retry of a tap that already went through (the order is locked, so two
  -- tries with one id cannot both get past this).
  if p_client_uuid is not null then
    select * into v_existing from public.order_items where client_uuid = p_client_uuid;
    if found then
      select * into v_spent from public.loyalty_ledger where order_item_id = v_existing.id and kind = 'redeem';
      if v_existing.order_id <> v_order.id or v_spent.id is null or v_spent.reward_id is distinct from p_reward_id then
        raise exception 'Duplicate request id' using hint = 'invalid';
      end if;
      select s.balance into v_balance from public.loyalty_state(v_spent.customer_id) s;
      return jsonb_build_object('item_id', v_existing.id, 'bill_no', v_existing.bill_no, 'points', -v_spent.delta,
                                'balance', v_balance,
                                'name', (select r.name from public.loyalty_rewards r where r.id = v_spent.reward_id),
                                'duplicate', true);
    end if;
  end if;

  if v_order.status = 'pending' then
    raise exception 'Accept the order first' using hint = 'order_pending';
  end if;
  if v_order.status not in ('open', 'billed') then
    raise exception 'This order is closed' using hint = 'order_closed';
  end if;

  select * into v_prog from public.loyalty_programs where business_id = v_order.business_id;
  if not found or not v_prog.enabled then
    raise exception 'Reward points are switched off. Turn them on in Rewards.' using hint = 'loyalty_off';
  end if;

  select * into v_reward from public.loyalty_rewards where id = p_reward_id and business_id = v_order.business_id;
  if not found or not v_reward.is_active then
    raise exception 'This reward is no longer available' using hint = 'reward_unavailable';
  end if;

  v_customer := v_order.customer_id;
  if v_customer is null and v_order.customer_phone is not null then
    select c.id into v_customer from public.customers c
    where c.business_id = v_order.business_id and c.phone = v_order.customer_phone;
    if v_customer is not null then
      update public.orders set customer_id = v_customer where id = v_order.id;
    end if;
  end if;
  if v_customer is null then
    raise exception 'Add the guest''s phone number to the order to use points' using hint = 'no_guest';
  end if;

  -- The dish, with the same rules as adding it to an order.
  select * into v_product from public.products where id = v_reward.product_id and business_id = v_order.business_id;
  if not found or not v_product.is_active then
    raise exception 'The dish of this reward is no longer on the menu' using hint = 'item_unavailable';
  end if;
  v_parent := null;
  if v_product.variant_of is not null then
    select * into v_parent from public.products where id = v_product.variant_of;
    if not v_parent.is_active then
      raise exception 'The dish of this reward is no longer on the menu' using hint = 'item_unavailable';
    end if;
  end if;
  if v_product.has_variants
     or exists (select 1 from public.products c where c.variant_of = v_product.id and c.is_active) then
    raise exception 'Pick a size for this reward in Rewards first' using hint = 'choose_variant';
  end if;
  if v_product.sold_out_on = v_today or v_parent.sold_out_on = v_today then
    raise exception '"%" is sold out today', coalesce(v_parent.name, v_product.name) using hint = 'sold_out';
  end if;

  -- Bill 1, or the first bill of the order still to be paid.
  for v_try in
    select b from (select 1 as b union select distinct i.bill_no from public.order_items i
                   where i.order_id = v_order.id and i.status <> 'void') x order by b
  loop
    if not public.restaurant_bill_paid(v_order.id, v_try) then
      v_bill := v_try;
      exit;
    end if;
  end loop;
  if v_bill is null then
    raise exception 'Every bill of this order has been paid' using hint = 'bill_paid';
  end if;
  if (select count(*) from public.order_items where order_id = v_order.id and status <> 'void') >= 250 then
    raise exception 'An order can have at most 250 items. Start a new order.' using hint = 'too_many_items';
  end if;

  perform public.loyalty_lock(v_customer);
  v_balance := public.loyalty_apply_expiry(v_order.business_id, v_customer, v_user);
  if v_balance < v_reward.points then
    raise exception 'Not enough points: the guest has % and this reward needs %',
      public.loyalty_points_text(greatest(v_balance, 0)), public.loyalty_points_text(v_reward.points)
      using hint = 'not_enough_points';
  end if;

  insert into public.order_items (
    order_id, business_id, outlet_id, product_id, name, variant_label,
    unit_price_paise, price_includes_tax, gst_rate, cess_rate, hsn_code, unit_code,
    quantity, modifiers, note, station_id, status, bill_no, is_comp, comp_reason, client_uuid, created_by
  ) values (
    v_order.id, v_order.business_id, v_order.outlet_id, v_product.id,
    coalesce(v_parent.name, v_product.name), v_product.variant_label,
    v_product.sale_price_paise, v_product.price_includes_tax, v_product.gst_rate, v_product.cess_rate,
    coalesce(v_product.hsn_code, v_parent.hsn_code), v_product.unit_code,
    1, '[]'::jsonb, null, coalesce(v_product.station_id, v_parent.station_id), 'new', v_bill,
    true, left('Reward: ' || v_reward.name || ' (' || public.loyalty_points_text(v_reward.points) || ' pts)', 200),
    p_client_uuid, v_user
  ) returning id into v_item;

  insert into public.loyalty_ledger (business_id, customer_id, delta, kind, order_id, order_item_id, reward_id,
                                     note, created_by)
  values (v_order.business_id, v_customer, -v_reward.points, 'redeem', v_order.id, v_item, v_reward.id,
          left('Reward: ' || v_reward.name, 200), v_user);

  perform public.write_audit(v_order.business_id, v_user, 'loyalty.redeemed', 'order_items', v_item,
    jsonb_build_object('points', v_balance),
    jsonb_build_object('points', v_balance - v_reward.points, 'customer_id', v_customer, 'order_id', v_order.id,
                       'order_no', v_order.order_no, 'reward_id', v_reward.id, 'reward', v_reward.name,
                       'reward_points', v_reward.points));

  return jsonb_build_object('item_id', v_item, 'bill_no', v_bill, 'points', v_reward.points,
                            'balance', v_balance - v_reward.points, 'name', v_reward.name,
                            'duplicate', false);
end;
$$;

-- Add or take away points by hand, with a reason. Audited.
create or replace function public.adjust_points(p_customer_id uuid, p_delta integer, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user     uuid := auth.uid();
  v_customer public.customers;
  v_note     text := btrim(coalesce(p_note, ''));
  v_balance  bigint;
begin
  select * into v_customer from public.customers where id = p_customer_id;
  if not found or not public.has_perm(v_customer.business_id, 'loyalty.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_delta is null or p_delta = 0 or abs(p_delta) > 100000 then
    raise exception 'Enter between 1 and 1,00,000 points' using hint = 'invalid';
  end if;
  if length(v_note) < 3 then
    raise exception 'Give a reason (at least 3 letters)' using hint = 'reason_required';
  end if;
  if length(v_note) > 200 then
    raise exception 'Keep the reason under 200 letters' using hint = 'invalid';
  end if;

  perform public.loyalty_lock(v_customer.id);
  v_balance := public.loyalty_apply_expiry(v_customer.business_id, v_customer.id, v_user);
  if p_delta < 0 and v_balance + p_delta < 0 then
    raise exception 'The guest has only % points', public.loyalty_points_text(greatest(v_balance, 0))
      using hint = 'not_enough_points';
  end if;

  insert into public.loyalty_ledger (business_id, customer_id, delta, kind, note, created_by)
  values (v_customer.business_id, v_customer.id, p_delta, 'adjust', v_note, v_user);

  perform public.write_audit(v_customer.business_id, v_user, 'loyalty.points_adjusted', 'customers', v_customer.id,
    jsonb_build_object('points', v_balance),
    jsonb_build_object('points', v_balance + p_delta, 'delta', p_delta, 'note', v_note));

  return jsonb_build_object('points', v_balance + p_delta);
end;
$$;

-- The Rewards page: guests holding points, points out, the last 30 days, the
-- guests with the most points and the latest points activity. Names and phones
-- only for people who may see guests (customers.view); others get the figures.
create or replace function public.loyalty_overview(p_business_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_months  integer;
  v_summary jsonb;
  v_top     jsonb;
  v_recent  jsonb;
  v_month   jsonb;
  v_guests  boolean;
begin
  if p_business_id is null or not public.has_perm(p_business_id, 'loyalty.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_guests := public.has_perm(p_business_id, 'customers.view');
  select expiry_months into v_months from public.loyalty_programs where business_id = p_business_id;
  v_months := coalesce(v_months, 12);

  with per_guest as (
    select l.customer_id, sum(l.delta)::bigint as balance,
           max(l.created_at) filter (where l.kind in ('earn', 'redeem', 'adjust')) as last_activity
    from public.loyalty_ledger l
    where l.business_id = p_business_id
    group by l.customer_id
  ), live as (
    select g.*, case when g.balance > 0 and g.last_activity < now() - make_interval(months => v_months)
                     then 0 else g.balance end as points
    from per_guest g
  )
  select jsonb_build_object(
           'members', count(*) filter (where points > 0),
           'points_out', coalesce(sum(points) filter (where points > 0), 0)),
         coalesce((
           select jsonb_agg(t order by t.points desc, t.name)
           from (
             select lv.customer_id, c.name, c.phone, lv.points, lv.last_activity
             from live lv join public.customers c on c.id = lv.customer_id
             where lv.points > 0 and v_guests
             order by lv.points desc, c.name
             limit 10
           ) t), '[]'::jsonb)
  into v_summary, v_top
  from live;

  select jsonb_build_object(
           'earned', coalesce(sum(delta) filter (where kind in ('earn', 'reverse')), 0),
           'redeemed', coalesce(-sum(delta) filter (where kind in ('redeem', 'refund')), 0),
           'rewards_given', count(*) filter (where kind = 'redeem')
                            - count(*) filter (where kind = 'refund'))
  into v_month
  from public.loyalty_ledger
  where business_id = p_business_id and created_at >= now() - interval '30 days';

  select coalesce(jsonb_agg(t order by t.created_at desc, t.id), '[]'::jsonb)
  into v_recent
  from (
    select l.id, l.customer_id, c.name, l.kind, l.delta, l.note, l.created_at
    from public.loyalty_ledger l join public.customers c on c.id = l.customer_id
    where l.business_id = p_business_id and v_guests
    order by l.created_at desc, l.id
    limit 20
  ) t;

  return v_summary || jsonb_build_object('last_30_days', v_month, 'top_guests', v_top, 'recent', v_recent);
end;
$$;

revoke execute on function public.loyalty_balance(uuid) from public, anon, authenticated;
revoke execute on function public.redeem_reward(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.adjust_points(uuid, integer, text) from public, anon, authenticated;
revoke execute on function public.loyalty_overview(uuid) from public, anon, authenticated;
grant execute on function public.loyalty_balance(uuid) to authenticated;
grant execute on function public.redeem_reward(uuid, uuid, uuid) to authenticated;
grant execute on function public.adjust_points(uuid, integer, text) to authenticated;
grant execute on function public.loyalty_overview(uuid) to authenticated;
