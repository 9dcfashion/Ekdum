-- ════════════════════════════════════════════════════════════════════════════
-- Sethly · 17 · Generic messages in the notification outbox
-- ════════════════════════════════════════════════════════════════════════════
-- Until now the outbox carried one kind of job: the bill receipt
-- ('invoice_receipt'). Restaurant features need more: the night report to the
-- owner, a low-rating alert to the manager, offers and reward balances to
-- guests, "your order is ready". They all use one template, 'message', whose
-- payload already holds the finished text:
--
--   { "kind":          "night_report|feedback_alert|campaign|loyalty|order_ready|generic",
--     "subject":       "Email subject",
--     "text":          "Plain text (email text part and the WhatsApp message)",
--     "html":          null,                 -- optional email body, built by server code
--     "business_name": "Brew & Bun",
--     "brand_color":   "#191D3D",
--     "consent":       "none|transactional|marketing",
--     "customer_id":   null,                 -- the guest, when consent is not 'none'
--     "meta_template": null }                -- {"name_env": "META_WA_…_TEMPLATE_NAME", "params": [...]}
--
-- consent: 'none'          a staff member or the owner is the recipient
--          'transactional' a guest; WhatsApp needs customers.whatsapp_opt_in
--          'marketing'     a guest; needs customers.marketing_opt_in on both channels
-- Consent is checked here when the job is queued and again by the worker just
-- before it sends, because a guest may opt out in between.
--
-- Jobs are queued only by server code: queue_message() is service_role only
-- (other SECURITY DEFINER functions may call it). Sending stays with the
-- existing worker (claim_notification_jobs / complete_notification_job).

-- ── Idempotency ─────────────────────────────────────────────────────────────
-- A job with a dedupe key is queued at most once per business, e.g.
-- 'night_report:2026-12-08:<outlet>:<channel>' or 'feedback_alert:<feedback id>'.
alter table public.notification_jobs
  add column dedupe_key text check (dedupe_key is null or length(dedupe_key) between 1 and 200);

create unique index notification_jobs_dedupe_uniq on public.notification_jobs (business_id, dedupe_key)
  where dedupe_key is not null;

-- ── Queue a message ─────────────────────────────────────────────────────────
-- Returns the job id, or null when nothing was queued because:
--   · the business has switched that channel off (Settings → Notifications),
--   · the recipient is blank (or longer than any real address),
--   · the dedupe key was already used for this business,
--   · the guest has not given the consent the message needs, or is not a
--     customer of this business.
-- A malformed call (unknown channel, missing text or consent, a bad
-- meta_template) raises: that is a bug in the caller, not something to skip
-- silently. Nothing that depends on the data raises, so a caller's transaction
-- (closing the day, a guest's feedback) never fails because of a message:
-- WhatsApp text over 4096 characters is queued and the worker marks it failed
-- with "This message is too long for WhatsApp".
create or replace function public.queue_message(
  p_business_id   uuid,
  p_channel       text,
  p_recipient     text,
  p_payload       jsonb,
  p_related_table text default null,
  p_related_id    uuid default null,
  p_actor         uuid default null,
  p_dedupe_key    text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_business    public.businesses;
  v_recipient   text := trim(coalesce(p_recipient, ''));
  v_dedupe      text := nullif(trim(coalesce(p_dedupe_key, '')), '');
  v_consent     text;
  v_customer    text;
  v_meta        jsonb := p_payload -> 'meta_template';
  v_whatsapp_ok boolean;
  v_marketing   boolean;
  v_job         uuid;
begin
  if p_channel is null or p_channel not in ('email', 'whatsapp') then
    raise exception 'Unknown message channel' using hint = 'channel_invalid';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'The message payload must be a JSON object' using hint = 'payload_invalid';
  end if;
  -- Blank means nothing but white space (new lines too), as the worker reads it.
  if coalesce(p_payload ->> 'kind', '') !~ '[^[:space:]]' then
    raise exception 'The message needs a kind' using hint = 'payload_invalid';
  end if;
  if coalesce(p_payload ->> 'text', '') !~ '[^[:space:]]' then
    raise exception 'The message has no text' using hint = 'payload_invalid';
  end if;
  -- {"name_env": "META_WA_<NAME>_TEMPLATE_NAME", "params": ["text or number", …]} or null.
  -- Only such variable names are ever read by the worker (lib/providers/types.ts).
  -- (Nested IFs: SQL does not promise to evaluate OR / AND operands in order.)
  if v_meta is not null and jsonb_typeof(v_meta) <> 'null' then
    if jsonb_typeof(v_meta) <> 'object'
       or coalesce(v_meta ->> 'name_env', '') !~ '^META_WA_[A-Z0-9_]+_TEMPLATE_NAME$'
       or coalesce(jsonb_typeof(v_meta -> 'params'), 'null') not in ('array', 'null') then
      raise exception 'meta_template needs a name_env like META_WA_<NAME>_TEMPLATE_NAME and up to 20 text params'
        using hint = 'payload_invalid';
    end if;
    if jsonb_typeof(v_meta -> 'params') = 'array' then
      if jsonb_array_length(v_meta -> 'params') > 20
         or exists (select 1 from jsonb_array_elements(v_meta -> 'params') e
                    where jsonb_typeof(e) not in ('string', 'number')) then
        raise exception 'meta_template needs a name_env like META_WA_<NAME>_TEMPLATE_NAME and up to 20 text params'
          using hint = 'payload_invalid';
      end if;
    end if;
  end if;
  v_consent := p_payload ->> 'consent';
  if v_consent is null or v_consent not in ('none', 'transactional', 'marketing') then
    raise exception 'The message must say which consent it needs' using hint = 'payload_invalid';
  end if;
  v_customer := nullif(trim(coalesce(p_payload ->> 'customer_id', '')), '');
  if v_customer is not null and v_customer !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'customer_id must be a uuid' using hint = 'payload_invalid';
  end if;
  if v_consent <> 'none' and v_customer is null then
    raise exception 'A message to a guest needs customer_id' using hint = 'payload_invalid';
  end if;

  select * into v_business from public.businesses where id = p_business_id;
  if not found then
    raise exception 'Business not found' using hint = 'business_not_found';
  end if;

  -- No address can be longer than 254 characters (it would be a typing mistake by a guest).
  if v_recipient = '' or length(v_recipient) > 254
     or (p_channel = 'email' and not v_business.notify_email_enabled)
     or (p_channel = 'whatsapp' and not v_business.notify_whatsapp_enabled) then
    return null;
  end if;

  if v_consent <> 'none' then
    select c.whatsapp_opt_in, c.marketing_opt_in into v_whatsapp_ok, v_marketing
    from public.customers c
    where c.id = v_customer::uuid and c.business_id = p_business_id;
    if not found
       or (v_consent = 'marketing' and not coalesce(v_marketing, false))
       or (v_consent = 'transactional' and p_channel = 'whatsapp' and not coalesce(v_whatsapp_ok, false)) then
      return null;
    end if;
  end if;

  insert into public.notification_jobs (business_id, channel, template, recipient, payload,
                                        related_table, related_id, created_by, dedupe_key)
  values (p_business_id, p_channel, 'message', v_recipient, p_payload,
          nullif(trim(coalesce(p_related_table, '')), ''), p_related_id, p_actor, v_dedupe)
  on conflict (business_id, dedupe_key) where dedupe_key is not null do nothing
  returning id into v_job;

  return v_job;
end;
$$;

revoke execute on function public.queue_message(uuid, text, text, jsonb, text, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.queue_message(uuid, text, text, jsonb, text, uuid, uuid, text) to service_role;
