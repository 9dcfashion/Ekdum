-- ════════════════════════════════════════════════════════════════════════════
-- Sethly · 27 · Restaurant home screen
-- ════════════════════════════════════════════════════════════════════════════
-- One read-only function that gives the owner of a café or quick-service
-- restaurant the day at a glance for one outlet, in one round trip
-- (contract: docs/RESTAURANTS.md §2, W2-DASHBOARD). It follows
-- dashboard_summary (07 · reports): security definer, checks the caller's
-- permission and outlet itself, returns one jsonb document.
--
-- Definitions (all dates are IST calendar dates):
--   * Sales: posted (not cancelled) bills of the outlet dated that day. The
--     comparison is the same weekday a week earlier; on today it is also
--     given "up to this time of day", which is the fair comparison mid-shift.
--   * Orders by type / channel: orders opened that day, not cancelled (merged
--     orders are cancelled, so they are not counted twice). Their sales are the
--     posted bills linked through order_bills.
--   * Running now: pending / open / billed orders of the outlet, whatever day
--     they were opened, and the active tables they occupy.
--   * Kitchen: tickets (KOTs) of that day. Average time is item sent → ready.
--     A ticket is late when it took longer than outlets.kds_alert_minutes to be
--     ready, or is still not ready on a running order after that long. Items on
--     closed orders that the kitchen never marked ready have no time and are
--     left out (a kitchen that does not use the kitchen screen is not "late").
--   * Top dishes: by quantity — menu items on that day's orders (free dishes
--     included, cancelled items not) plus catalog lines of bills of that day
--     that did not come from an order (the shop billing screen).
--   * Guests: customers on that day's bills; "new" when that day is their first
--     posted bill at the business.
--   * Cancelled after KOT: items of that day's orders cancelled with
--     void_order_item (the whole-order voids "Order cancelled: …" and the QR
--     rejections "Order rejected: …" are not item cancellations). Whole orders
--     of that day cancelled after something reached the kitchen are given
--     separately; a merge is not a cancellation. Their value leaves out items
--     already cancelled one by one before the whole order was, so the two
--     figures add up to what was lost and nothing is counted twice.
--   * Free dishes: items given free on that day's orders (not cancelled).
--   * Item values are the menu value: (price + add-ons) × quantity, as on the
--     Day close screen (18 · day close), so the two always agree. Discounts,
--     service charge and GST on top of a price are bill level and left out.
--   * Staff are named as on Day close: full name, else the first part of
--     their email (never the whole address).

-- ── Value of an order line ──────────────────────────────────────────────────

create or replace function public.restaurant_dashboard_item_paise(
  p_quantity numeric,
  p_unit_price_paise bigint,
  p_modifiers jsonb
)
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

-- ── The home screen ─────────────────────────────────────────────────────────

create or replace function public.restaurant_dashboard(p_outlet_id uuid, p_date date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_outlet public.outlets;
  v_today date := public.ist_today();
  v_date date := coalesce(p_date, public.ist_today());
  v_last date;
  v_is_today boolean;
  v_alert interval;
  v_now_time time := (now() at time zone 'Asia/Kolkata')::time;
  v_result jsonb;
begin
  select * into v_outlet from public.outlets where id = p_outlet_id;
  if v_outlet.id is null
     or not public.has_perm(v_outlet.business_id, 'dashboard.view')
     or not public.can_access_outlet(v_outlet.id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_date > v_today then
    raise exception 'Pick today or an earlier day' using hint = 'invalid_date';
  end if;

  v_last := v_date - 7;
  v_is_today := v_date = v_today;
  v_alert := make_interval(mins => v_outlet.kds_alert_minutes);

  with inv as (
    -- Posted bills of this day and of the same weekday last week.
    select i.id, i.invoice_date, i.total_paise, i.discount_paise, i.customer_id, i.created_at, i.client_uuid
    from public.sales_invoices i
    where i.outlet_id = v_outlet.id and i.status = 'posted' and i.invoice_date in (v_date, v_last)
  ),
  day_inv as (select * from inv where invoice_date = v_date),
  last_inv as (select * from inv where invoice_date = v_last),
  hourly as (
    select h.hour,
           coalesce(sum(i.total_paise) filter (where i.invoice_date = v_date), 0)::bigint as total_paise,
           (count(i.id) filter (where i.invoice_date = v_date))::int as bill_count,
           coalesce(sum(i.total_paise) filter (where i.invoice_date = v_last), 0)::bigint as last_week_paise
    from generate_series(0, 23) as h(hour)
    left join inv i on extract(hour from i.created_at at time zone 'Asia/Kolkata')::int = h.hour
    group by h.hour
  ),
  modes as (
    -- Money received that day (as on the shop dashboard: collections of earlier tabs count too).
    select sp.mode, sum(sp.amount_paise)::bigint as amount_paise, count(*)::int as payment_count
    from public.sales_payments sp
    join public.sales_invoices i on i.id = sp.invoice_id
    where sp.business_id = v_outlet.business_id and sp.received_on = v_date
      and i.outlet_id = v_outlet.id and i.status = 'posted'
    group by sp.mode
  ),
  day_orders as (
    select o.id, o.order_type, o.channel, o.guests
    from public.orders o
    where o.outlet_id = v_outlet.id and o.order_date = v_date and o.status <> 'cancelled'
  ),
  order_sales as (
    select ob.order_id, sum(i.total_paise)::bigint as total_paise
    from public.order_bills ob
    join public.sales_invoices i on i.id = ob.invoice_id
    where ob.order_id in (select id from day_orders) and i.status = 'posted'
    group by ob.order_id
  ),
  active as (
    select o.id, o.status, o.table_id, o.created_at
    from public.orders o
    where o.outlet_id = v_outlet.id and o.status in ('pending', 'open', 'billed')
  ),
  kitchen_items as (
    select it.kot_id, it.sent_at, it.ready_at, k.created_at as kot_at, o.status as order_status
    from public.kots k
    join public.order_items it on it.kot_id = k.id
    join public.orders o on o.id = it.order_id
    where k.outlet_id = v_outlet.id and k.kot_date = v_date and it.status <> 'void'
  ),
  tickets as (
    select ki.kot_id,
           min(ki.kot_at) as sent_at,
           bool_and(ki.ready_at is not null) as done,
           max(ki.ready_at) as ready_at,
           bool_or(ki.order_status in ('pending', 'open', 'billed')) as order_active
    from kitchen_items ki
    group by ki.kot_id
  ),
  cooking as (
    -- Tickets in the kitchen right now (whatever day they were sent).
    select it.kot_id, min(coalesce(it.sent_at, k.created_at)) as sent_at
    from public.order_items it
    join public.kots k on k.id = it.kot_id
    where it.outlet_id = v_outlet.id and it.status in ('sent', 'preparing')
      and it.order_id in (select id from active)
    group by it.kot_id
  ),
  dish_lines as (
    select it.product_id, it.quantity,
           case when it.is_comp then 0
                else public.restaurant_dashboard_item_paise(it.quantity, it.unit_price_paise, it.modifiers) end as value_paise
    from day_orders o
    join public.order_items it on it.order_id = o.id
    where it.status <> 'void' and it.product_id is not null
    union all
    select ii.product_id, ii.quantity, round(ii.quantity * ii.unit_price_paise)::bigint
    from day_inv i
    join public.sales_invoice_items ii on ii.invoice_id = i.id
    where ii.product_id is not null
      and not exists (
        select 1 from public.order_bills ob where ob.invoice_id = i.id or ob.client_uuid = i.client_uuid
      )
  ),
  top_dishes as (
    select dl.product_id,
           -- A size is shown as its main dish plus the size, as on the order.
           coalesce(pp.name, p.name) as name,
           p.variant_label,
           coalesce(p.food_type, pp.food_type) as food_type,
           sum(dl.quantity) as quantity,
           sum(dl.value_paise)::bigint as value_paise
    from dish_lines dl
    join public.products p on p.id = dl.product_id
    left join public.products pp on pp.id = p.variant_of
    group by dl.product_id, p.name, pp.name, p.variant_label, p.food_type, pp.food_type
    order by sum(dl.quantity) desc, coalesce(pp.name, p.name), p.variant_label nulls first
    limit 5
  ),
  guest_visits as (
    select g.customer_id,
           (select min(i2.invoice_date) from public.sales_invoices i2
            where i2.customer_id = g.customer_id and i2.business_id = v_outlet.business_id
              and i2.status = 'posted') as first_visit
    from (select distinct customer_id from day_inv where customer_id is not null) g
  ),
  void_lines as (
    -- Items of that day's orders cancelled one by one after they reached the kitchen.
    select it.id, it.order_id, o.order_no, it.name, it.variant_label, it.quantity, it.void_reason,
           it.voided_by, it.voided_at,
           public.restaurant_dashboard_item_paise(it.quantity, it.unit_price_paise, it.modifiers) as value_paise
    from public.orders o
    join public.order_items it on it.order_id = o.id
    where o.outlet_id = v_outlet.id and o.order_date = v_date and it.status = 'void'
      and coalesce(it.void_reason, '') not like 'Order cancelled:%'
      and coalesce(it.void_reason, '') not like 'Order rejected:%'
  ),
  cancelled_orders as (
    -- Whole orders of that day cancelled after something reached the kitchen (merges left out).
    -- Items cancelled one by one before that are already in void_lines: not valued twice.
    select o.id,
           coalesce(sum(public.restaurant_dashboard_item_paise(it.quantity, it.unit_price_paise, it.modifiers))
             filter (where it.status <> 'void'
                        or it.void_reason like 'Order cancelled:%'
                        or it.void_reason like 'Order rejected:%'), 0)::bigint as value_paise
    from public.orders o
    join public.order_items it on it.order_id = o.id and it.sent_at is not null
    where o.outlet_id = v_outlet.id and o.order_date = v_date and o.status = 'cancelled'
      and coalesce(o.cancel_reason, '') !~ '^Merged into #[0-9]+$'
    group by o.id
  ),
  comps as (
    select it.id, it.order_id, o.order_no, it.name, it.variant_label, it.quantity, it.comp_reason,
           a.actor_id as comped_by, coalesce(a.created_at, it.updated_at) as comped_at,
           public.restaurant_dashboard_item_paise(it.quantity, it.unit_price_paise, it.modifiers) as value_paise
    from public.orders o
    join public.order_items it on it.order_id = o.id
    -- Who gave it, and when: the latest "free dish" entry of the audit log.
    left join lateral (
      select al.actor_id, al.created_at from public.audit_log al
      where al.entity = 'order_items' and al.entity_id = it.id and al.action = 'order.item_comped'
      order by al.created_at desc
      limit 1
    ) a on true
    where o.outlet_id = v_outlet.id and o.order_date = v_date and o.status <> 'cancelled'
      and it.is_comp and it.status <> 'void'
  )
  select jsonb_build_object(
    'outlet', jsonb_build_object('id', v_outlet.id, 'name', v_outlet.name, 'kind', v_outlet.kind),
    'date', v_date,
    'is_today', v_is_today,
    'generated_at', now(),
    'sales', (
      select jsonb_build_object(
        'total_paise', coalesce(sum(total_paise), 0),
        'bill_count', count(*),
        'average_paise', case when count(*) = 0 then 0 else round(sum(total_paise)::numeric / count(*)) end,
        'discount_paise', coalesce(sum(discount_paise), 0),
        'cancelled_count', (
          select count(*) from public.sales_invoices c
          where c.outlet_id = v_outlet.id and c.invoice_date = v_date and c.status = 'cancelled'
        )
      ) from day_inv
    ),
    'last_week', (
      select jsonb_build_object(
        'date', v_last,
        'total_paise', coalesce(sum(total_paise), 0),
        'bill_count', count(*),
        'same_time_paise', case when v_is_today then coalesce(sum(total_paise) filter (
          where (created_at at time zone 'Asia/Kolkata')::time <= v_now_time), 0) end,
        'same_time_bill_count', case when v_is_today then count(*) filter (
          where (created_at at time zone 'Asia/Kolkata')::time <= v_now_time) end
      ) from last_inv
    ),
    'by_hour', (select jsonb_agg(to_jsonb(h) order by h.hour) from hourly h),
    'payment_modes', coalesce((
      select jsonb_agg(to_jsonb(m) order by m.amount_paise desc, m.mode) from modes m
    ), '[]'::jsonb),
    'orders', jsonb_build_object(
      'count', (select count(*) from day_orders),
      'covers', (select coalesce(sum(guests), 0) from day_orders where order_type = 'dine_in'),
      'by_type', (
        select jsonb_agg(jsonb_build_object('key', x.key, 'count', x.n, 'sales_paise', x.sales_paise) order by x.pos)
        from (
          select t.key, t.pos, count(o.id) as n, coalesce(sum(os.total_paise), 0)::bigint as sales_paise
          from unnest(array['dine_in', 'takeaway', 'delivery']) with ordinality as t(key, pos)
          left join day_orders o on o.order_type = t.key
          left join order_sales os on os.order_id = o.id
          group by t.key, t.pos
        ) x
      ),
      'by_channel', (
        select jsonb_agg(jsonb_build_object('key', x.key, 'count', x.n, 'sales_paise', x.sales_paise) order by x.pos)
        from (
          select t.key, t.pos, count(o.id) as n, coalesce(sum(os.total_paise), 0)::bigint as sales_paise
          from unnest(array['counter', 'captain', 'qr', 'online', 'phone']) with ordinality as t(key, pos)
          left join day_orders o on o.channel = t.key
          left join order_sales os on os.order_id = o.id
          group by t.key, t.pos
        ) x
      )
    ),
    'running', (
      select jsonb_build_object(
        'orders', count(*),
        'pending', count(*) filter (where a.status = 'pending'),
        'open', count(*) filter (where a.status = 'open'),
        'billed', count(*) filter (where a.status = 'billed'),
        'oldest_minutes', floor(extract(epoch from now() - min(a.created_at)) / 60)::int,
        'value_paise', (
          select coalesce(sum(public.restaurant_dashboard_item_paise(it.quantity, it.unit_price_paise, it.modifiers)), 0)::bigint
          from public.order_items it
          where it.order_id in (select id from active) and it.status <> 'void' and not it.is_comp
        ),
        'tables_total', (
          select count(*) from public.dining_tables t where t.outlet_id = v_outlet.id and t.is_active
        ),
        'tables_busy', (
          select count(distinct x.table_id) from active x
          join public.dining_tables t on t.id = x.table_id
          where t.is_active
        )
      ) from active a
    ),
    'kitchen', jsonb_build_object(
      'alert_minutes', v_outlet.kds_alert_minutes,
      'tickets', (select count(*) from tickets),
      'timed_items', (
        select count(*) from kitchen_items
        where sent_at is not null and ready_at is not null and ready_at >= sent_at
      ),
      'avg_minutes', (
        select round((avg(extract(epoch from ready_at - sent_at)) / 60)::numeric, 1) from kitchen_items
        where sent_at is not null and ready_at is not null and ready_at >= sent_at
      ),
      'slowest_ticket_minutes', (
        select round((max(extract(epoch from ready_at - sent_at)) / 60)::numeric, 1) from tickets
        where done and ready_at >= sent_at
      ),
      'late_tickets', (
        select count(*) from tickets t
        where (t.done and t.ready_at - t.sent_at > v_alert)
           or (not t.done and t.order_active and now() - t.sent_at > v_alert)
      ),
      'cooking_now', (select count(*) from cooking),
      'late_now', (select count(*) from cooking where now() - sent_at > v_alert)
    ),
    'top_dishes', coalesce((
      select jsonb_agg(to_jsonb(d) order by d.quantity desc, d.name, d.variant_label nulls first) from top_dishes d
    ), '[]'::jsonb),
    'guests', (
      select jsonb_build_object(
        'new', count(*) filter (where g.first_visit >= v_date),
        'returning', count(*) filter (where g.first_visit < v_date),
        'walk_in_bills', (select count(*) from day_inv where customer_id is null)
      ) from guest_visits g
    ),
    'cancellations', (
      select jsonb_build_object(
        'count', count(*),
        'quantity', coalesce(sum(v.quantity), 0),
        'value_paise', coalesce(sum(v.value_paise), 0),
        'orders_count', (select count(*) from cancelled_orders),
        'orders_value_paise', (select coalesce(sum(value_paise), 0) from cancelled_orders),
        'recent', coalesce((
          select jsonb_agg(to_jsonb(r) order by r.at desc) from (
            select x.id, x.order_id, x.order_no, x.name, x.variant_label, x.quantity, x.value_paise,
                   x.void_reason as reason, x.voided_at as at,
                   coalesce(nullif(trim(pr.full_name), ''), nullif(split_part(coalesce(pr.email, ''), '@', 1), '')) as by_name
            from void_lines x
            left join public.profiles pr on pr.id = x.voided_by
            order by x.voided_at desc nulls last
            limit 5
          ) r
        ), '[]'::jsonb)
      ) from void_lines v
    ),
    'free_dishes', (
      select jsonb_build_object(
        'count', count(*),
        'quantity', coalesce(sum(c.quantity), 0),
        'value_paise', coalesce(sum(c.value_paise), 0),
        'recent', coalesce((
          select jsonb_agg(to_jsonb(r) order by r.at desc) from (
            select x.id, x.order_id, x.order_no, x.name, x.variant_label, x.quantity, x.value_paise,
                   x.comp_reason as reason, x.comped_at as at,
                   coalesce(nullif(trim(pr.full_name), ''), nullif(split_part(coalesce(pr.email, ''), '@', 1), '')) as by_name
            from comps x
            left join public.profiles pr on pr.id = x.comped_by
            order by x.comped_at desc nulls last
            limit 5
          ) r
        ), '[]'::jsonb)
      ) from comps c
    )
  ) into v_result;

  return v_result;
end;
$$;

-- ── Privileges ──────────────────────────────────────────────────────────────

revoke execute on function public.restaurant_dashboard_item_paise(numeric, bigint, jsonb) from public, anon, authenticated;
revoke execute on function public.restaurant_dashboard(uuid, date) from public, anon, authenticated;

grant execute on function public.restaurant_dashboard(uuid, date) to authenticated;
