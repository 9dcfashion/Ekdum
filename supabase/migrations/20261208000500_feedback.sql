-- ════════════════════════════════════════════════════════════════════════════
-- Sethly · 20 · Guest feedback: "How was it?" on the bill, low-rating alerts
-- ════════════════════════════════════════════════════════════════════════════
-- Contract: docs/RESTAURANTS.md §2 (W2-FEEDBACK).
--
--   * Every guest of a restaurant outlet can rate their bill (1 to 5 stars and
--     an optional note) on the public bill page /i/{public_token}. One rating
--     per bill; the guest can change it for 24 hours.
--   * Guests never write to the table directly: the public page calls
--     submit_invoice_feedback() through the server (service role only), which
--     finds the bill by its public token.
--   * The Google review link is returned for EVERY rating. Google forbids
--     "review gating" (asking only happy guests for a review).
--   * A rating of 1 to 3 stars alerts the manager on WhatsApp (outlet phone,
--     else the business phone) and by email (business email), once per bill.
--     When the guest gave no note yet, the alert waits two minutes so the note
--     they are still typing goes with it.
--   * Staff with feedback.view read ratings of the outlets they can access,
--     through the table (RLS) or feedback_summary() / feedback_list().
--
-- Meta WhatsApp needs an approved UTILITY template whose name is in
-- META_WA_FEEDBACK_ALERT_TEMPLATE_NAME, with 5 body parameters, e.g.
--   "Low rating at {{1}}: {{2}} rated {{3}} stars. Note: {{4}}. Guest: {{5}}.
--    See every rating in Sethly → Feedback."
-- Mock and Evolution providers send the plain text below instead.

-- ── Table ───────────────────────────────────────────────────────────────────

create table public.guest_feedback (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses (id) on delete cascade,
  outlet_id    uuid not null references public.outlets (id) on delete restrict,
  -- One rating per bill (the unique index also covers the foreign key).
  invoice_id   uuid not null unique references public.sales_invoices (id) on delete cascade,
  customer_id  uuid references public.customers (id) on delete set null,
  rating       smallint not null check (rating between 1 and 5),
  -- The first answer, never changed. Anyone holding the bill link (the guest,
  -- or staff who can see it on the sale page) may change the rating for 24
  -- hours; the manager sees "changed from 2★" when it differs.
  first_rating smallint not null check (first_rating between 1 and 5),
  comment      text check (comment is null or length(comment) between 1 and 500),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index guest_feedback_business_idx on public.guest_feedback (business_id, created_at desc);
create index guest_feedback_outlet_idx on public.guest_feedback (outlet_id, created_at desc);
create index guest_feedback_customer_idx on public.guest_feedback (customer_id) where customer_id is not null;

create trigger guest_feedback_set_updated_at before update on public.guest_feedback
  for each row execute function public.set_updated_at();

alter table public.guest_feedback enable row level security;

-- Read only. Every write goes through submit_invoice_feedback().
create policy guest_feedback_select on public.guest_feedback for select to authenticated
  using (public.has_perm(business_id, 'feedback.view') and public.can_access_outlet(outlet_id));

revoke all on public.guest_feedback from public, anon, authenticated;
grant select on public.guest_feedback to authenticated;
grant all on public.guest_feedback to service_role;

-- ── Small helpers (internal) ────────────────────────────────────────────────

-- "+919829012345" → "98290 •••••". Never shows the last five digits.
create or replace function public.feedback_masked_phone(p_phone text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case when length(d) >= 10 then left(right(d, 10), 5) || ' •••••' end
  from (select regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') as d) x
$$;

-- A shop's phone as typed in settings → E.164 for WhatsApp, or null when it
-- cannot be a WhatsApp number (Indian landlines, junk).
create or replace function public.feedback_alert_phone(p_phone text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when d ~ '^[6-9][0-9]{9}$' then '+91' || d
    when d ~ '^91[6-9][0-9]{9}$' then '+' || d
    when d ~ '^0[6-9][0-9]{9}$' then '+91' || right(d, 10)
    when btrim(coalesce(p_phone, '')) like '+%' and d !~ '^91' and d ~ '^[1-9][0-9]{7,14}$' then '+' || d
  end
  from (select regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') as d) x
$$;

-- Where the guest sat: "Table 4" (dine-in), "Token 12" (counter / takeaway
-- order), or null for a bill made at the shop POS.
create or replace function public.feedback_place(p_invoice_id uuid)
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select case
           when t.name is null then 'Token ' || o.order_no
           when t.name ~* '^table' then t.name
           else 'Table ' || t.name
         end
  from public.order_bills ob
  join public.orders o on o.id = ob.order_id
  left join public.dining_tables t on t.id = o.table_id
  where ob.invoice_id = p_invoice_id
  order by ob.created_at
  limit 1
$$;

-- The 'message' payload of the low-rating alert, from the feedback as it is now.
create or replace function public.feedback_alert_payload(p_feedback_id uuid)
returns jsonb
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_f        public.guest_feedback;
  v_inv      public.sales_invoices;
  v_outlet   public.outlets;
  v_business public.businesses;
  v_place    text;
  v_where    text;
  v_note     text;
  v_guest    text;
begin
  select * into v_f from public.guest_feedback where id = p_feedback_id;
  select * into v_inv from public.sales_invoices where id = v_f.invoice_id;
  select * into v_outlet from public.outlets where id = v_f.outlet_id;
  select * into v_business from public.businesses where id = v_f.business_id;

  v_place := public.feedback_place(v_inv.id);
  v_where := case when v_place is null then 'Bill ' else v_place || ' · Bill ' end || v_inv.invoice_number;
  -- The guest typed this: one line, and short enough for any WhatsApp template.
  v_note := nullif(left(btrim(regexp_replace(coalesce(v_f.comment, ''), '\s+', ' ', 'g')), 300), '');
  v_guest := concat_ws(', ', nullif(btrim(coalesce(v_inv.customer_name, '')), ''),
                       public.feedback_masked_phone(v_inv.customer_phone));
  if v_guest = '' then
    v_guest := 'walk-in, no name or number';
  end if;

  return jsonb_build_object(
    'kind', 'feedback_alert',
    'subject', 'Low rating: ' || v_f.rating || '★ at ' || v_outlet.name,
    'text', v_where || ' rated ' || v_f.rating || '★'
            || case when v_note is null then ' (no note).' else ': ''' || v_note || '''.' end
            || E'\nGuest: ' || v_guest
            || E'\nOutlet: ' || v_outlet.name
            || E'\nSee every rating in Sethly → Feedback.',
    'html', null,
    'business_name', coalesce(nullif(btrim(coalesce(v_business.trade_name, '')), ''), v_business.legal_name),
    'brand_color', v_business.brand_color,
    'consent', 'none',
    'customer_id', null,
    'meta_template', jsonb_build_object(
      'name_env', 'META_WA_FEEDBACK_ALERT_TEMPLATE_NAME',
      'params', jsonb_build_array(v_outlet.name, v_where, v_f.rating::text, coalesce(v_note, '-'), v_guest)
    )
  );
end;
$$;

revoke execute on function public.feedback_masked_phone(text) from public, anon, authenticated;
revoke execute on function public.feedback_alert_phone(text) from public, anon, authenticated;
revoke execute on function public.feedback_place(uuid) from public, anon, authenticated;
revoke execute on function public.feedback_alert_payload(uuid) from public, anon, authenticated;

-- ── The guest rates the bill (public page → server → here) ─────────────────
-- Returns {ok, google_review_url, rating, comment, editable_until, low,
-- alert_due_at}. alert_due_at is when the waiting low-rating alert becomes due
-- (null when none is waiting), so the server can run the sender at that moment
-- even where pg_cron is not set up.
-- Hints: not_found (unknown, revoked or cancelled bill), feedback_closed (not a
-- restaurant bill, or older than 30 days), feedback_locked (rated more than 24
-- hours ago), rating_invalid, comment_too_long.
create or replace function public.submit_invoice_feedback(p_token text, p_rating integer, p_comment text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_inv      public.sales_invoices;
  v_outlet   public.outlets;
  v_business public.businesses;
  v_old      public.guest_feedback;
  v_row      public.guest_feedback;
  v_is_new   boolean := false;
  v_low      boolean;
  v_payload  jsonb;
  v_keys     text[];
  v_due_at   timestamptz;
  -- Control characters out, white space trimmed; new lines inside the note stay.
  v_comment  text := nullif(btrim(regexp_replace(coalesce(p_comment, ''), '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]', '', 'g'),
                                  E' \t\r\n'), '');
begin
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'Choose 1 to 5 stars' using hint = 'rating_invalid';
  end if;
  if length(v_comment) > 500 then
    raise exception 'Please keep the note under 500 characters' using hint = 'comment_too_long';
  end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32,128}$' then
    raise exception 'This bill is not available' using hint = 'not_found';
  end if;

  select * into v_inv from public.sales_invoices
  where public_token = p_token and public_token_revoked_at is null and status = 'posted';
  if not found then
    raise exception 'This bill is not available' using hint = 'not_found';
  end if;

  select * into v_outlet from public.outlets where id = v_inv.outlet_id;
  if v_outlet.kind <> 'restaurant' then
    raise exception 'Ratings are not open for this bill' using hint = 'feedback_closed';
  end if;
  select * into v_business from public.businesses where id = v_inv.business_id;

  select * into v_old from public.guest_feedback where invoice_id = v_inv.id for update;
  if not found then
    if v_inv.created_at < now() - interval '30 days' then
      raise exception 'This bill is too old to rate' using hint = 'feedback_closed';
    end if;
    insert into public.guest_feedback (business_id, outlet_id, invoice_id, customer_id, rating, first_rating, comment)
    values (v_inv.business_id, v_inv.outlet_id, v_inv.id, v_inv.customer_id, p_rating, p_rating, v_comment)
    on conflict (invoice_id) do nothing
    returning * into v_row;
    if v_row.id is not null then
      v_is_new := true;
    else
      -- Two taps at once: the other one inserted first; change it like an edit.
      select * into v_old from public.guest_feedback where invoice_id = v_inv.id for update;
    end if;
  end if;

  if not v_is_new then
    if v_old.created_at < now() - interval '24 hours' then
      raise exception 'Ratings can be changed only within 24 hours' using hint = 'feedback_locked';
    end if;
    update public.guest_feedback set rating = p_rating, comment = v_comment
    where id = v_old.id
    returning * into v_row;
  end if;

  v_low := v_row.rating <= 3;
  v_keys := array['feedback:' || v_inv.id || ':whatsapp', 'feedback:' || v_inv.id || ':email'];

  -- New or newly low: alert the manager. The dedupe keys make it once per bill and channel.
  if v_low and (v_is_new or v_old.rating > 3) then
    v_payload := public.feedback_alert_payload(v_row.id);
    perform public.queue_message(
      v_business.id, 'whatsapp',
      coalesce(public.feedback_alert_phone(v_outlet.phone), public.feedback_alert_phone(v_business.phone)),
      v_payload, 'guest_feedback', v_row.id, null, v_keys[1]);
    perform public.queue_message(
      v_business.id, 'email', v_business.email, v_payload, 'guest_feedback', v_row.id, null, v_keys[2]);
  end if;

  -- An alert the sender has not picked up yet follows the guest's latest answer:
  -- still low → the new stars and note (sent at once when there is a note, else
  -- two minutes after it was queued); no longer low → withdrawn.
  if v_low then
    update public.notification_jobs j
    set payload = public.feedback_alert_payload(v_row.id),
        next_attempt_at = case when v_row.comment is null then j.created_at + interval '2 minutes' else now() end
    where j.business_id = v_business.id and j.dedupe_key = any (v_keys)
      and j.status = 'queued' and j.attempts = 0 and j.locked_at is null;
    select min(j.next_attempt_at) into v_due_at
    from public.notification_jobs j
    where j.business_id = v_business.id and j.dedupe_key = any (v_keys) and j.status = 'queued';
  else
    delete from public.notification_jobs j
    where j.business_id = v_business.id and j.dedupe_key = any (v_keys)
      and j.status = 'queued' and j.attempts = 0 and j.locked_at is null;
  end if;

  return jsonb_build_object(
    'ok', true,
    'google_review_url', v_outlet.google_review_url,
    'rating', v_row.rating,
    'comment', v_row.comment,
    'editable_until', v_row.created_at + interval '24 hours',
    'low', v_low,
    'alert_due_at', v_due_at
  );
end;
$$;

revoke execute on function public.submit_invoice_feedback(text, integer, text) from public, anon, authenticated;
grant execute on function public.submit_invoice_feedback(text, integer, text) to service_role;

-- ── Reading feedback (feedback.view) ────────────────────────────────────────
-- Dates are IST calendar dates of when the guest first rated; null = open-ended.
-- Without an outlet: every outlet of the business the caller can access.

create or replace function public.feedback_summary(
  p_business_id uuid,
  p_outlet_id   uuid default null,
  p_from        date default null,
  p_to          date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
begin
  if not public.has_perm(p_business_id, 'feedback.view') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_outlet_id is not null
     and not exists (select 1 from public.outlets o where o.id = p_outlet_id and o.business_id = p_business_id
                     and public.can_access_outlet(o.id)) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  select jsonb_build_object(
           'count', count(*),
           'average', round(avg(f.rating), 2),
           'low_count', count(*) filter (where f.rating <= 3),
           'distribution', jsonb_build_object(
             '1', count(*) filter (where f.rating = 1),
             '2', count(*) filter (where f.rating = 2),
             '3', count(*) filter (where f.rating = 3),
             '4', count(*) filter (where f.rating = 4),
             '5', count(*) filter (where f.rating = 5)))
  into v_result
  from public.guest_feedback f
  where f.business_id = p_business_id
    and (p_outlet_id is null or f.outlet_id = p_outlet_id)
    and public.can_access_outlet(f.outlet_id)
    and (p_from is null or f.created_at >= (p_from::timestamp at time zone 'Asia/Kolkata'))
    and (p_to is null or f.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Kolkata'));

  return v_result;
end;
$$;

-- One page of ratings, newest first, with the bill, the guest and where they sat.
-- The guest's full number only for staff who may see customers (customers.view).
-- Returns {total, rows: [...]}.
create or replace function public.feedback_list(
  p_business_id uuid,
  p_outlet_id   uuid default null,
  p_from        date default null,
  p_to          date default null,
  p_low_only    boolean default false,
  p_limit       integer default 25,
  p_offset      integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_full_phone boolean;
  v_limit      integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset     integer := greatest(coalesce(p_offset, 0), 0);
  v_total      bigint;
  v_rows       jsonb;
begin
  if not public.has_perm(p_business_id, 'feedback.view') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_outlet_id is not null
     and not exists (select 1 from public.outlets o where o.id = p_outlet_id and o.business_id = p_business_id
                     and public.can_access_outlet(o.id)) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_full_phone := public.has_perm(p_business_id, 'customers.view');

  select count(*) into v_total
  from public.guest_feedback f
  where f.business_id = p_business_id
    and (p_outlet_id is null or f.outlet_id = p_outlet_id)
    and public.can_access_outlet(f.outlet_id)
    and (p_from is null or f.created_at >= (p_from::timestamp at time zone 'Asia/Kolkata'))
    and (p_to is null or f.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Kolkata'))
    and (not coalesce(p_low_only, false) or f.rating <= 3);

  select coalesce(jsonb_agg(r order by r.created_at desc, r.id desc), '[]'::jsonb) into v_rows
  from (
    select f.id, f.invoice_id, i.invoice_number, i.status as invoice_status, f.outlet_id,
           o.name as outlet_name, public.feedback_place(f.invoice_id) as place,
           f.rating, f.first_rating, f.comment, f.customer_id,
           nullif(btrim(coalesce(i.customer_name, '')), '') as guest_name,
           case when v_full_phone then i.customer_phone else public.feedback_masked_phone(i.customer_phone) end
             as guest_phone,
           f.created_at, f.updated_at
    from public.guest_feedback f
    join public.sales_invoices i on i.id = f.invoice_id
    join public.outlets o on o.id = f.outlet_id
    where f.business_id = p_business_id
      and (p_outlet_id is null or f.outlet_id = p_outlet_id)
      and public.can_access_outlet(f.outlet_id)
      and (p_from is null or f.created_at >= (p_from::timestamp at time zone 'Asia/Kolkata'))
      and (p_to is null or f.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Kolkata'))
      and (not coalesce(p_low_only, false) or f.rating <= 3)
    order by f.created_at desc, f.id desc
    limit v_limit offset v_offset
  ) r;

  return jsonb_build_object('total', v_total, 'rows', v_rows);
end;
$$;

revoke execute on function public.feedback_summary(uuid, uuid, date, date) from public, anon, authenticated;
revoke execute on function public.feedback_list(uuid, uuid, date, date, boolean, integer, integer)
  from public, anon, authenticated;
grant execute on function public.feedback_summary(uuid, uuid, date, date) to authenticated, service_role;
grant execute on function public.feedback_list(uuid, uuid, date, date, boolean, integer, integer)
  to authenticated, service_role;
