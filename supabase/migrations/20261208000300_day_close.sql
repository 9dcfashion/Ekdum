-- ════════════════════════════════════════════════════════════════════════════
-- Sethly · 18 · Day close and the night report
-- ════════════════════════════════════════════════════════════════════════════
-- At the end of the day the cashier opens Day close (contract:
-- docs/RESTAURANTS.md §2, W1-DAYCLOSE), checks the day's numbers, counts the
-- cash drawer and closes the day. Closing:
--
--   * stores one day_closes row per outlet per date with the cash count and a
--     snapshot of the day's summary (later changes never alter a closed day),
--   * writes the audit entry 'day.closed',
--   * queues the night report to the owner: the business email (email) and the
--     business mobile (WhatsApp), through queue_message() (template 'message').
--
-- The day's numbers come from day_close_build_summary():
--   bills        posted (not cancelled) invoices of the outlet with that invoice_date
--   payments     sales_payments received that date for the outlet's posted invoices,
--                bill payments and later tab collections kept apart; 'credit' = tabs given
--   cash         expected in the drawer = cash received (bills + tab collections)
--                minus cash refunds on credit notes of that date
--   discounts    posted bills with a discount, by the staff member who made the bill
--   item voids   items cancelled after the KOT (orders of that date), by who voided them;
--                items voided because the whole order was cancelled or rejected
--                ('Order cancelled: …' / 'Order rejected: …' on an order that is now
--                cancelled) are counted with the cancelled orders instead
--   free dishes  comped items, by who comped them (from the audit log)
--   orders       by type and channel, cancelled orders (not merges), orders still running
--   top dishes   top 5 menu items by quantity on the day's bills
--
-- Restaurant days are IST calendar dates: bills by invoice_date, payments by
-- received_on, orders (and their voids and comps) by order_date.

-- ── Closed days ─────────────────────────────────────────────────────────────

create table public.day_closes (
  id                   uuid primary key default gen_random_uuid(),
  business_id          uuid not null references public.businesses (id) on delete cascade,
  outlet_id            uuid not null references public.outlets (id) on delete restrict,
  close_date           date not null,
  -- Cash that should be in the drawer (can be below zero after cash refunds).
  expected_cash_paise  bigint not null,
  counted_cash_paise   bigint not null check (counted_cash_paise between 0 and 99999999999),
  -- Counted minus expected: below zero = cash short, above zero = cash over.
  difference_paise     bigint not null,
  -- day_close_build_summary() at the moment of closing.
  summary              jsonb not null check (jsonb_typeof(summary) = 'object'),
  note                 text check (note is null or length(note) <= 500),
  closed_by            uuid references auth.users (id) on delete set null,
  created_at           timestamptz not null default now(),
  unique (outlet_id, close_date),
  constraint day_closes_difference_check check (difference_paise = counted_cash_paise - expected_cash_paise)
);

create index day_closes_business_idx on public.day_closes (business_id, close_date desc);
create index day_closes_closed_by_idx on public.day_closes (closed_by);

-- A closed day is a record of what was counted: it never changes. Only two
-- things may touch a row: deleting the whole business, and clearing closed_by
-- when that person's account is deleted.
create or replace function public.guard_day_closes()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.outlets o where o.id = new.outlet_id and o.business_id = new.business_id) then
      raise exception 'Outlet does not belong to this business';
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.businesses b where b.id = old.business_id) then
      return old;
    end if;
    raise exception 'A closed day cannot be deleted';
  end if;
  if old.closed_by is not null and new.closed_by is null
     and (to_jsonb(new) - 'closed_by') = (to_jsonb(old) - 'closed_by') then
    return new;
  end if;
  raise exception 'A closed day cannot be changed';
end;
$$;

create trigger day_closes_guard before insert or update or delete on public.day_closes
  for each row execute function public.guard_day_closes();

revoke execute on function public.guard_day_closes() from public, anon, authenticated;

-- Read by whoever closes days or reads reports, for the outlets they work at.
-- Written only by close_day().
alter table public.day_closes enable row level security;

create policy day_closes_select on public.day_closes for select to authenticated
  using ((public.has_perm(business_id, 'day.close') or public.has_perm(business_id, 'reports.view'))
         and public.can_access_outlet(outlet_id));

revoke all on public.day_closes from public, anon, authenticated;
grant select on public.day_closes to authenticated;
grant all on public.day_closes to service_role;

-- ── Small helpers (internal) ────────────────────────────────────────────────

-- ₹ amount for messages, Indian digit grouping, paise only when there are any:
-- 4218000 → '₹42,180', 12345678950 → '₹12,34,56,789.50', -5000 → '-₹50'.
create or replace function public.day_close_inr(p_paise bigint)
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_abs bigint := abs(coalesce(p_paise, 0));
  v_rupees text := (v_abs / 100)::text;
  v_paise integer := (v_abs % 100)::integer;
  v_head text;
begin
  if length(v_rupees) > 3 then
    v_head := left(v_rupees, length(v_rupees) - 3);
    v_head := regexp_replace(v_head, '(\d)(?=(\d\d)+$)', '\1,', 'g');
    v_rupees := v_head || ',' || right(v_rupees, 3);
  end if;
  return case when coalesce(p_paise, 0) < 0 then '-' else '' end
      || '₹' || v_rupees
      || case when v_paise = 0 then '' else '.' || lpad(v_paise::text, 2, '0') end;
end;
$$;

-- How a staff member is named in the report: full name, else the email's first part.
create or replace function public.day_close_person(p_user uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select coalesce(nullif(trim(p.full_name), ''), nullif(split_part(coalesce(p.email, ''), '@', 1), ''))
     from public.profiles p where p.id = p_user),
    'Unknown');
$$;

-- What an order item is worth on the menu: quantity × (price + add-ons).
create or replace function public.day_close_item_value(p_quantity numeric, p_unit_price_paise bigint, p_modifiers jsonb)
returns bigint
language sql
immutable
set search_path = public, pg_temp
as $$
  select round(coalesce(p_quantity, 0) * (coalesce(p_unit_price_paise, 0) + coalesce((
    select sum(case when jsonb_typeof(m -> 'price_paise') = 'number' then (m ->> 'price_paise')::numeric else 0 end)
    from jsonb_array_elements(case when jsonb_typeof(p_modifiers) = 'array' then p_modifiers else '[]'::jsonb end) m
  ), 0)))::bigint;
$$;

revoke execute on function public.day_close_inr(bigint) from public, anon, authenticated;
revoke execute on function public.day_close_person(uuid) from public, anon, authenticated;
revoke execute on function public.day_close_item_value(numeric, bigint, jsonb) from public, anon, authenticated;

-- ── The day's numbers (internal: callers check permission first) ────────────

create or replace function public.day_close_build_summary(p_outlet_id uuid, p_date date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_outlet public.outlets;
  v_biz uuid;
  v_sales jsonb;
  v_cancelled_bills jsonb;
  v_modes jsonb;
  v_bills_paid bigint;
  v_collections bigint;
  v_cash_bills bigint;
  v_cash_collections bigint;
  v_refunds bigint;
  v_tabs jsonb;
  v_discounts jsonb;
  v_voids jsonb;
  v_comps jsonb;
  v_orders jsonb;
  v_cancelled jsonb;
  v_running jsonb;
  v_top jsonb;
begin
  select * into v_outlet from public.outlets where id = p_outlet_id;
  if not found then
    raise exception 'Outlet not found' using hint = 'invalid';
  end if;
  if p_date is null then
    raise exception 'Choose a date' using hint = 'invalid';
  end if;
  v_biz := v_outlet.business_id;

  -- Bills of the day.
  select jsonb_build_object(
           'bill_count', count(*),
           'total_paise', coalesce(sum(i.total_paise), 0)::bigint,
           'average_paise', case when count(*) = 0 then 0
                                 else round(sum(i.total_paise)::numeric / count(*))::bigint end,
           'taxable_paise', coalesce(sum(i.taxable_paise), 0)::bigint,
           'tax_paise', coalesce(sum(i.cgst_paise + i.sgst_paise + i.igst_paise + i.cess_paise), 0)::bigint,
           'discount_paise', coalesce(sum(i.discount_paise), 0)::bigint,
           'due_paise', coalesce(sum(i.amount_due_paise), 0)::bigint)
  into v_sales
  from public.sales_invoices i
  where i.outlet_id = p_outlet_id and i.business_id = v_biz and i.invoice_date = p_date and i.status = 'posted';

  select jsonb_build_object('count', count(*), 'total_paise', coalesce(sum(i.total_paise), 0)::bigint)
  into v_cancelled_bills
  from public.sales_invoices i
  where i.outlet_id = p_outlet_id and i.business_id = v_biz and i.invoice_date = p_date and i.status = 'cancelled';

  -- Money received that day, by mode. Payments of bills cancelled since do not count.
  with pay as (
    select sp.mode, sp.is_collection, sp.amount_paise, sp.invoice_id
    from public.sales_payments sp
    join public.sales_invoices i on i.id = sp.invoice_id
    where sp.business_id = v_biz and sp.received_on = p_date
      and i.outlet_id = p_outlet_id and i.status = 'posted'
  ),
  modes as (
    select mode,
           coalesce(sum(amount_paise) filter (where not is_collection), 0)::bigint as bills_paise,
           coalesce(sum(amount_paise) filter (where is_collection), 0)::bigint as collections_paise,
           coalesce(sum(amount_paise), 0)::bigint as total_paise,
           count(*)::int as payment_count
    from pay
    where mode <> 'credit'
    group by mode
  )
  select
    coalesce((select jsonb_agg(jsonb_build_object('mode', m.mode, 'bills_paise', m.bills_paise,
                                                  'collections_paise', m.collections_paise,
                                                  'total_paise', m.total_paise, 'count', m.payment_count)
                               order by coalesce(array_position(array['cash', 'upi', 'card', 'bank_transfer'], m.mode), 9), m.mode)
              from modes m), '[]'::jsonb),
    coalesce((select sum(bills_paise) from modes), 0)::bigint,
    coalesce((select sum(collections_paise) from modes), 0)::bigint,
    coalesce((select bills_paise from modes where mode = 'cash'), 0)::bigint,
    coalesce((select collections_paise from modes where mode = 'cash'), 0)::bigint,
    (select jsonb_build_object('count', count(distinct invoice_id), 'total_paise', coalesce(sum(amount_paise), 0)::bigint)
     from pay where mode = 'credit' and not is_collection)
  into v_modes, v_bills_paid, v_collections, v_cash_bills, v_cash_collections, v_tabs;

  -- Cash handed back on credit notes (returns) that day.
  select coalesce(sum(c.refund_paise), 0)::bigint into v_refunds
  from public.credit_notes c
  where c.outlet_id = p_outlet_id and c.business_id = v_biz and c.credit_note_date = p_date
    and c.refund_mode = 'cash';

  -- Discounts on the day's bills, by who made the bill.
  with d as (
    select i.created_by, i.discount_paise
    from public.sales_invoices i
    where i.outlet_id = p_outlet_id and i.business_id = v_biz and i.invoice_date = p_date
      and i.status = 'posted' and i.discount_paise > 0
  ),
  staff as (
    select created_by, count(*)::int as n, sum(discount_paise)::bigint as amount
    from d group by created_by
  )
  select jsonb_build_object(
           'count', (select count(*) from d),
           'amount_paise', coalesce((select sum(discount_paise) from d), 0)::bigint,
           'by_staff', coalesce((
             select jsonb_agg(jsonb_build_object('user_id', s.created_by, 'name', public.day_close_person(s.created_by),
                                                 'count', s.n, 'amount_paise', s.amount)
                              order by s.amount desc, s.n desc)
             from staff s), '[]'::jsonb))
  into v_discounts;

  -- Items cancelled after the KOT (not those of a cancelled or rejected order).
  with v as (
    select oi.id, oi.name, oi.variant_label, oi.quantity, oi.void_reason, oi.voided_by, oi.voided_at,
           o.order_no, p.food_type,
           public.day_close_item_value(oi.quantity, oi.unit_price_paise, oi.modifiers) as amount
    from public.orders o
    join public.order_items oi on oi.order_id = o.id
    left join public.products p on p.id = oi.product_id
    -- Driven by the day's orders (outlet + date index), not every item ever voided at the outlet.
    where o.outlet_id = p_outlet_id and o.business_id = v_biz and o.order_date = p_date
      and oi.status = 'void'
      -- Only a whole cancelled order can hide its items here: a single item voided with a typed
      -- reason that happens to start with 'Order cancelled:' still counts.
      and not (o.status = 'cancelled'
               and (coalesce(oi.void_reason, '') like 'Order cancelled:%'
                    or coalesce(oi.void_reason, '') like 'Order rejected:%'))
  ),
  staff as (
    select voided_by, count(*)::int as n, sum(amount)::bigint as amount from v group by voided_by
  )
  select jsonb_build_object(
           'count', (select count(*) from v),
           'amount_paise', coalesce((select sum(amount) from v), 0)::bigint,
           'by_staff', coalesce((
             select jsonb_agg(jsonb_build_object('user_id', s.voided_by, 'name', public.day_close_person(s.voided_by),
                                                 'count', s.n, 'amount_paise', s.amount)
                              order by s.n desc, s.amount desc)
             from staff s), '[]'::jsonb),
           'items', coalesce((
             select jsonb_agg(to_jsonb(x) order by x.happened_at desc nulls last) from (
               select v.id, v.name, v.variant_label, v.food_type, v.quantity, v.amount as amount_paise,
                      v.void_reason as reason, public.day_close_person(v.voided_by) as by_name,
                      v.order_no, v.voided_at as happened_at
               from v order by v.voided_at desc nulls last limit 30
             ) x), '[]'::jsonb))
  into v_voids;

  -- Free dishes. Who comped a dish is in the audit log (latest 'order.item_comped').
  with c as (
    select oi.id, oi.name, oi.variant_label, oi.quantity, oi.comp_reason, o.order_no, p.food_type,
           public.day_close_item_value(oi.quantity, oi.unit_price_paise, oi.modifiers) as amount,
           a.actor_id as comped_by, a.created_at as comped_at
    from public.orders o
    join public.order_items oi on oi.order_id = o.id
    left join public.products p on p.id = oi.product_id
    left join lateral (
      select al.actor_id, al.created_at
      from public.audit_log al
      where al.entity = 'order_items' and al.entity_id = oi.id and al.action = 'order.item_comped'
      order by al.created_at desc
      limit 1
    ) a on true
    where o.outlet_id = p_outlet_id and o.business_id = v_biz and o.order_date = p_date and o.status <> 'cancelled'
      and oi.is_comp and oi.status <> 'void'
  ),
  staff as (
    select comped_by, count(*)::int as n, sum(amount)::bigint as amount from c group by comped_by
  )
  select jsonb_build_object(
           'count', (select count(*) from c),
           'amount_paise', coalesce((select sum(amount) from c), 0)::bigint,
           'by_staff', coalesce((
             select jsonb_agg(jsonb_build_object('user_id', s.comped_by, 'name', public.day_close_person(s.comped_by),
                                                 'count', s.n, 'amount_paise', s.amount)
                              order by s.n desc, s.amount desc)
             from staff s), '[]'::jsonb),
           'items', coalesce((
             select jsonb_agg(to_jsonb(x) order by x.happened_at desc nulls last) from (
               select c.id, c.name, c.variant_label, c.food_type, c.quantity, c.amount as amount_paise,
                      c.comp_reason as reason, public.day_close_person(c.comped_by) as by_name,
                      c.order_no, c.comped_at as happened_at
               from c order by c.comped_at desc nulls last limit 30
             ) x), '[]'::jsonb))
  into v_comps;

  -- Orders of the day (merged-away and cancelled orders left out), with what their bills came to.
  with ord as (
    select o.id, o.order_type, o.channel, o.guests
    from public.orders o
    where o.outlet_id = p_outlet_id and o.business_id = v_biz and o.order_date = p_date and o.status <> 'cancelled'
  ),
  paid as (
    select b.order_id, sum(i.total_paise)::bigint as total
    from public.order_bills b
    join public.sales_invoices i on i.id = b.invoice_id and i.status = 'posted'
    where b.order_id in (select id from ord)
    group by b.order_id
  ),
  by_type as (
    select ord.order_type, count(*)::int as n, coalesce(sum(paid.total), 0)::bigint as sales
    from ord left join paid on paid.order_id = ord.id
    group by ord.order_type
  ),
  by_channel as (
    select channel, count(*)::int as n from ord group by channel
  )
  select jsonb_build_object(
           'count', (select count(*) from ord),
           'guests', coalesce((select sum(guests) from ord where order_type = 'dine_in'), 0)::int,
           'by_type', coalesce((
             select jsonb_agg(jsonb_build_object('order_type', t.order_type, 'count', t.n, 'sales_paise', t.sales)
                              order by array_position(array['dine_in', 'takeaway', 'delivery'], t.order_type))
             from by_type t), '[]'::jsonb),
           'by_channel', coalesce((
             select jsonb_agg(jsonb_build_object('channel', ch.channel, 'count', ch.n)
                              order by ch.n desc, ch.channel)
             from by_channel ch), '[]'::jsonb))
  into v_orders;

  -- Whole orders cancelled (or QR orders turned down) that day. A merge is not a cancellation.
  -- "Sent" items are those the kitchen had when the order was cancelled; an item voided on its
  -- own before that is already under item voids, so it is not counted twice.
  with x as (
    select o.id, o.order_no, o.order_type, o.channel, o.cancel_reason, o.cancelled_by, o.cancelled_at,
           exists (select 1 from public.order_items r
                   where r.order_id = o.id and r.void_reason like 'Order rejected:%') as rejected,
           (select count(*) from public.order_items s
            where s.order_id = o.id and s.sent_at is not null
              and (s.status <> 'void' or s.void_reason like 'Order cancelled:%'
                   or s.void_reason like 'Order rejected:%'))::int as items_sent,
           coalesce((select sum(public.day_close_item_value(s.quantity, s.unit_price_paise, s.modifiers))
                     from public.order_items s
                     where s.order_id = o.id and s.sent_at is not null
                       and (s.status <> 'void' or s.void_reason like 'Order cancelled:%'
                            or s.void_reason like 'Order rejected:%')), 0)::bigint as sent_amount
    from public.orders o
    where o.outlet_id = p_outlet_id and o.business_id = v_biz and o.order_date = p_date and o.status = 'cancelled'
      and coalesce(o.cancel_reason, '') !~ '^Merged into #[0-9]+$'
  )
  select jsonb_build_object(
           'count', (select count(*) from x),
           'after_kot', (select count(*) from x where items_sent > 0),
           'list', coalesce((
             select jsonb_agg(to_jsonb(y) order by y.cancelled_at desc nulls last) from (
               select x.id, x.order_no, x.order_type, x.channel, x.cancel_reason as reason,
                      public.day_close_person(x.cancelled_by) as by_name, x.rejected, x.items_sent,
                      x.sent_amount as sent_amount_paise, x.cancelled_at
               from x order by x.cancelled_at desc nulls last limit 30
             ) y), '[]'::jsonb))
  into v_cancelled;

  -- Orders still running (from this day or earlier) at the moment of asking.
  with r as (
    select o.id, o.order_no, o.order_date, o.status, o.order_type, o.created_at, t.name as table_name,
           coalesce((select sum(public.day_close_item_value(oi.quantity, oi.unit_price_paise, oi.modifiers))
                     from public.order_items oi
                     where oi.order_id = o.id and oi.status <> 'void' and not oi.is_comp), 0)::bigint as amount
    from public.orders o
    left join public.dining_tables t on t.id = o.table_id
    where o.outlet_id = p_outlet_id and o.business_id = v_biz
      and o.status in ('pending', 'open', 'billed') and o.order_date <= p_date
  )
  select jsonb_build_object(
           'count', (select count(*) from r),
           'pending', (select count(*) from r where status = 'pending'),
           'open', (select count(*) from r where status = 'open'),
           'billed', (select count(*) from r where status = 'billed'),
           'amount_paise', coalesce((select sum(amount) from r), 0)::bigint,
           'list', coalesce((
             select jsonb_agg(to_jsonb(y) order by y.created_at) from (
               select r.id, r.order_no, r.order_date, r.status, r.order_type, r.table_name,
                      r.amount as amount_paise, r.created_at
               from r order by r.created_at limit 20
             ) y), '[]'::jsonb))
  into v_running;

  -- Best sellers: menu items (not add-ons, free dishes or service charge) on the day's bills.
  select coalesce(jsonb_agg(to_jsonb(t) order by t.quantity desc, t.name), '[]'::jsonb)
  into v_top
  from (
    select it.product_id, max(it.description) as name, max(p.food_type) as food_type,
           sum(it.quantity) as quantity, sum(it.total_paise)::bigint as total_paise
    from public.sales_invoice_items it
    join public.sales_invoices i on i.id = it.invoice_id
    left join public.products p on p.id = it.product_id
    where i.outlet_id = p_outlet_id and i.business_id = v_biz and i.invoice_date = p_date
      and i.status = 'posted' and it.product_id is not null
    group by it.product_id
    order by sum(it.quantity) desc, max(it.description)
    limit 5
  ) t;

  return jsonb_build_object(
    'version', 1,
    'date', p_date,
    'outlet', jsonb_build_object('id', v_outlet.id, 'name', v_outlet.name),
    'generated_at', now(),
    'sales', v_sales,
    'cancelled_bills', v_cancelled_bills,
    'payments', jsonb_build_object('modes', v_modes, 'received_paise', v_bills_paid + v_collections,
                                   'bills_paise', v_bills_paid, 'collections_paise', v_collections),
    'tabs', v_tabs,
    'cash', jsonb_build_object('bills_paise', v_cash_bills, 'collections_paise', v_cash_collections,
                               'received_paise', v_cash_bills + v_cash_collections, 'refunds_paise', v_refunds,
                               'expected_paise', v_cash_bills + v_cash_collections - v_refunds),
    'discounts', v_discounts,
    'voids', v_voids,
    'comps', v_comps,
    'orders', v_orders || jsonb_build_object('cancelled', v_cancelled, 'running', v_running),
    'top_dishes', v_top
  );
end;
$$;

revoke execute on function public.day_close_build_summary(uuid, date) from public, anon, authenticated;

-- ── The night report text ───────────────────────────────────────────────────
-- Short and WhatsApp-friendly (*bold*). p_close is null for the automatic
-- report sent when nobody closed the day. Returns {subject, text, params}:
-- params fill the Meta template META_WA_NIGHT_REPORT_TEMPLATE_NAME, body e.g.
--   Night report for {{1}}, {{2}}. Sales {{3}} from {{4}} bills. Cash {{5}}, UPI {{6}},
--   Card {{7}}. Cash drawer: {{8}}. Cancelled after KOT: {{9}}. Discounts: {{10}}.
--   Free dishes: {{11}}.
create or replace function public.day_close_report(p_business_name text, p_summary jsonb, p_close public.day_closes)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_s jsonb := coalesce(p_summary, '{}'::jsonb);
  v_outlet text := coalesce(nullif(trim(v_s #>> '{outlet,name}'), ''), 'Outlet');
  v_place text;
  v_date date := coalesce((v_s ->> 'date')::date, public.ist_today());
  v_date_label text := to_char(v_date, 'Dy, FMDD Mon YYYY');
  v_bills integer := coalesce((v_s #>> '{sales,bill_count}')::integer, 0);
  v_total bigint := coalesce((v_s #>> '{sales,total_paise}')::bigint, 0);
  v_avg bigint := coalesce((v_s #>> '{sales,average_paise}')::bigint, 0);
  v_cash bigint := 0;
  v_upi bigint := 0;
  v_card bigint := 0;
  v_bank bigint := 0;
  v_expected bigint := coalesce((v_s #>> '{cash,expected_paise}')::bigint, 0);
  v_lines text[] := '{}';
  v_drawer text;
  v_voids text;
  v_discounts text;
  v_comps text;
  v_names text;
  v_n integer;
  v_amount bigint;
  v_top text;
begin
  v_place := case when nullif(trim(coalesce(p_business_name, '')), '') is null
                       or lower(trim(p_business_name)) = lower(v_outlet)
                  then v_outlet else trim(p_business_name) || ' – ' || v_outlet end;

  select coalesce(sum((m ->> 'total_paise')::bigint) filter (where m ->> 'mode' = 'cash'), 0),
         coalesce(sum((m ->> 'total_paise')::bigint) filter (where m ->> 'mode' = 'upi'), 0),
         coalesce(sum((m ->> 'total_paise')::bigint) filter (where m ->> 'mode' = 'card'), 0),
         coalesce(sum((m ->> 'total_paise')::bigint) filter (where m ->> 'mode' = 'bank_transfer'), 0)
  into v_cash, v_upi, v_card, v_bank
  from jsonb_array_elements(coalesce(v_s #> '{payments,modes}', '[]'::jsonb)) m;

  -- Cash drawer.
  if p_close.id is null then
    v_drawer := 'not counted yet, expected ' || public.day_close_inr(v_expected);
  elsif p_close.difference_paise < 0 then
    v_drawer := 'short by ' || public.day_close_inr(-p_close.difference_paise)
             || ' (counted ' || public.day_close_inr(p_close.counted_cash_paise)
             || ', expected ' || public.day_close_inr(p_close.expected_cash_paise) || ')';
  elsif p_close.difference_paise > 0 then
    v_drawer := 'over by ' || public.day_close_inr(p_close.difference_paise)
             || ' (counted ' || public.day_close_inr(p_close.counted_cash_paise)
             || ', expected ' || public.day_close_inr(p_close.expected_cash_paise) || ')';
  else
    v_drawer := 'matches, ' || public.day_close_inr(p_close.counted_cash_paise);
  end if;

  -- "Name 2, Name 1" for the top three people.
  v_n := coalesce((v_s #>> '{voids,count}')::integer, 0);
  v_amount := coalesce((v_s #>> '{voids,amount_paise}')::bigint, 0);
  if v_n = 0 then
    v_voids := 'none';
  else
    select string_agg(left(e ->> 'name', 30) || ' ' || (e ->> 'count'), ', ' order by ord)
    into v_names
    from jsonb_array_elements(coalesce(v_s #> '{voids,by_staff}', '[]'::jsonb)) with ordinality as t(e, ord)
    where ord <= 3;
    v_voids := v_n || case when v_n = 1 then ' item, ' else ' items, ' end || public.day_close_inr(v_amount)
            || coalesce(' (' || v_names || ')', '');
  end if;

  v_n := coalesce((v_s #>> '{discounts,count}')::integer, 0);
  v_amount := coalesce((v_s #>> '{discounts,amount_paise}')::bigint, 0);
  if v_n = 0 then
    v_discounts := 'none';
  else
    select string_agg(left(e ->> 'name', 30) || ' ' || public.day_close_inr((e ->> 'amount_paise')::bigint), ', ' order by ord)
    into v_names
    from jsonb_array_elements(coalesce(v_s #> '{discounts,by_staff}', '[]'::jsonb)) with ordinality as t(e, ord)
    where ord <= 3;
    v_discounts := public.day_close_inr(v_amount) || ' on ' || v_n || case when v_n = 1 then ' bill' else ' bills' end
                || coalesce(' (' || v_names || ')', '');
  end if;

  v_n := coalesce((v_s #>> '{comps,count}')::integer, 0);
  v_amount := coalesce((v_s #>> '{comps,amount_paise}')::bigint, 0);
  if v_n = 0 then
    v_comps := 'none';
  else
    select string_agg(left(e ->> 'name', 30) || ' ' || (e ->> 'count'), ', ' order by ord)
    into v_names
    from jsonb_array_elements(coalesce(v_s #> '{comps,by_staff}', '[]'::jsonb)) with ordinality as t(e, ord)
    where ord <= 3;
    v_comps := v_n || case when v_n = 1 then ' dish, ' else ' dishes, ' end || public.day_close_inr(v_amount)
            || coalesce(' (' || v_names || ')', '');
  end if;

  -- The message.
  v_lines := v_lines || ('*Night report · ' || v_outlet || '*');
  v_lines := v_lines || (case when v_place = v_outlet then '' else trim(p_business_name) || ' · ' end || v_date_label);
  v_lines := v_lines || ''::text;
  if v_bills = 0 then
    v_lines := v_lines || 'No bills.'::text;
  else
    v_lines := v_lines || ('Sales: *' || public.day_close_inr(v_total) || '* from ' || v_bills
                           || case when v_bills = 1 then ' bill' else ' bills' end
                           || ' (avg ' || public.day_close_inr(v_avg) || ')');
  end if;
  v_lines := v_lines || ('Cash ' || public.day_close_inr(v_cash) || ' · UPI ' || public.day_close_inr(v_upi)
                         || ' · Card ' || public.day_close_inr(v_card)
                         || case when v_bank > 0 then ' · Bank ' || public.day_close_inr(v_bank) else '' end);
  if coalesce((v_s #>> '{tabs,total_paise}')::bigint, 0) > 0 then
    v_lines := v_lines || ('Tabs given: ' || public.day_close_inr((v_s #>> '{tabs,total_paise}')::bigint)
                           || ' on ' || (v_s #>> '{tabs,count}')
                           || case when (v_s #>> '{tabs,count}') = '1' then ' bill' else ' bills' end);
  end if;
  v_lines := v_lines || ''::text;
  v_lines := v_lines || ('Cash drawer: ' || v_drawer);
  v_lines := v_lines || ('Cancelled after KOT: ' || v_voids);
  v_n := coalesce((v_s #>> '{orders,cancelled,count}')::integer, 0);
  if v_n > 0 then
    select string_agg(distinct left(e ->> 'by_name', 30), ', ')
    into v_names
    from jsonb_array_elements(coalesce(v_s #> '{orders,cancelled,list}', '[]'::jsonb)) e;
    v_lines := v_lines || ('Orders cancelled: ' || v_n
                           || case when coalesce((v_s #>> '{orders,cancelled,after_kot}')::integer, 0) > 0
                                   then ', ' || (v_s #>> '{orders,cancelled,after_kot}') || ' after KOT' else '' end
                           || coalesce(' (' || v_names || ')', ''));
  end if;
  v_lines := v_lines || ('Discounts: ' || v_discounts);
  v_lines := v_lines || ('Free dishes: ' || v_comps);
  if coalesce((v_s #>> '{cancelled_bills,count}')::integer, 0) > 0 then
    v_lines := v_lines || ('Bills cancelled: ' || (v_s #>> '{cancelled_bills,count}') || ', '
                           || public.day_close_inr((v_s #>> '{cancelled_bills,total_paise}')::bigint));
  end if;
  v_n := coalesce((v_s #>> '{orders,running,count}')::integer, 0);
  if v_n > 0 then
    v_lines := v_lines || ('Still open: ' || v_n || case when v_n = 1 then ' order, ' else ' orders, ' end
                           || public.day_close_inr(coalesce((v_s #>> '{orders,running,amount_paise}')::bigint, 0))
                           || ' not billed');
  end if;

  select string_agg(left(e ->> 'name', 40) || ' ' || trim(to_char((e ->> 'quantity')::numeric, 'FM999999990.###'), '.'),
                    ', ' order by ord)
  into v_top
  from jsonb_array_elements(coalesce(v_s -> 'top_dishes', '[]'::jsonb)) with ordinality as t(e, ord)
  where ord <= 3;
  if v_top is not null then
    v_lines := v_lines || ''::text;
    v_lines := v_lines || ('Top: ' || v_top);
  end if;

  if p_close.id is not null then
    v_lines := v_lines || ''::text;
    v_lines := v_lines || ('Closed by ' || public.day_close_person(p_close.closed_by) || ' at '
                           || to_char(p_close.created_at at time zone 'Asia/Kolkata', 'FMHH12:MI am') || '.');
    if p_close.note is not null then
      v_lines := v_lines || ('Note: ' || regexp_replace(p_close.note, '\s+', ' ', 'g'));
    end if;
  else
    v_lines := v_lines || ''::text;
    v_lines := v_lines || 'The day has not been closed yet. Count the cash in Sethly → Day close.'::text;
  end if;

  return jsonb_build_object(
    'subject', 'Night report · ' || v_outlet || ' · ' || to_char(v_date, 'FMDD Mon')
               || ': ' || public.day_close_inr(v_total) || ' from ' || v_bills || case when v_bills = 1 then ' bill' else ' bills' end,
    'text', array_to_string(v_lines, E'\n'),
    'params', jsonb_build_array(
      v_place, v_date_label, public.day_close_inr(v_total), v_bills::text,
      public.day_close_inr(v_cash), public.day_close_inr(v_upi), public.day_close_inr(v_card),
      v_drawer, v_voids, v_discounts, v_comps)
  );
end;
$$;

revoke execute on function public.day_close_report(text, jsonb, public.day_closes) from public, anon, authenticated;

-- Queue the night report to the business email and the business mobile (when
-- it is a mobile number). Returns how many messages were queued: 0 when the
-- channels are switched off, nothing is set up, or it was already queued.
create or replace function public.day_close_send_report(
  p_outlet_id uuid, p_date date, p_summary jsonb, p_close_id uuid, p_actor uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_outlet public.outlets;
  v_business public.businesses;
  v_close public.day_closes;
  v_name text;
  v_report jsonb;
  v_payload jsonb;
  v_digits text;
  v_mobile text;
  v_key text;
  v_count integer := 0;
begin
  select * into v_outlet from public.outlets where id = p_outlet_id;
  if not found then
    return 0;
  end if;
  select * into v_business from public.businesses where id = v_outlet.business_id;
  if p_close_id is not null then
    select * into v_close from public.day_closes where id = p_close_id and outlet_id = p_outlet_id;
  end if;
  v_name := coalesce(nullif(trim(coalesce(v_business.trade_name, '')), ''), v_business.legal_name);
  v_report := public.day_close_report(v_name, p_summary, v_close);

  v_payload := jsonb_build_object(
    'kind', 'night_report',
    'subject', v_report ->> 'subject',
    'text', v_report ->> 'text',
    'html', null,
    'business_name', v_name,
    'brand_color', v_business.brand_color,
    'consent', 'none',
    'customer_id', null,
    'meta_template', jsonb_build_object('name_env', 'META_WA_NIGHT_REPORT_TEMPLATE_NAME',
                                        'params', v_report -> 'params'));
  -- A closed day and the automatic 23:45 report are separate messages.
  v_key := 'night_report:' || p_outlet_id || ':' || p_date || ':';

  if public.queue_message(v_business.id, 'email', lower(trim(coalesce(v_business.email, ''))), v_payload,
                          case when v_close.id is null then 'outlets' else 'day_closes' end,
                          coalesce(v_close.id, p_outlet_id), p_actor,
                          v_key || 'email' || case when v_close.id is null then ':auto' else '' end) is not null then
    v_count := v_count + 1;
  end if;

  -- The business phone is free text: only an Indian mobile number gets WhatsApp.
  v_digits := regexp_replace(coalesce(v_business.phone, ''), '\D', '', 'g');
  if length(v_digits) = 12 and left(v_digits, 2) = '91' then
    v_digits := substr(v_digits, 3);
  elsif length(v_digits) = 11 and left(v_digits, 1) = '0' then
    v_digits := substr(v_digits, 2);
  end if;
  v_mobile := case when v_digits ~ '^[6-9][0-9]{9}$' then '+91' || v_digits end;
  if v_mobile is not null
     and public.queue_message(v_business.id, 'whatsapp', v_mobile, v_payload,
                              case when v_close.id is null then 'outlets' else 'day_closes' end,
                              coalesce(v_close.id, p_outlet_id), p_actor,
                              v_key || 'whatsapp' || case when v_close.id is null then ':auto' else '' end) is not null then
    v_count := v_count + 1;
  end if;

  return v_count;
end;
$$;

revoke execute on function public.day_close_send_report(uuid, date, jsonb, uuid, uuid) from public, anon, authenticated;

-- ── API ─────────────────────────────────────────────────────────────────────

-- The day's numbers for the Day close screen (and reports). Null date = today.
create or replace function public.day_close_summary(p_outlet_id uuid, p_date date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_outlet public.outlets;
  v_date date := coalesce(p_date, public.ist_today());
begin
  select * into v_outlet from public.outlets where id = p_outlet_id;
  if not found
     or not (public.has_perm(v_outlet.business_id, 'day.close') or public.has_perm(v_outlet.business_id, 'reports.view'))
     or not public.can_access_outlet(v_outlet.id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_date > public.ist_today() then
    raise exception 'That day has not started yet' using hint = 'invalid';
  end if;
  return public.day_close_build_summary(v_outlet.id, v_date);
end;
$$;

-- Close the day at an outlet: store the cash count and the day's snapshot,
-- audit it and queue the night report. Once per outlet per date.
create or replace function public.close_day(p_outlet_id uuid, p_date date, p_counted_cash_paise bigint, p_note text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_outlet public.outlets;
  v_date date := coalesce(p_date, public.ist_today());
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_summary jsonb;
  v_expected bigint;
  v_id uuid;
begin
  select * into v_outlet from public.outlets where id = p_outlet_id;
  if not found or not public.has_perm(v_outlet.business_id, 'day.close')
     or not public.can_access_outlet(v_outlet.id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_date > public.ist_today() then
    raise exception 'That day has not started yet' using hint = 'invalid';
  end if;
  if p_counted_cash_paise is null or p_counted_cash_paise < 0 or p_counted_cash_paise > 99999999999 then
    raise exception 'Enter the cash you counted' using hint = 'invalid';
  end if;
  if length(v_note) > 500 then
    raise exception 'Keep the note under 500 letters' using hint = 'invalid';
  end if;

  -- Two tills closing at once: the second one waits, then sees the first close.
  perform pg_advisory_xact_lock(hashtextextended('close_day:' || v_outlet.id::text || ':' || v_date::text, 0));
  if exists (select 1 from public.day_closes c where c.outlet_id = v_outlet.id and c.close_date = v_date) then
    raise exception 'This day has already been closed' using hint = 'already_closed';
  end if;

  v_summary := public.day_close_build_summary(v_outlet.id, v_date);
  v_expected := (v_summary #>> '{cash,expected_paise}')::bigint;

  insert into public.day_closes (business_id, outlet_id, close_date, expected_cash_paise, counted_cash_paise,
                                 difference_paise, summary, note, closed_by)
  values (v_outlet.business_id, v_outlet.id, v_date, v_expected, p_counted_cash_paise,
          p_counted_cash_paise - v_expected, v_summary, v_note, v_user)
  returning id into v_id;

  perform public.write_audit(v_outlet.business_id, v_user, 'day.closed', 'day_closes', v_id, null,
    jsonb_build_object('outlet_id', v_outlet.id, 'outlet_name', v_outlet.name, 'close_date', v_date,
                       'expected_cash_paise', v_expected, 'counted_cash_paise', p_counted_cash_paise,
                       'difference_paise', p_counted_cash_paise - v_expected,
                       'bill_count', (v_summary #>> '{sales,bill_count}')::integer,
                       'sales_paise', (v_summary #>> '{sales,total_paise}')::bigint,
                       'note', v_note));

  perform public.day_close_send_report(v_outlet.id, v_date, v_summary, v_id, v_user);
  return v_id;
end;
$$;

-- Night job (see 20261208001200_restaurant_scheduler.sql): a report for every
-- active restaurant outlet that billed something that day but was not closed.
-- Queued at most once per outlet, date and channel. Returns the number of
-- messages queued. Null date = today.
create or replace function public.queue_auto_night_reports(p_date date default null)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_date date := coalesce(p_date, public.ist_today());
  v_outlet record;
  v_count integer := 0;
begin
  for v_outlet in
    select o.id from public.outlets o
    where o.kind = 'restaurant' and o.is_active
      and exists (select 1 from public.sales_invoices i
                  where i.outlet_id = o.id and i.invoice_date = v_date and i.status = 'posted')
      and not exists (select 1 from public.day_closes c where c.outlet_id = o.id and c.close_date = v_date)
    order by o.id
  loop
    begin
      v_count := v_count + public.day_close_send_report(
        v_outlet.id, v_date, public.day_close_build_summary(v_outlet.id, v_date), null, null);
    exception when others then
      -- One broken outlet must not stop the others' reports.
      raise warning 'Night report for outlet % failed: %', v_outlet.id, sqlerrm;
    end;
  end loop;
  return v_count;
end;
$$;

revoke execute on function public.day_close_summary(uuid, date) from public, anon, authenticated;
revoke execute on function public.close_day(uuid, date, bigint, text) from public, anon, authenticated;
revoke execute on function public.queue_auto_night_reports(date) from public, anon, authenticated;

grant execute on function public.day_close_summary(uuid, date) to authenticated;
grant execute on function public.close_day(uuid, date, bigint, text) to authenticated;
grant execute on function public.queue_auto_night_reports(date) to service_role;
