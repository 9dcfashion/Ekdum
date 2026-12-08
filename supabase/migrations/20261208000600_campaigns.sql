-- ════════════════════════════════════════════════════════════════════════════
-- Sethly · 21 · WhatsApp offers to guest groups, and the opt-out link
-- ════════════════════════════════════════════════════════════════════════════
-- Contract: docs/RESTAURANTS.md §2 (W2-CAMPAIGNS).
--
--   * An offer ("campaign") goes to one guest group (the segments of
--     20261208000400_guests.sql), for the whole business or one outlet.
--   * Legal and polite: only guests who said yes to offers
--     (customers.marketing_opt_in) and have a phone number get it. Every
--     message ends with the business name and a personal link to stop offers:
--         <offer text>
--
--         Brew & Bun, Fatehpura
--         To stop offers: https://sethly.in/u/<token>
--     The link works whatever WhatsApp provider sends the message.
--   * Spam protection for the restaurant's WhatsApp number:
--       - at most 3 offers per business per IST day (hint too_many_campaigns),
--       - at most 1,000 guests per offer,
--       - a guest who got an offer in the last 24 hours is skipped.
--   * Sending is idempotent on client_uuid: a double tap or a retry returns the
--     offer that was already queued.
--   * Messages go through the outbox (queue_message, consent 'marketing'); the
--     worker re-checks consent just before sending, so a guest who stops offers
--     in between gets nothing more. Signed-in users never read offer jobs (their
--     text holds the stop link) and cannot re-queue them with
--     retry_notification_job.
--   * Offers may also go by email to guests who have an email address
--     (channel 'whatsapp_email'). WhatsApp is always the main channel.
--   * "Came back": a guest the offer reached (sent on WhatsApp or by email) with
--     a posted bill in the 14 days after it was queued; "sales" is the total of
--     those bills (only outlets the viewer can open are counted).
--
-- Meta WhatsApp needs an approved MARKETING template whose name is in
-- META_WA_CAMPAIGN_TEMPLATE_NAME, with 3 body parameters, e.g.
--   "Hi {{1}}! {{2}}  To stop offers: {{3}}"
--   {{1}} the guest's first name, {{2}} the offer on one line, {{3}} the stop link.
-- Mock and Evolution providers send the plain text instead.
--
-- Functions for signed-in users (each checks guests.message itself):
--   campaign_audience(p_business_id, p_outlet_id)       group sizes and how many said yes
--   send_campaign(p jsonb)                              queue an offer
--   campaign_list(p_business_id, p_offset, p_limit)     sent offers with their figures
--   campaign_stats(p_campaign_id)                       one offer's figures
--   campaign_recipient_list(p_campaign_id, p_offset, p_limit)
--   cancel_campaign(p_campaign_id)                      withdraw messages not sent yet
-- For the public opt-out page (service_role only):
--   campaign_unsubscribe_info(p_token), unsubscribe_marketing(p_token)

-- ── Tables ──────────────────────────────────────────────────────────────────

create table public.campaigns (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null references public.businesses (id) on delete cascade,
  -- null: guests of every outlet the sender could open.
  outlet_id        uuid references public.outlets (id) on delete restrict,
  name             text not null check (length(name) between 1 and 80),
  segment          text not null check (segment in ('all', 'slipping_away', 'new_this_month', 'regulars',
                                                    'big_spenders', 'birthdays_this_week')),
  -- As typed; {name} becomes each guest's first name.
  message          text not null check (length(message) between 1 and 1000),
  channel          text not null default 'whatsapp' check (channel in ('whatsapp', 'whatsapp_email')),
  -- queued: messages are going out · sent: every message was handled · cancelled: stopped by staff.
  status           text not null default 'queued' check (status in ('queued', 'sent', 'cancelled')),
  recipients_count integer not null default 0 check (recipients_count >= 0),
  skipped_count    integer not null default 0 check (skipped_count >= 0),
  client_uuid      uuid not null unique,
  created_by       uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  queued_at        timestamptz not null default now(),
  sent_at          timestamptz,
  cancelled_at     timestamptz,
  cancelled_by     uuid references auth.users (id) on delete set null
);

create index campaigns_business_idx on public.campaigns (business_id, created_at desc);
create index campaigns_outlet_idx on public.campaigns (outlet_id) where outlet_id is not null;

create table public.campaign_recipients (
  id                uuid primary key default gen_random_uuid(),
  campaign_id       uuid not null references public.campaigns (id) on delete cascade,
  business_id       uuid not null references public.businesses (id) on delete cascade,
  customer_id       uuid not null references public.customers (id) on delete cascade,
  phone             text not null,
  -- The guest's personal opt-out link /u/<token>. Never readable by signed-in users.
  unsubscribe_token text not null unique default public.random_token(),
  job_id            uuid references public.notification_jobs (id) on delete set null,
  email_job_id      uuid references public.notification_jobs (id) on delete set null,
  unsubscribed_at   timestamptz,
  created_at        timestamptz not null default now(),
  unique (campaign_id, customer_id)
);

create index campaign_recipients_business_idx on public.campaign_recipients (business_id);
-- Also answers "did this guest get an offer in the last 24 hours?".
create index campaign_recipients_customer_idx on public.campaign_recipients (customer_id, created_at desc);
create index campaign_recipients_job_idx on public.campaign_recipients (job_id) where job_id is not null;
create index campaign_recipients_email_job_idx on public.campaign_recipients (email_job_id) where email_job_id is not null;
-- An offer's messages still waiting: read each time one of them is sent, and when it is stopped.
create index notification_jobs_campaign_open_idx on public.notification_jobs (related_id)
  where related_table = 'campaigns' and status in ('queued', 'sending');

alter table public.campaigns enable row level security;
alter table public.campaign_recipients enable row level security;

-- Read only. Every write goes through the functions below.
create policy campaigns_select on public.campaigns for select to authenticated
  using (public.has_perm(business_id, 'guests.message')
         and (outlet_id is null or public.can_access_outlet(outlet_id)));

-- Phone numbers: also customers.view, like the customers table itself.
create policy campaign_recipients_select on public.campaign_recipients for select to authenticated
  using (public.has_perm(business_id, 'guests.message')
         and public.has_perm(business_id, 'customers.view')
         and exists (select 1 from public.campaigns c
                     where c.id = campaign_id
                       and (c.outlet_id is null or public.can_access_outlet(c.outlet_id))));

revoke all on public.campaigns from public, anon, authenticated;
revoke all on public.campaign_recipients from public, anon, authenticated;
grant select on public.campaigns to authenticated;
-- Every column except the opt-out token.
grant select (id, campaign_id, business_id, customer_id, phone, job_id, email_job_id, unsubscribed_at, created_at)
  on public.campaign_recipients to authenticated;
grant all on public.campaigns to service_role;
grant all on public.campaign_recipients to service_role;

-- ── Small helpers (internal) ────────────────────────────────────────────────

-- The word that replaces {name}: "rohan sharma" → "Rohan", "Dr. Meera Iyer" →
-- "Meera". A name that is really a number or an email (or nothing) → "there",
-- so "Hi {name}" still reads "Hi there".
create or replace function public.campaign_first_name(p_name text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
           when w = '' or w ~ '[0-9@_/\\]' or length(w) > 30 then 'there'
           when w = lower(w) or w = upper(w) then initcap(w)
           else w
         end
  from (
    select rtrim(split_part(
             regexp_replace(
               regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'),
               '^(mr|mrs|ms|miss|dr|shri|smt|sri)\.?\s+', '', 'i'),
             ' ', 1), '.,;:!-') as w
  ) x
$$;

-- "Brew & Bun, Fatehpura": the business, and the outlet the offer is for (or
-- the only outlet, when there is one). Never the same name twice.
create or replace function public.campaign_sender_label(p_business_id uuid, p_outlet_id uuid)
returns text
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_business text;
  v_outlet   text;
begin
  select coalesce(nullif(btrim(coalesce(b.trade_name, '')), ''), b.legal_name) into v_business
  from public.businesses b where b.id = p_business_id;

  if p_outlet_id is not null then
    select o.name into v_outlet from public.outlets o where o.id = p_outlet_id and o.business_id = p_business_id;
  else
    select min(o.name) into v_outlet
    from public.outlets o
    where o.business_id = p_business_id and o.is_active
    having count(*) = 1;
  end if;

  v_outlet := nullif(btrim(coalesce(v_outlet, '')), '');
  if v_outlet is null or lower(v_outlet) = lower(btrim(coalesce(v_business, ''))) then
    return v_business;
  end if;
  return v_business || ', ' || v_outlet;
end;
$$;

-- The figures of one offer. The caller has checked access; came-back bills
-- count only at outlets the caller can open.
create or replace function public.campaign_figures(p_campaign_id uuid)
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $$
  with c as (
    select * from public.campaigns where id = p_campaign_id
  ),
  r as (
    select cr.customer_id, cr.unsubscribed_at, cr.email_job_id,
           wj.status as wa_status, ej.status as email_status
    from public.campaign_recipients cr
    left join public.notification_jobs wj on wj.id = cr.job_id
    left join public.notification_jobs ej on ej.id = cr.email_job_id
    where cr.campaign_id = p_campaign_id
  ),
  back as (
    select r.customer_id, count(*) as bills, sum(i.total_paise)::bigint as sales
    from r
    cross join c
    join public.sales_invoices i
      on i.business_id = c.business_id
     and i.customer_id = r.customer_id
     and i.status = 'posted'
     and i.invoice_date >= public.ist_date(c.queued_at)
     and i.created_at >= c.queued_at
     and i.created_at < c.queued_at + interval '14 days'
    where (r.wa_status = 'sent' or r.email_status = 'sent')
      and public.can_access_outlet(i.outlet_id)
    group by r.customer_id
  )
  select jsonb_build_object(
    'recipients', (select count(*) from r),
    'waiting', (select count(*) from r where r.wa_status in ('queued', 'sending')),
    'sent', (select count(*) from r where r.wa_status = 'sent'),
    'failed', (select count(*) from r where r.wa_status = 'failed'),
    'withdrawn', (select count(*) from r where r.wa_status is null),
    'emails', (select count(*) from r where r.email_job_id is not null),
    'emails_sent', (select count(*) from r where r.email_status = 'sent'),
    'opted_out', (select count(*) from r where r.unsubscribed_at is not null),
    'came_back', (select count(*) from back),
    'came_back_bills', (select coalesce(sum(b.bills), 0) from back b),
    'sales_paise', (select coalesce(sum(b.sales), 0) from back b),
    'window_ends_at', (select c.queued_at + interval '14 days' from c),
    -- Guests coming back are still being counted.
    'window_open', (select now() < c.queued_at + interval '14 days' from c),
    -- The line above the stop link, as the offer is signed today.
    'sender_label', (select public.campaign_sender_label(c.business_id, c.outlet_id) from c),
    -- What the screens show: still going out, done, or stopped.
    'state', (select case
                       when c.status = 'cancelled' then 'cancelled'
                       when exists (select 1 from r
                                    where r.wa_status in ('queued', 'sending')
                                       or r.email_status in ('queued', 'sending')) then 'sending'
                       else 'sent'
                     end
              from c)
  );
$$;

-- "98290 •••••": never the last five digits.
create or replace function public.campaign_masked_phone(p_phone text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case when length(d) >= 10 then left(right(d, 10), 5) || ' •••••' else '•••••' end
  from (select regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') as d) x
$$;

-- The start of today (IST) as a timestamp: the daily limit counts from here.
create or replace function public.campaign_day_start()
returns timestamptz
language sql
stable
set search_path = public, pg_temp
as $$
  select (public.ist_today()::timestamp at time zone 'Asia/Kolkata')
$$;

revoke execute on function public.campaign_first_name(text) from public, anon, authenticated;
revoke execute on function public.campaign_sender_label(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.campaign_figures(uuid) from public, anon, authenticated;
revoke execute on function public.campaign_masked_phone(text) from public, anon, authenticated;
revoke execute on function public.campaign_day_start() from public, anon, authenticated;

-- ── Who can be reached (the "new offer" screen) ─────────────────────────────
-- For each group: total guests, how many said yes to offers and have a phone
-- (said_yes), how many of those got an offer in the last 24 hours (recent) and
-- so how many this offer would reach (ready, before the 1,000 cap).
create or replace function public.campaign_audience(p_business_id uuid, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_outlets  uuid[];
  v_today    date := public.ist_today();
  v_segments jsonb;
  v_business public.businesses;
begin
  v_outlets := public.guest_scope_for(auth.uid(), p_business_id, p_outlet_id, array['guests.message']);
  select * into v_business from public.businesses where id = p_business_id;

  with r as (
    select g.customer_id, g.visits, g.first_visit, g.last_visit, g.visits_60, g.spend_30_paise, g.birthday,
           (g.marketing_opt_in and g.phone is not null) as yes,
           (g.marketing_opt_in and g.phone is not null
            and exists (select 1 from public.campaign_recipients cr
                        where cr.customer_id = g.customer_id
                          and cr.created_at > now() - interval '24 hours'
                          and cr.job_id is not null)) as recent
    from public.guest_rollup(p_business_id, v_outlets, v_today) as g
    where p_outlet_id is null or g.visits > 0
  ),
  k as (
    select s.seg,
           count(r.customer_id) as total,
           count(*) filter (where r.yes) as yes,
           count(*) filter (where r.recent) as recent
    from unnest(array['all', 'slipping_away', 'new_this_month', 'regulars', 'big_spenders',
                      'birthdays_this_week']) as s (seg)
    left join r on public.guest_segment_match(s.seg, r.visits, r.first_visit, r.last_visit, r.visits_60,
                                              r.spend_30_paise, r.birthday, v_today)
    group by s.seg
  )
  select jsonb_object_agg(k.seg, jsonb_build_object('total', k.total, 'said_yes', k.yes, 'recent', k.recent,
                                                    'ready', k.yes - k.recent))
  into v_segments
  from k;

  return jsonb_build_object(
    'segments', v_segments,
    'sent_today', (select count(*) from public.campaigns c
                   where c.business_id = p_business_id and c.created_at >= public.campaign_day_start()),
    'daily_limit', 3,
    'max_recipients', 1000,
    'whatsapp_enabled', v_business.notify_whatsapp_enabled,
    'email_enabled', v_business.notify_email_enabled,
    'sender_label', public.campaign_sender_label(p_business_id, p_outlet_id)
  );
end;
$$;

-- ── Send an offer ───────────────────────────────────────────────────────────
-- p: {client_uuid, business_id, outlet_id?, name, segment, message, channel?
--     ('whatsapp' | 'whatsapp_email'), app_url}
-- app_url is the app's own address (the server passes absoluteUrl('')); the
-- opt-out link is <app_url>/u/<token>.
-- Returns {campaign_id, queued, skipped, not_opted_in, recent, over_cap, emails, existing}.
-- Hints: name_invalid, segment_invalid, message_invalid, channel_invalid,
-- app_url_invalid, too_many_campaigns, whatsapp_off, no_recipients.
create or replace function public.send_campaign(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor       uuid := auth.uid();
  v_business_id uuid;
  v_outlet_id   uuid;
  v_client_uuid uuid;
  v_business    public.businesses;
  v_existing    public.campaigns;
  v_name        text;
  v_segment     text := p ->> 'segment';
  v_message     text;
  v_channel     text := coalesce(nullif(btrim(coalesce(p ->> 'channel', '')), ''), 'whatsapp');
  v_app_url     text;
  v_label       text;
  v_brand       text;
  v_total       integer;
  v_said_yes    integer;
  v_recent      integer;
  v_ids         uuid[];
  v_campaign_id uuid;
  v_guest       record;
  v_first       text;
  v_body        text;
  v_token       text;
  v_stop        text;
  v_payload     jsonb;
  v_job         uuid;
  v_email_job   uuid;
  v_queued      integer := 0;
  v_emails      integer := 0;
  v_cap         constant integer := 1000;
  v_daily       constant integer := 3;
begin
  begin
    v_business_id := (p ->> 'business_id')::uuid;
    v_outlet_id := nullif(btrim(coalesce(p ->> 'outlet_id', '')), '')::uuid;
    v_client_uuid := (p ->> 'client_uuid')::uuid;
  exception when invalid_text_representation then
    raise exception 'Not allowed' using errcode = '42501';
  end;

  if v_actor is null or v_business_id is null or not public.has_perm(v_business_id, 'guests.message') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_outlet_id is not null
     and not exists (select 1 from public.outlets o
                     where o.id = v_outlet_id and o.business_id = v_business_id
                       and public.can_access_outlet(o.id)) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_client_uuid is null then
    raise exception 'Something went wrong. Please try again.' using hint = 'client_uuid_missing';
  end if;

  -- One send at a time per business, so the daily limit holds under double taps.
  perform pg_advisory_xact_lock(hashtextextended('campaigns:' || v_business_id::text, 0));

  -- A retry of an offer that was already queued: return it.
  select * into v_existing from public.campaigns where client_uuid = v_client_uuid;
  if found then
    if v_existing.business_id <> v_business_id then
      raise exception 'Not allowed' using errcode = '42501';
    end if;
    return jsonb_build_object(
      'campaign_id', v_existing.id, 'queued', v_existing.recipients_count, 'skipped', v_existing.skipped_count,
      'not_opted_in', null, 'recent', null, 'over_cap', null, 'emails', null, 'existing', true);
  end if;

  -- What was typed: control characters out, white space tidied.
  v_name := btrim(regexp_replace(coalesce(p ->> 'name', ''), '\s+', ' ', 'g'));
  if length(v_name) not between 1 and 80 then
    raise exception 'Give the offer a name of up to 80 characters' using hint = 'name_invalid';
  end if;
  perform public.guest_check_segment(v_segment);
  v_message := regexp_replace(replace(coalesce(p ->> 'message', ''), E'\r', ''),
                              '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]', '', 'g');
  v_message := btrim(regexp_replace(v_message, E'\n{3,}', E'\n\n', 'g'), E' \t\n');
  if v_message !~ '[^[:space:]]' or length(v_message) > 1000 then
    raise exception 'Write a message of up to 1,000 characters' using hint = 'message_invalid';
  end if;
  if v_channel not in ('whatsapp', 'whatsapp_email') then
    raise exception 'Unknown channel' using hint = 'channel_invalid';
  end if;
  v_app_url := regexp_replace(btrim(coalesce(p ->> 'app_url', '')), '/+$', '');
  if length(v_app_url) > 200
     or v_app_url !~ '^https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?(/[A-Za-z0-9._~-]+)*$' then
    raise exception 'The app address is not set up' using hint = 'app_url_invalid';
  end if;

  select * into v_business from public.businesses where id = v_business_id;

  if (select count(*) from public.campaigns c
      where c.business_id = v_business_id and c.created_at >= public.campaign_day_start()) >= v_daily then
    raise exception 'You can send up to 3 offers a day. Please try again tomorrow.'
      using hint = 'too_many_campaigns';
  end if;
  if not v_business.notify_whatsapp_enabled then
    raise exception 'WhatsApp messages are switched off. Turn them on in Settings → Notifications.'
      using hint = 'whatsapp_off';
  end if;

  -- The group, in the guest list's order. Only guests who said yes and have a
  -- phone, and who did not get an offer in the last 24 hours.
  select count(*)::int,
         (count(*) filter (where m.marketing_opt_in and m.phone is not null))::int,
         (count(*) filter (where m.marketing_opt_in and m.phone is not null and m.recent))::int,
         array_agg(m.customer_id order by m.ord)
           filter (where m.marketing_opt_in and m.phone is not null and not m.recent)
  into v_total, v_said_yes, v_recent, v_ids
  from (
    select g.customer_id, g.phone, g.marketing_opt_in, g.ord,
           exists (select 1 from public.campaign_recipients cr
                   where cr.customer_id = g.customer_id
                     and cr.created_at > now() - interval '24 hours'
                     and cr.job_id is not null) as recent
    from public.guest_segment_members_for(v_actor, v_business_id, v_segment, v_outlet_id, 10000)
         with ordinality as g (customer_id, name, phone, last_visit, visits, spend_paise, marketing_opt_in, ord)
  ) m;

  if coalesce(cardinality(v_ids), 0) = 0 then
    raise exception 'Nobody in this group can get an offer right now. Offers go only to guests who said yes to offers, have a phone number and did not get an offer in the last 24 hours.'
      using hint = 'no_recipients';
  end if;

  v_label := public.campaign_sender_label(v_business_id, v_outlet_id);
  v_brand := coalesce(nullif(btrim(coalesce(v_business.trade_name, '')), ''), v_business.legal_name);

  insert into public.campaigns (business_id, outlet_id, name, segment, message, channel, client_uuid, created_by)
  values (v_business_id, v_outlet_id, v_name, v_segment, v_message, v_channel, v_client_uuid, v_actor)
  returning id into v_campaign_id;

  for v_guest in
    select c.id, c.name, c.phone, nullif(btrim(coalesce(c.email, '')), '') as email
    from unnest(v_ids[1:v_cap]) with ordinality as u (id, ord)
    join public.customers c on c.id = u.id and c.business_id = v_business_id
    where c.phone is not null
    order by u.ord
  loop
    v_first := public.campaign_first_name(v_guest.name);
    v_body := replace(v_message, '{name}', v_first);
    v_token := public.random_token();
    v_stop := v_app_url || '/u/' || v_token;
    v_payload := jsonb_build_object(
      'kind', 'campaign',
      'subject', 'An offer from ' || v_brand,
      'text', v_body || E'\n\n' || v_label || E'\nTo stop offers: ' || v_stop,
      'html', null,
      'business_name', v_brand,
      'brand_color', v_business.brand_color,
      'consent', 'marketing',
      'customer_id', v_guest.id,
      'meta_template', jsonb_build_object(
        'name_env', 'META_WA_CAMPAIGN_TEMPLATE_NAME',
        -- Meta refuses new lines inside a parameter: the offer goes on one line.
        'params', jsonb_build_array(v_first, left(btrim(regexp_replace(v_body, '\s+', ' ', 'g')), 1000), v_stop)));

    -- Null when the guest stopped offers a moment ago (consent is checked again).
    v_job := public.queue_message(v_business_id, 'whatsapp', v_guest.phone, v_payload, 'campaigns', v_campaign_id,
                                  v_actor, 'campaign:' || v_campaign_id || ':' || v_guest.id);
    continue when v_job is null;

    v_email_job := null;
    if v_channel = 'whatsapp_email' and v_guest.email is not null then
      v_email_job := public.queue_message(v_business_id, 'email', v_guest.email, v_payload - 'meta_template',
                                          'campaigns', v_campaign_id, v_actor,
                                          'campaign:' || v_campaign_id || ':' || v_guest.id || ':email');
      if v_email_job is not null then
        v_emails := v_emails + 1;
      end if;
    end if;

    insert into public.campaign_recipients (campaign_id, business_id, customer_id, phone, unsubscribe_token,
                                            job_id, email_job_id)
    values (v_campaign_id, v_business_id, v_guest.id, v_guest.phone, v_token, v_job, v_email_job);
    v_queued := v_queued + 1;
  end loop;

  if v_queued = 0 then
    raise exception 'Nobody in this group can get an offer right now. Offers go only to guests who said yes to offers, have a phone number and did not get an offer in the last 24 hours.'
      using hint = 'no_recipients';
  end if;

  update public.campaigns
  set recipients_count = v_queued, skipped_count = v_total - v_queued
  where id = v_campaign_id;

  perform public.write_audit(v_business_id, v_actor, 'campaign.sent', 'campaigns', v_campaign_id, null,
    jsonb_build_object('name', v_name, 'segment', v_segment, 'outlet_id', v_outlet_id, 'channel', v_channel,
                       'recipients', v_queued, 'skipped', v_total - v_queued));

  return jsonb_build_object(
    'campaign_id', v_campaign_id,
    'queued', v_queued,
    'skipped', v_total - v_queued,
    'not_opted_in', v_total - v_said_yes,
    'recent', v_recent,
    'over_cap', greatest(cardinality(v_ids) - v_cap, 0),
    'emails', v_emails,
    'existing', false);
end;
$$;

-- ── Reading offers (guests.message) ─────────────────────────────────────────

-- Offers the caller may see, newest first, with their figures.
-- Returns {total, sent_today, daily_limit, rows: [...]}.
create or replace function public.campaign_list(
  p_business_id uuid,
  p_offset      integer default 0,
  p_limit       integer default 25
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_limit  integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_total  bigint;
  v_rows   jsonb;
begin
  if not public.has_perm(p_business_id, 'guests.message') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  select count(*) into v_total
  from public.campaigns c
  where c.business_id = p_business_id
    and (c.outlet_id is null or public.can_access_outlet(c.outlet_id));

  select coalesce(jsonb_agg(x.item order by x.created_at desc, x.id desc), '[]'::jsonb) into v_rows
  from (
    select c.id, c.created_at,
           jsonb_build_object(
             'id', c.id, 'name', c.name, 'segment', c.segment, 'outlet_id', c.outlet_id,
             'outlet_name', o.name, 'channel', c.channel, 'status', c.status,
             'recipients_count', c.recipients_count, 'skipped_count', c.skipped_count,
             'created_at', c.created_at, 'queued_at', c.queued_at, 'sent_at', c.sent_at,
             'cancelled_at', c.cancelled_at) || public.campaign_figures(c.id) as item
    from public.campaigns c
    left join public.outlets o on o.id = c.outlet_id
    where c.business_id = p_business_id
      and (c.outlet_id is null or public.can_access_outlet(c.outlet_id))
    order by c.created_at desc, c.id desc
    limit v_limit offset v_offset
  ) x;

  return jsonb_build_object(
    'total', v_total,
    'sent_today', (select count(*) from public.campaigns c
                   where c.business_id = p_business_id and c.created_at >= public.campaign_day_start()),
    'daily_limit', 3,
    'rows', v_rows);
end;
$$;

-- One offer's figures: {recipients, waiting, sent, failed, withdrawn, emails,
-- emails_sent, opted_out, came_back, came_back_bills, sales_paise,
-- window_ends_at, window_open, sender_label, state}.
create or replace function public.campaign_stats(p_campaign_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_campaign public.campaigns;
begin
  select * into v_campaign from public.campaigns where id = p_campaign_id;
  if not found then
    raise exception 'Offer not found' using hint = 'not_found';
  end if;
  if not public.has_perm(v_campaign.business_id, 'guests.message')
     or (v_campaign.outlet_id is not null and not public.can_access_outlet(v_campaign.outlet_id)) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return public.campaign_figures(p_campaign_id);
end;
$$;

-- Who an offer went to, one page at a time, by name. Phones are always masked;
-- the guest's name and profile link only for customers.view.
-- Returns {total, rows: [{id, customer_id, name, phone, status, email_status,
--          sent_at, error, opted_out, came_back}]}; status: queued | sending |
-- sent | failed | withdrawn.
create or replace function public.campaign_recipient_list(
  p_campaign_id uuid,
  p_offset      integer default 0,
  p_limit       integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_campaign public.campaigns;
  v_names    boolean;
  v_limit    integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset   integer := greatest(coalesce(p_offset, 0), 0);
  v_rows     jsonb;
begin
  select * into v_campaign from public.campaigns where id = p_campaign_id;
  if not found then
    raise exception 'Offer not found' using hint = 'not_found';
  end if;
  if not public.has_perm(v_campaign.business_id, 'guests.message')
     or (v_campaign.outlet_id is not null and not public.can_access_outlet(v_campaign.outlet_id)) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_names := public.has_perm(v_campaign.business_id, 'customers.view');

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id,
           'customer_id', case when v_names then x.customer_id end,
           'name', case when v_names then x.name end,
           'phone', public.campaign_masked_phone(x.phone),
           'status', coalesce(x.wa_status, 'withdrawn'),
           'email_status', x.email_status,
           'sent_at', x.sent_at,
           'error', case when x.wa_status = 'failed' then left(x.last_error, 160) end,
           'opted_out', x.unsubscribed_at is not null,
           'came_back', x.came_back)
         order by x.sort_name, x.id), '[]'::jsonb)
  into v_rows
  from (
    select cr.id, cr.customer_id, cu.name, cr.phone, cr.unsubscribed_at,
           wj.status as wa_status, wj.sent_at, wj.last_error, ej.status as email_status,
           lower(cu.name) as sort_name,
           (coalesce(wj.status = 'sent' or ej.status = 'sent', false) and exists (
             select 1 from public.sales_invoices i
             where i.business_id = v_campaign.business_id
               and i.customer_id = cr.customer_id
               and i.status = 'posted'
               and i.invoice_date >= public.ist_date(v_campaign.queued_at)
               and i.created_at >= v_campaign.queued_at
               and i.created_at < v_campaign.queued_at + interval '14 days'
               and public.can_access_outlet(i.outlet_id))) as came_back
    from public.campaign_recipients cr
    join public.customers cu on cu.id = cr.customer_id
    left join public.notification_jobs wj on wj.id = cr.job_id
    left join public.notification_jobs ej on ej.id = cr.email_job_id
    where cr.campaign_id = p_campaign_id
    order by lower(cu.name), cr.id
    limit v_limit offset v_offset
  ) x;

  return jsonb_build_object('total', v_campaign.recipients_count, 'rows', v_rows);
end;
$$;

-- ── Stop an offer that is still going out ───────────────────────────────────
-- Withdraws every message the sender has not picked up yet. Messages already
-- sent (or being sent this second) cannot be called back.
-- Returns {withdrawn}. Hints: not_found, already_sent, already_cancelled.
create or replace function public.cancel_campaign(p_campaign_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_campaign  public.campaigns;
  v_withdrawn integer;
begin
  select * into v_campaign from public.campaigns where id = p_campaign_id for update;
  if not found then
    raise exception 'Offer not found' using hint = 'not_found';
  end if;
  if not public.has_perm(v_campaign.business_id, 'guests.message')
     or (v_campaign.outlet_id is not null and not public.can_access_outlet(v_campaign.outlet_id)) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_campaign.status = 'cancelled' then
    raise exception 'This offer was already stopped' using hint = 'already_cancelled';
  end if;

  with gone as (
    delete from public.notification_jobs j
    where j.business_id = v_campaign.business_id
      and j.related_table = 'campaigns' and j.related_id = v_campaign.id
      and j.status = 'queued' and j.locked_at is null
    returning j.id
  )
  select count(*)::int into v_withdrawn from gone;

  if v_withdrawn = 0 then
    raise exception 'Every message of this offer has already gone out' using hint = 'already_sent';
  end if;

  update public.campaigns
  set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid()
  where id = v_campaign.id;

  perform public.write_audit(v_campaign.business_id, auth.uid(), 'campaign.cancelled', 'campaigns', v_campaign.id,
    jsonb_build_object('status', v_campaign.status), jsonb_build_object('status', 'cancelled', 'withdrawn', v_withdrawn));

  return jsonb_build_object('withdrawn', v_withdrawn);
end;
$$;

-- ── Done when every message is handled ──────────────────────────────────────
-- The worker marks each job sent or failed; when the last job of an offer is
-- done, the offer becomes 'sent'. The offer row is locked first, so the last
-- two jobs finishing at the same moment still flip it once.
create or replace function public.campaign_job_finished()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform 1 from public.campaigns c where c.id = new.related_id and c.status = 'queued' for update;
  if found and not exists (
    select 1 from public.notification_jobs j
    where j.related_table = 'campaigns' and j.related_id = new.related_id
      and j.status in ('queued', 'sending')) then
    update public.campaigns set status = 'sent', sent_at = now()
    where id = new.related_id and status = 'queued';
  end if;
  return null;
end;
$$;

create trigger notification_jobs_campaign_done
  after update of status on public.notification_jobs
  for each row
  when (new.related_table = 'campaigns' and new.status in ('sent', 'failed') and old.status is distinct from new.status)
  execute function public.campaign_job_finished();

-- ── Offer messages stay out of the staff outbox ─────────────────────────────
-- Each stored offer text carries the guest's personal stop link. Staff who can
-- read bill-receipt jobs (sales.view_all) must not read it, so offer jobs are
-- hidden from signed-in users (the offer screens get their figures from the
-- functions above), and the receipt "send again" cannot re-queue them: a
-- stopped offer stays stopped.
create policy notification_jobs_hide_campaigns on public.notification_jobs
  as restrictive for select to authenticated
  using (related_table is distinct from 'campaigns');

-- As in 20261112000400_notifications.sql, plus: offer jobs look unknown.
create or replace function public.retry_notification_job(p_job_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job public.notification_jobs;
begin
  select * into v_job from public.notification_jobs where id = p_job_id for update;
  if not found
     or v_job.related_table = 'campaigns'
     or not (public.has_perm(v_job.business_id, 'sales.view_all') or public.has_perm(v_job.business_id, 'sales.create')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_job.status = 'sending' and v_job.locked_at > now() - interval '10 minutes' then
    raise exception 'This message is being sent right now';
  end if;
  update public.notification_jobs
  set status = 'queued', attempts = 0, next_attempt_at = now(), locked_at = null, last_error = null
  where id = p_job_id;
end;
$$;

-- ── The guest stops offers (public page → server → here) ────────────────────

-- What the opt-out page shows before the guest taps: {business_name, opted_out}.
-- Null for an unknown link.
create or replace function public.campaign_unsubscribe_info(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32,128}$' then
    return null;
  end if;
  select jsonb_build_object(
           'business_name', coalesce(nullif(btrim(coalesce(b.trade_name, '')), ''), b.legal_name),
           'opted_out', not c.marketing_opt_in)
  into v_result
  from public.campaign_recipients cr
  join public.customers c on c.id = cr.customer_id
  join public.businesses b on b.id = cr.business_id
  where cr.unsubscribe_token = p_token;
  return v_result;
end;
$$;

-- Turns the guest's offers off (marketing_opt_in = false; the stamp trigger
-- clears the time). Bills and order updates on WhatsApp are not affected.
-- Idempotent. Returns {business_name, already}. Hint: not_found.
create or replace function public.unsubscribe_marketing(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_recipient public.campaign_recipients;
  v_customer  public.customers;
  v_name      text;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32,128}$' then
    raise exception 'This link is not valid' using hint = 'not_found';
  end if;
  select * into v_recipient from public.campaign_recipients where unsubscribe_token = p_token for update;
  if not found then
    raise exception 'This link is not valid' using hint = 'not_found';
  end if;

  select * into v_customer from public.customers where id = v_recipient.customer_id for update;
  select coalesce(nullif(btrim(coalesce(b.trade_name, '')), ''), b.legal_name) into v_name
  from public.businesses b where b.id = v_recipient.business_id;

  if v_customer.marketing_opt_in then
    update public.customers set marketing_opt_in = false where id = v_customer.id;
    perform public.write_audit(v_recipient.business_id, null, 'customer.marketing_opt_out', 'customers', v_customer.id,
      jsonb_build_object('marketing_opt_in', true),
      jsonb_build_object('marketing_opt_in', false, 'source', 'opt_out_link', 'campaign_id', v_recipient.campaign_id));
  end if;

  update public.campaign_recipients set unsubscribed_at = now()
  where id = v_recipient.id and unsubscribed_at is null;

  return jsonb_build_object('business_name', v_name, 'already', not v_customer.marketing_opt_in);
end;
$$;

-- ── Grants ──────────────────────────────────────────────────────────────────

revoke execute on function public.campaign_audience(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.send_campaign(jsonb) from public, anon, authenticated;
revoke execute on function public.campaign_list(uuid, integer, integer) from public, anon, authenticated;
revoke execute on function public.campaign_stats(uuid) from public, anon, authenticated;
revoke execute on function public.campaign_recipient_list(uuid, integer, integer) from public, anon, authenticated;
revoke execute on function public.cancel_campaign(uuid) from public, anon, authenticated;
revoke execute on function public.campaign_job_finished() from public, anon, authenticated;
revoke execute on function public.campaign_unsubscribe_info(text) from public, anon, authenticated;
revoke execute on function public.unsubscribe_marketing(text) from public, anon, authenticated;

grant execute on function public.campaign_audience(uuid, uuid) to authenticated;
grant execute on function public.send_campaign(jsonb) to authenticated;
grant execute on function public.campaign_list(uuid, integer, integer) to authenticated;
grant execute on function public.campaign_stats(uuid) to authenticated;
grant execute on function public.campaign_recipient_list(uuid, integer, integer) to authenticated;
grant execute on function public.cancel_campaign(uuid) to authenticated;
grant execute on function public.campaign_unsubscribe_info(text) to service_role;
grant execute on function public.unsubscribe_marketing(text) to service_role;
