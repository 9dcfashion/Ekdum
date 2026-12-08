-- ════════════════════════════════════════════════════════════════════════════
-- Sethly · 19 · Guest list: visit stats and segments
-- ════════════════════════════════════════════════════════════════════════════
-- Contract: docs/RESTAURANTS.md §2.3. Every bill grows a guest list.
--
--   * A visit is a posted (not cancelled) sales invoice with that customer_id.
--     The split bills of one restaurant order (order_bills) are one visit, so a
--     table that pays in three parts is not three visits. Spend is the sum of
--     the invoice totals. Dates are IST invoice dates; the time of day comes
--     from when the bill was made (created_at, in IST).
--   * Only bills from outlets the caller can open are counted. A member limited
--     to one outlet sees that outlet's visits; an owner sees every outlet.
--   * Segments (the groups the guest list shows and offers are sent to):
--       all                  every guest (with an outlet filter: guests who ate there)
--       slipping_away        2 or more visits, none in the last 30 days
--       new_this_month       first visit in the current IST month
--       regulars             4 or more visits in the last 60 days
--       big_spenders         ₹2,000 or more spent in the last 30 days
--       birthdays_this_week  birthday (day and month) today or in the next 6 days
--     "The last N days" = today and the N - 1 days before it.
--   * Read-only. Nothing here writes; guest details are edited through the
--     customers table (RLS: customers.manage).
--
-- Functions for signed-in users (each checks the permission itself):
--   guest_stats(p_customer_id)                                          customers.view
--   guest_segment_counts(p_business_id, p_outlet_id)                    customers.view or guests.message
--   guest_segment_members(p_business_id, p_segment, p_outlet_id, p_limit) customers.view
--   guest_list(p_business_id, p_segment, p_outlet_id, p_search, p_offset, p_limit)  customers.view
--   Counts carry no names or numbers, so a role that only sends offers may
--   read them. Names and phone numbers need customers.view.
-- For server code (service_role) that acts for a user, e.g. sending an offer:
--   guest_segment_members_for(p_actor, p_business_id, p_segment, p_outlet_id, p_limit)
--                                                                       customers.view or guests.message
--   Server code must not show the rows to a user without customers.view.

-- ── Index ───────────────────────────────────────────────────────────────────
-- Every guest query groups a business's posted bills by customer. The included
-- columns let it read the index alone (id joins the bill to its order).

create index sales_invoices_guest_idx
  on public.sales_invoices (business_id, customer_id, invoice_date)
  include (total_paise, outlet_id, id)
  where status = 'posted' and customer_id is not null;

-- ── Pure helpers ────────────────────────────────────────────────────────────
-- Plain expressions with no SET clause and no FROM, so the planner can inline
-- them into the queries below (segment counts call them once per guest). They
-- use only built-ins and schema-qualified functions, and are executable only
-- by the functions in this file.

-- A day and month in a given year. A 29 February date falls on 28 February
-- in other years.
create or replace function public.guest_date_in_year(p_date date, p_year integer)
returns date
language sql
immutable
parallel safe
as $$
  select make_date(
    p_year,
    extract(month from p_date)::int,
    least(extract(day from p_date)::int,
          extract(day from (make_date(p_year, extract(month from p_date)::int, 1)
                            + interval '1 month' - interval '1 day'))::int));
$$;

-- The next birthday (or anniversary) on or after p_today. Null when there is none.
create or replace function public.guest_next_birthday(p_birthday date, p_today date)
returns date
language sql
immutable
parallel safe
as $$
  select case
           when p_birthday is null or p_today is null then null
           when public.guest_date_in_year(p_birthday, extract(year from p_today)::int) >= p_today
             then public.guest_date_in_year(p_birthday, extract(year from p_today)::int)
           else public.guest_date_in_year(p_birthday, extract(year from p_today)::int + 1)
         end;
$$;

-- Morning 5:00–11:59, afternoon 12:00–16:59, evening 17:00–21:59, night 22:00–4:59 (IST).
create or replace function public.guest_time_band(p_at timestamptz)
returns text
language sql
immutable
parallel safe
as $$
  select case
           when p_at is null then null
           when extract(hour from (p_at at time zone 'Asia/Kolkata')) between 5 and 11 then 'morning'
           when extract(hour from (p_at at time zone 'Asia/Kolkata')) between 12 and 16 then 'afternoon'
           when extract(hour from (p_at at time zone 'Asia/Kolkata')) between 17 and 21 then 'evening'
           else 'night'
         end;
$$;

-- The one definition of every segment. Unknown segment → false.
create or replace function public.guest_segment_match(
  p_segment text,
  p_visits integer,
  p_first_visit date,
  p_last_visit date,
  p_visits_60 integer,
  p_spend_30_paise bigint,
  p_birthday date,
  p_today date
)
returns boolean
language sql
immutable
parallel safe
as $$
  select coalesce(
    case p_segment
      when 'all' then true
      when 'slipping_away' then coalesce(p_visits, 0) >= 2 and p_last_visit <= p_today - 30
      when 'new_this_month' then p_first_visit >= date_trunc('month', p_today::timestamp)::date
                                 and p_first_visit <= p_today
      when 'regulars' then coalesce(p_visits_60, 0) >= 4
      when 'big_spenders' then coalesce(p_spend_30_paise, 0) >= 200000
      when 'birthdays_this_week' then p_birthday is not null
                                      and public.guest_next_birthday(p_birthday, p_today) <= p_today + 6
      else false
    end,
    false);
$$;

-- ── Internal: who may look, and at which outlets' bills ─────────────────────

-- Raises 'Not allowed' unless p_actor is an active member of the business with
-- one of p_perms and (when given) may open p_outlet_id. Returns the outlets
-- whose bills count: p_outlet_id alone, or every outlet p_actor may open.
create or replace function public.guest_scope_for(
  p_actor uuid,
  p_business_id uuid,
  p_outlet_id uuid,
  p_perms text[]
)
returns uuid[]
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_outlets uuid[];
begin
  if p_actor is null or p_business_id is null
     or not public.is_member_for(p_actor, p_business_id)
     or not exists (select 1 from unnest(p_perms) as k (perm)
                    where public.has_perm_for(p_actor, p_business_id, k.perm)) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  if p_outlet_id is not null and (
       not exists (select 1 from public.outlets o where o.id = p_outlet_id and o.business_id = p_business_id)
       or not public.can_access_outlet_for(p_actor, p_outlet_id)) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  select coalesce(array_agg(o.id), '{}') into v_outlets
  from public.outlets o
  where o.business_id = p_business_id
    and (p_outlet_id is null or o.id = p_outlet_id)
    and public.can_access_outlet_for(p_actor, o.id);
  return v_outlets;
end;
$$;

-- One row per customer of the business with their visit figures over the bills
-- of p_outlet_ids. Customers without a visit get zeros and null dates.
-- Internal: called only from the security definer functions below.
create or replace function public.guest_rollup(p_business_id uuid, p_outlet_ids uuid[], p_today date)
returns table (
  customer_id uuid,
  name text,
  phone text,
  whatsapp_opt_in boolean,
  marketing_opt_in boolean,
  birthday date,
  visits integer,
  spend_paise bigint,
  first_visit date,
  last_visit date,
  visits_60 integer,
  spend_30_paise bigint
)
language sql
stable
set search_path = public, pg_temp
as $$
  with ob as (
    -- Bills settled from a restaurant order: the order they belong to.
    select distinct on (b.invoice_id) b.invoice_id, b.order_id
    from public.order_bills b
    where b.business_id = p_business_id and b.invoice_id is not null
    order by b.invoice_id, b.order_id
  ),
  visit as (
    -- One row per visit: a bill, or all the split bills of one order.
    select i.customer_id as cid,
           min(i.invoice_date) as d,
           sum(i.total_paise)::bigint as total
    from public.sales_invoices i
    left join ob on ob.invoice_id = i.id
    where i.business_id = p_business_id
      and i.status = 'posted'
      and i.customer_id is not null
      and i.outlet_id = any (p_outlet_ids)
    group by i.customer_id, coalesce(ob.order_id, i.id)
  ),
  v as (
    select x.cid,
           count(*)::int as visits,
           sum(x.total)::bigint as spend_paise,
           min(x.d) as first_visit,
           max(x.d) as last_visit,
           (count(*) filter (where x.d > p_today - 60))::int as visits_60,
           coalesce(sum(x.total) filter (where x.d > p_today - 30), 0)::bigint as spend_30_paise
    from visit x
    group by x.cid
  )
  select c.id, c.name, c.phone, c.whatsapp_opt_in, c.marketing_opt_in, c.birthday,
         coalesce(v.visits, 0), coalesce(v.spend_paise, 0)::bigint, v.first_visit, v.last_visit,
         coalesce(v.visits_60, 0), coalesce(v.spend_30_paise, 0)::bigint
  from public.customers c
  left join v on v.cid = c.id
  where c.business_id = p_business_id;
$$;

-- The guests of one segment, filtered and ordered. p_only_visitors keeps only
-- guests with a visit (used with an outlet filter). Search matches the name, or
-- the phone when the search is a number of 3 or more digits.
-- Order: birthdays by the date coming up, big spenders by 30-day spend, others
-- by the most recent visit. total_count is the size of the whole filtered set.
create or replace function public.guest_segment_rows(
  p_business_id uuid,
  p_segment text,
  p_outlet_ids uuid[],
  p_only_visitors boolean,
  p_search text,
  p_offset integer,
  p_limit integer
)
returns table (
  customer_id uuid,
  name text,
  phone text,
  last_visit date,
  visits integer,
  spend_paise bigint,
  marketing_opt_in boolean,
  whatsapp_opt_in boolean,
  first_visit date,
  birthday date,
  next_birthday date,
  total_count bigint
)
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_today date := public.ist_today();
  v_term text := nullif(trim(coalesce(p_search, '')), '');
  v_like text;
  v_digits text;
begin
  if v_term is not null then
    v_like := '%' || replace(replace(replace(v_term, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    if v_term ~ '^[0-9 +()-]+$' and length(regexp_replace(v_term, '\D', '', 'g')) >= 3 then
      v_digits := '%' || regexp_replace(v_term, '\D', '', 'g') || '%';
    end if;
  end if;

  -- Every column is qualified: the output columns are also variables here.
  return query
    select r.customer_id, r.name, r.phone, r.last_visit, r.visits, r.spend_paise, r.marketing_opt_in,
           r.whatsapp_opt_in, r.first_visit, r.birthday, r.next_bd, count(*) over ()
    from (
      select g.customer_id, g.name, g.phone, g.last_visit, g.visits, g.spend_paise, g.marketing_opt_in,
             g.whatsapp_opt_in, g.first_visit, g.birthday, g.spend_30_paise,
             case when g.birthday is null then null else public.guest_next_birthday(g.birthday, v_today) end as next_bd
      from public.guest_rollup(p_business_id, p_outlet_ids, v_today) as g
      where public.guest_segment_match(p_segment, g.visits, g.first_visit, g.last_visit, g.visits_60,
                                       g.spend_30_paise, g.birthday, v_today)
        and (not coalesce(p_only_visitors, false) or g.visits > 0)
        and (v_like is null or g.name ilike v_like or (v_digits is not null and g.phone like v_digits))
    ) as r
    order by case when p_segment = 'birthdays_this_week' then r.next_bd end asc nulls last,
             case when p_segment = 'big_spenders' then r.spend_30_paise end desc nulls last,
             r.last_visit desc nulls last,
             lower(r.name),
             r.customer_id
    offset greatest(coalesce(p_offset, 0), 0)
    limit greatest(coalesce(p_limit, 0), 0);
end;
$$;

create or replace function public.guest_check_segment(p_segment text)
returns void
language plpgsql
immutable
set search_path = public, pg_temp
as $$
begin
  if p_segment is null or p_segment not in
     ('all', 'slipping_away', 'new_this_month', 'regulars', 'big_spenders', 'birthdays_this_week') then
    raise exception 'Unknown guest group' using hint = 'segment_invalid';
  end if;
end;
$$;

-- ── Guest profile ───────────────────────────────────────────────────────────

create or replace function public.guest_stats(p_customer_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_customer public.customers%rowtype;
  v_outlets uuid[];
  v_today date := public.ist_today();
  v_result jsonb;
begin
  select * into v_customer from public.customers c where c.id = p_customer_id;
  if not found then
    raise exception 'Guest not found' using hint = 'guest_not_found';
  end if;
  v_outlets := public.guest_scope_for(auth.uid(), v_customer.business_id, null, array['customers.view']);

  with bills as (
    select i.id, i.outlet_id, i.invoice_date, i.total_paise, i.created_at,
           -- The split bills of one order are one visit.
           coalesce((select b.order_id from public.order_bills b
                     where b.invoice_id = i.id order by b.order_id limit 1), i.id) as visit_id
    from public.sales_invoices i
    where i.business_id = v_customer.business_id
      and i.customer_id = v_customer.id
      and i.status = 'posted'
      and i.outlet_id = any (v_outlets)
  ),
  -- One row per visit.
  inv as (
    select bl.visit_id,
           (array_agg(bl.outlet_id order by bl.created_at, bl.id))[1] as outlet_id,
           min(bl.invoice_date) as invoice_date,
           sum(bl.total_paise)::bigint as total_paise,
           min(bl.created_at) as created_at
    from bills bl
    group by bl.visit_id
  ),
  t as (
    select count(*)::int as visits,
           coalesce(sum(inv.total_paise), 0)::bigint as spend_paise,
           min(inv.invoice_date) as first_visit,
           max(inv.invoice_date) as last_visit,
           (count(*) filter (where inv.invoice_date > v_today - 60))::int as visits_60,
           coalesce(sum(inv.total_paise) filter (where inv.invoice_date > v_today - 30), 0)::bigint as spend_30
    from inv
  ),
  -- ISO weekday: 1 = Monday … 7 = Sunday.
  days as (
    select extract(isodow from inv.invoice_date)::int as dow, count(*)::int as n
    from inv group by 1
  ),
  days_ranked as (
    select d.dow, d.n, max(d.n) over () as top,
           count(*) filter (where d.n = (select max(n) from days)) over () as top_ties,
           row_number() over (order by d.n desc, d.dow) as rk
    from days d
  ),
  bands as (
    select public.guest_time_band(inv.created_at) as band, count(*)::int as n
    from inv group by 1
  ),
  bands_ranked as (
    select b.band, b.n, max(b.n) over () as top,
           count(*) filter (where b.n = (select max(n) from bands)) over () as top_ties
    from bands b
  ),
  -- Favourite dishes: a size counts for its parent dish. Add-on lines ("+ …"),
  -- the service charge and free (₹0) lines are not dishes.
  dishes as (
    select coalesce(p.variant_of, it.product_id) as product_id,
           case when it.product_id is null then lower(trim(it.description)) end as manual_key,
           sum(it.quantity) as quantity,
           count(distinct bl.visit_id) as bills,
           max(it.description) as description
    from bills bl
    join public.sales_invoice_items it on it.invoice_id = bl.id
    left join public.products p on p.id = it.product_id
    where it.product_id is not null
       or not (it.description like '+ %'
               or it.description ilike 'service charge%'
               or it.description ilike '%(complimentary)'
               or it.unit_price_paise = 0)
    group by 1, 2
  ),
  favourites as (
    select d.product_id, coalesce(pr.name, d.description) as name, d.quantity, d.bills
    from dishes d
    left join public.products pr on pr.id = d.product_id
    order by d.quantity desc, d.bills desc, coalesce(pr.name, d.description)
    limit 3
  ),
  outs as (
    select o.id, o.name, count(*)::int as visits, max(inv.invoice_date) as last_visit
    from inv join public.outlets o on o.id = inv.outlet_id
    group by o.id, o.name
  )
  select jsonb_build_object(
    'customer_id', v_customer.id,
    'as_of', v_today,
    'visits', t.visits,
    'spend_paise', t.spend_paise,
    'avg_bill_paise', case when t.visits > 0 then round(t.spend_paise::numeric / t.visits)::bigint else 0 end,
    'first_visit', t.first_visit,
    'last_visit', t.last_visit,
    'days_since_last_visit', v_today - t.last_visit,
    'visits_last_60_days', t.visits_60,
    'spend_last_30_days_paise', t.spend_30,
    'favourites', (
      select coalesce(jsonb_agg(jsonb_build_object('product_id', f.product_id, 'name', f.name, 'quantity', f.quantity)
                                order by f.quantity desc, f.bills desc, f.name), '[]'::jsonb)
      from favourites f),
    -- The day(s) the guest usually comes: the busiest weekday, and a second one
    -- with at least half as many visits. Needs 2 visits on a day; a tie between
    -- three or more days is no pattern.
    'usual_weekdays', (
      select coalesce(jsonb_agg(d.dow order by d.dow), '[]'::jsonb)
      from days_ranked d
      where d.rk <= 2 and d.n >= 2 and d.n * 2 >= d.top and d.top_ties <= 2),
    'usual_time_band', (
      select b.band from bands_ranked b
      where b.n = b.top and b.n >= 2 and b.top_ties = 1
      limit 1),
    'outlets', (
      select coalesce(jsonb_agg(jsonb_build_object('outlet_id', o.id, 'name', o.name, 'visits', o.visits,
                                                   'last_visit', o.last_visit)
                                order by o.visits desc, o.name), '[]'::jsonb)
      from outs o),
    'segments', (
      select coalesce(jsonb_agg(k.seg order by k.ord), '[]'::jsonb)
      from unnest(array['slipping_away', 'new_this_month', 'regulars', 'big_spenders', 'birthdays_this_week'])
           with ordinality as k (seg, ord)
      where public.guest_segment_match(k.seg, t.visits, t.first_visit, t.last_visit, t.visits_60, t.spend_30,
                                       v_customer.birthday, v_today)),
    'next_birthday', public.guest_next_birthday(v_customer.birthday, v_today),
    'next_anniversary', public.guest_next_birthday(v_customer.anniversary, v_today)
  ) into v_result
  from t;

  return v_result;
end;
$$;

-- ── Segments ────────────────────────────────────────────────────────────────

create or replace function public.guest_segment_counts(p_business_id uuid, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_outlets uuid[];
  v_today date := public.ist_today();
  v_result jsonb;
begin
  v_outlets := public.guest_scope_for(auth.uid(), p_business_id, p_outlet_id,
                                      array['customers.view', 'guests.message']);

  select jsonb_build_object(
    'all', count(*),
    'slipping_away', count(*) filter (where public.guest_segment_match('slipping_away', r.visits, r.first_visit,
                                       r.last_visit, r.visits_60, r.spend_30_paise, r.birthday, v_today)),
    'new_this_month', count(*) filter (where public.guest_segment_match('new_this_month', r.visits, r.first_visit,
                                        r.last_visit, r.visits_60, r.spend_30_paise, r.birthday, v_today)),
    'regulars', count(*) filter (where public.guest_segment_match('regulars', r.visits, r.first_visit,
                                  r.last_visit, r.visits_60, r.spend_30_paise, r.birthday, v_today)),
    'big_spenders', count(*) filter (where public.guest_segment_match('big_spenders', r.visits, r.first_visit,
                                      r.last_visit, r.visits_60, r.spend_30_paise, r.birthday, v_today)),
    'birthdays_this_week', count(*) filter (where public.guest_segment_match('birthdays_this_week', r.visits,
                                             r.first_visit, r.last_visit, r.visits_60, r.spend_30_paise,
                                             r.birthday, v_today))
  ) into v_result
  from public.guest_rollup(p_business_id, v_outlets, v_today) as r
  where p_outlet_id is null or r.visits > 0;

  return v_result;
end;
$$;

-- Server code acting for a user (e.g. sending an offer): same checks, for p_actor.
create or replace function public.guest_segment_members_for(
  p_actor uuid,
  p_business_id uuid,
  p_segment text,
  p_outlet_id uuid default null,
  p_limit integer default 500
)
returns table (
  customer_id uuid,
  name text,
  phone text,
  last_visit date,
  visits integer,
  spend_paise bigint,
  marketing_opt_in boolean
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_outlets uuid[];
begin
  perform public.guest_check_segment(p_segment);
  if p_limit is null or p_limit < 1 or p_limit > 10000 then
    raise exception 'Ask for between 1 and 10,000 guests' using hint = 'limit_invalid';
  end if;
  v_outlets := public.guest_scope_for(p_actor, p_business_id, p_outlet_id,
                                      array['customers.view', 'guests.message']);

  return query
    select r.customer_id, r.name, r.phone, r.last_visit, r.visits, r.spend_paise, r.marketing_opt_in
    from public.guest_segment_rows(p_business_id, p_segment, v_outlets, p_outlet_id is not null,
                                   null, 0, p_limit) as r;
end;
$$;

create or replace function public.guest_segment_members(
  p_business_id uuid,
  p_segment text,
  p_outlet_id uuid default null,
  p_limit integer default 500
)
returns table (
  customer_id uuid,
  name text,
  phone text,
  last_visit date,
  visits integer,
  spend_paise bigint,
  marketing_opt_in boolean
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  -- Names and phone numbers: customers.view, like the customers table itself.
  if not public.has_perm_for(auth.uid(), p_business_id, 'customers.view') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return query
    select m.customer_id, m.name, m.phone, m.last_visit, m.visits, m.spend_paise, m.marketing_opt_in
    from public.guest_segment_members_for(auth.uid(), p_business_id, p_segment, p_outlet_id, p_limit) as m;
end;
$$;

-- One page of the guest list screen, with the total for the pager.
create or replace function public.guest_list(
  p_business_id uuid,
  p_segment text default 'all',
  p_outlet_id uuid default null,
  p_search text default null,
  p_offset integer default 0,
  p_limit integer default 25
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_outlets uuid[];
  v_result jsonb;
begin
  perform public.guest_check_segment(p_segment);
  if p_limit is null or p_limit < 1 or p_limit > 200 or p_offset is null or p_offset < 0 then
    raise exception 'Invalid page' using hint = 'limit_invalid';
  end if;
  if length(coalesce(p_search, '')) > 100 then
    raise exception 'Search is too long' using hint = 'search_invalid';
  end if;
  v_outlets := public.guest_scope_for(auth.uid(), p_business_id, p_outlet_id, array['customers.view']);

  -- WITH ORDINALITY keeps the order guest_segment_rows returned.
  select jsonb_build_object(
    'total', coalesce(max(p.total_count), 0),
    'rows', coalesce(jsonb_agg(jsonb_build_object(
              'customer_id', p.customer_id, 'name', p.name, 'phone', p.phone,
              'visits', p.visits, 'spend_paise', p.spend_paise,
              'first_visit', p.first_visit, 'last_visit', p.last_visit,
              'birthday', p.birthday, 'next_birthday', p.next_birthday,
              'whatsapp_opt_in', p.whatsapp_opt_in, 'marketing_opt_in', p.marketing_opt_in)
            order by p.ordinality), '[]'::jsonb)
  ) into v_result
  from public.guest_segment_rows(p_business_id, p_segment, v_outlets, p_outlet_id is not null,
                                 p_search, p_offset, p_limit) with ordinality as p;

  -- A page past the end still reports the total, so the pager can step back.
  if (v_result ->> 'total')::bigint = 0 and p_offset > 0 then
    select jsonb_set(v_result, '{total}', to_jsonb(count(*)))
    into v_result
    from public.guest_segment_rows(p_business_id, p_segment, v_outlets, p_outlet_id is not null,
                                   p_search, 0, 2147483647);
  end if;

  return v_result;
end;
$$;

-- ── Grants ──────────────────────────────────────────────────────────────────

revoke execute on function public.guest_date_in_year(date, integer) from public, anon, authenticated;
revoke execute on function public.guest_next_birthday(date, date) from public, anon, authenticated;
revoke execute on function public.guest_time_band(timestamptz) from public, anon, authenticated;
revoke execute on function public.guest_segment_match(text, integer, date, date, integer, bigint, date, date)
  from public, anon, authenticated;
revoke execute on function public.guest_scope_for(uuid, uuid, uuid, text[]) from public, anon, authenticated;
revoke execute on function public.guest_rollup(uuid, uuid[], date) from public, anon, authenticated;
revoke execute on function public.guest_segment_rows(uuid, text, uuid[], boolean, text, integer, integer)
  from public, anon, authenticated;
revoke execute on function public.guest_check_segment(text) from public, anon, authenticated;
revoke execute on function public.guest_stats(uuid) from public, anon, authenticated;
revoke execute on function public.guest_segment_counts(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.guest_segment_members(uuid, text, uuid, integer) from public, anon, authenticated;
revoke execute on function public.guest_segment_members_for(uuid, uuid, text, uuid, integer)
  from public, anon, authenticated;
revoke execute on function public.guest_list(uuid, text, uuid, text, integer, integer) from public, anon, authenticated;

grant execute on function public.guest_stats(uuid) to authenticated;
grant execute on function public.guest_segment_counts(uuid, uuid) to authenticated;
grant execute on function public.guest_segment_members(uuid, text, uuid, integer) to authenticated;
grant execute on function public.guest_list(uuid, text, uuid, text, integer, integer) to authenticated;
grant execute on function public.guest_segment_members_for(uuid, uuid, text, uuid, integer) to service_role;
