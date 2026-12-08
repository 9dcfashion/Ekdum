-- ════════════════════════════════════════════════════════════════════════════
-- Sethly · 23 · Public ordering: guests order from the table QR or the web menu
-- ════════════════════════════════════════════════════════════════════════════
-- Contract: docs/RESTAURANTS.md §2.3 (W2-QRORDER).
--
--   * Guests are not signed in. The public pages (/m/{slug} and /o/{token})
--     call these functions through the server with the service role only;
--     visitors (anon) and signed-in users cannot run them.
--   * place_public_order() finds the outlet by its public slug (menu live,
--     outlet active, restaurant) and, for a table QR, the table by its secret
--     token AT THAT OUTLET, so a slug and a table token of different outlets
--     or businesses never combine.
--   * Prices, GST, add-ons and stations come from the menu exactly as in
--     add_order_items(). Anything the guest's phone sends besides product ids,
--     quantities, add-on ids and notes is ignored.
--   * Table QR (outlets.qr_ordering):
--       staff_accept, free table  → new order 'pending' (staff accept or reject on the board)
--       staff_accept, open order  → the dishes join it unsent ('new'); staff press Send
--       auto, free table          → new order 'open'; the dishes go straight to the kitchen (KOT)
--       auto, open order          → the dishes join it and go to the kitchen at once
--       a 'pending' or 'billed' order on the table → refused (hint table_busy)
--     Web menu without a table (outlets.online_ordering): a takeaway order,
--     always 'pending' until staff accept it. A mobile number is required.
--   * The guest is found (or added) in customers by mobile number. Consent to
--     bills and offers on WhatsApp is only ever switched ON here, never off,
--     and a guest never renames a saved customer.
--   * Retrying with the same client_uuid returns the same order (the dishes of
--     a retried request get the same derived ids, so nothing is added twice).
--   * public_order_status() is what the guest's order page shows;
--     claim_upi_payment() records "I have paid by UPI" once. Staff still
--     confirm the payment when they settle the order.
--
-- Hints: invalid, menu_unavailable, ordering_off, table_invalid, table_busy,
-- cart_empty, too_many_items, name_required, phone_required, phone_invalid,
-- item_unavailable, choose_variant, sold_out, modifiers_invalid,
-- not_found, not_accepted, order_settled, order_closed, upi_off.

-- ── Internal helpers (not callable through the API) ─────────────────────────

-- The id of the n-th dish of a guest request: the same request always gives the
-- same ids, and order_items.client_uuid is unique, so a retry adds nothing twice.
create or replace function public.public_order_item_uuid(p_client uuid, p_index integer)
returns uuid
language sql
immutable
set search_path = public, pg_temp
as $$
  select md5('public_order:' || p_client::text || ':' || p_index::text)::uuid;
$$;

-- Add one dish a guest picked to an order. Same rules and snapshot as
-- add_order_items(): an active dish that is on the menu, not a main dish with
-- sizes, not sold out today; add-ons of the dish's groups (or its main dish's)
-- within each group's minimum and maximum. Whole quantities 1 to 99 only.
create or replace function public.public_order_add_item(
  p_order public.orders, p_item jsonb, p_status text, p_client uuid
)
returns uuid
language plpgsql
set search_path = public, pg_temp
as $$
declare
  c_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_today date := public.ist_today();
  v_product public.products;
  v_parent public.products;
  v_group record;
  v_qty integer;
  v_note text;
  v_mod_ids uuid[] := '{}';
  v_mods jsonb;
  v_picked integer;
  v_dish text;
  v_id uuid;
begin
  if p_item is null or jsonb_typeof(p_item) <> 'object'
     or coalesce(p_item ->> 'product_id', '') !~* c_uuid then
    raise exception 'Something in your order is not right. Please refresh the menu and try again.'
      using hint = 'invalid';
  end if;

  -- CASE, not OR: the cast must only run on text that is a number.
  v_qty := case when coalesce(p_item ->> 'quantity', '') ~ '^[0-9]{1,2}$' then (p_item ->> 'quantity')::integer end;
  if v_qty is null or v_qty < 1 then
    raise exception 'Choose between 1 and 99 of each dish' using hint = 'invalid';
  end if;

  v_note := nullif(trim(coalesce(p_item ->> 'note', '')), '');
  if length(v_note) > 200 then
    raise exception 'Please keep each dish note under 200 letters' using hint = 'invalid';
  end if;

  if jsonb_typeof(p_item -> 'modifier_ids') = 'array' then
    if jsonb_array_length(p_item -> 'modifier_ids') > 20
       or exists (select 1 from jsonb_array_elements(p_item -> 'modifier_ids') x
                  where jsonb_typeof(x) <> 'string' or (x #>> '{}') !~* c_uuid) then
      raise exception 'Something in your order is not right. Please refresh the menu and try again.'
        using hint = 'invalid';
    end if;
    v_mod_ids := array(select (x #>> '{}')::uuid from jsonb_array_elements(p_item -> 'modifier_ids') x);
  elsif p_item ? 'modifier_ids' and jsonb_typeof(p_item -> 'modifier_ids') <> 'null' then
    raise exception 'Something in your order is not right. Please refresh the menu and try again.'
      using hint = 'invalid';
  end if;
  if cardinality(v_mod_ids) <> (select count(distinct x) from unnest(v_mod_ids) x) then
    raise exception 'An add-on was chosen twice' using hint = 'modifiers_invalid';
  end if;

  -- The dish: this business, active, on the menu (a size counts when its main dish is).
  select * into v_product from public.products
  where id = (p_item ->> 'product_id')::uuid and business_id = p_order.business_id;
  if not found or not v_product.is_active then
    raise exception 'A dish in your cart is no longer on the menu. Please remove it and try again.'
      using hint = 'item_unavailable';
  end if;
  v_parent := null;
  if v_product.variant_of is not null then
    select * into v_parent from public.products where id = v_product.variant_of;
    if not found or not v_parent.is_active then
      raise exception 'A dish in your cart is no longer on the menu. Please remove it and try again.'
        using hint = 'item_unavailable';
    end if;
  end if;
  v_dish := coalesce(v_parent.name, v_product.name);
  if not coalesce(v_parent.is_menu_item, v_product.is_menu_item) then
    raise exception '"%" is not on the menu any more. Please remove it and try again.', v_dish
      using hint = 'item_unavailable';
  end if;
  -- A main dish with sizes is only a menu card (also when its flag was left off).
  if v_product.has_variants
     or exists (select 1 from public.products c where c.variant_of = v_product.id and c.is_active) then
    raise exception 'Choose a size for "%"', v_dish using hint = 'choose_variant';
  end if;
  if v_product.sold_out_on = v_today or v_parent.sold_out_on = v_today then
    raise exception '"%" is sold out today. Please remove it and try again.', v_dish using hint = 'sold_out';
  end if;

  -- Every add-on group of the dish (or of its main dish): between min and max picked.
  -- A group whose add-ons are all switched off is skipped (as in add_order_items).
  for v_group in
    select g.id, g.name, g.min_select, g.max_select
    from public.modifier_groups g
    where g.business_id = p_order.business_id and g.is_active
      and exists (select 1 from public.product_modifier_groups pmg
                  where pmg.group_id = g.id and pmg.product_id in (v_product.id, v_product.variant_of))
      and exists (select 1 from public.modifiers m where m.group_id = g.id and m.is_active)
  loop
    select count(*) into v_picked
    from public.modifiers m
    where m.group_id = v_group.id and m.is_active and m.id = any (v_mod_ids);
    if v_picked < v_group.min_select then
      raise exception 'Choose at least % from "%" for "%"', v_group.min_select, v_group.name, v_dish
        using hint = 'modifiers_invalid';
    end if;
    if v_group.max_select is not null and v_picked > v_group.max_select then
      raise exception 'Choose at most % from "%" for "%"', v_group.max_select, v_group.name, v_dish
        using hint = 'modifiers_invalid';
    end if;
  end loop;

  -- Every add-on picked must be an active one of those groups. Snapshot with today's price.
  select coalesce(jsonb_agg(jsonb_build_object('modifier_id', m.id, 'group_id', m.group_id,
                                               'name', m.name, 'price_paise', m.price_paise)
                            order by g.sort_order, g.name, m.sort_order, m.name), '[]'::jsonb)
  into v_mods
  from public.modifiers m
  join public.modifier_groups g on g.id = m.group_id
  where m.id = any (v_mod_ids) and m.is_active and g.is_active and g.business_id = p_order.business_id
    and exists (select 1 from public.product_modifier_groups pmg
                where pmg.group_id = g.id and pmg.product_id in (v_product.id, v_product.variant_of));
  if jsonb_array_length(v_mods) <> cardinality(v_mod_ids) then
    raise exception 'An add-on you picked is not available for "%". Please choose again.', v_dish
      using hint = 'modifiers_invalid';
  end if;

  insert into public.order_items (
    order_id, business_id, outlet_id, product_id, name, variant_label,
    unit_price_paise, price_includes_tax, gst_rate, cess_rate, hsn_code, unit_code,
    quantity, modifiers, note, station_id, status, bill_no, client_uuid
  ) values (
    p_order.id, p_order.business_id, p_order.outlet_id, v_product.id,
    -- A size is named after its main dish; the size goes in variant_label.
    v_dish, v_product.variant_label,
    v_product.sale_price_paise, v_product.price_includes_tax, v_product.gst_rate, v_product.cess_rate,
    coalesce(v_product.hsn_code, v_parent.hsn_code), v_product.unit_code,
    v_qty, v_mods, v_note, coalesce(v_product.station_id, v_parent.station_id),
    p_status, 1, p_client
  ) returning id into v_id;

  return v_id;
end;
$$;

revoke execute on function public.public_order_item_uuid(uuid, integer) from public, anon, authenticated;
revoke execute on function public.public_order_add_item(public.orders, jsonb, text, uuid) from public, anon, authenticated;

-- ── Place an order ──────────────────────────────────────────────────────────
-- p: {client_uuid, slug, table_token?, items: [{product_id, quantity, modifier_ids?, note?}],
--     guest: {name, phone?, whatsapp_opt_in?, marketing_opt_in?}, note?}
-- Returns {order_token, order_no, status, replayed}.
create or replace function public.place_public_order(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_client uuid;
  v_slug text;
  v_token text;
  v_items jsonb;
  v_guest jsonb;
  v_name text;
  v_phone text;
  v_whatsapp boolean;
  v_marketing boolean;
  v_note text;
  v_outlet public.outlets;
  v_table public.dining_tables;
  v_order public.orders;
  v_mode text;
  v_new_order boolean := false;
  v_item_status text;
  v_customer_id uuid;
  v_ids uuid[] := '{}';
  v_kot_id uuid;
  v_kot_no integer;
  v_i integer;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'Something in your order is not right. Please try again.' using hint = 'invalid';
  end if;
  if coalesce(p ->> 'client_uuid', '') !~* c_uuid then
    raise exception 'A request id is required' using hint = 'invalid';
  end if;
  v_client := (p ->> 'client_uuid')::uuid;
  v_slug := p ->> 'slug';
  v_token := nullif(p ->> 'table_token', '');

  -- 1. Idempotency: a retried request returns the order it already placed or joined.
  --    The lock makes a double tap wait for the first call instead of failing.
  perform pg_advisory_xact_lock(hashtextextended('public_order:' || v_client::text, 0));
  select o.* into v_order from public.orders o
  where o.client_uuid = v_client and o.channel in ('qr', 'online');
  if v_order.id is null then
    select o.* into v_order
    from public.order_items i
    join public.orders o on o.id = i.order_id
    where i.client_uuid = public.public_order_item_uuid(v_client, 1);
  end if;
  if v_order.id is not null then
    if not exists (select 1 from public.outlets ou where ou.id = v_order.outlet_id and ou.public_slug = v_slug) then
      raise exception 'Duplicate request id' using hint = 'invalid';
    end if;
    return jsonb_build_object('order_token', v_order.public_token, 'order_no', v_order.order_no,
                              'status', v_order.status, 'replayed', true);
  end if;

  -- 2. The outlet: a live restaurant menu.
  if v_slug is null or length(v_slug) > 60 or v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'This menu is not taking orders right now. Please ask the staff.' using hint = 'menu_unavailable';
  end if;
  select * into v_outlet from public.outlets
  where public_slug = v_slug and menu_public and is_active and kind = 'restaurant';
  if not found then
    raise exception 'This menu is not taking orders right now. Please ask the staff.' using hint = 'menu_unavailable';
  end if;

  -- 3. What the guest sent.
  v_items := p -> 'items';
  if v_items is null or jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then
    raise exception 'Add at least one dish to your order' using hint = 'cart_empty';
  end if;
  if jsonb_array_length(v_items) > 30 then
    raise exception 'You can order up to 30 dishes at a time' using hint = 'too_many_items';
  end if;
  v_guest := case when jsonb_typeof(p -> 'guest') = 'object' then p -> 'guest' else '{}'::jsonb end;
  -- One line on the KOT and the board: line breaks, tabs and runs of spaces become one space.
  v_name := nullif(trim(regexp_replace(coalesce(v_guest ->> 'name', ''), '[[:space:][:cntrl:]]+', ' ', 'g')), '');
  if v_name is null then
    raise exception 'Please enter your name' using hint = 'name_required';
  end if;
  if length(v_name) > 100 then
    raise exception 'Please keep your name under 100 letters' using hint = 'invalid';
  end if;
  v_phone := nullif(trim(coalesce(v_guest ->> 'phone', '')), '');
  if v_phone is not null and v_phone !~ '^\+91[6-9][0-9]{9}$' then
    raise exception 'Enter a valid 10-digit mobile number' using hint = 'phone_invalid';
  end if;
  v_whatsapp := coalesce(v_guest ->> 'whatsapp_opt_in' = 'true', false);
  v_marketing := coalesce(v_guest ->> 'marketing_opt_in' = 'true', false);
  v_note := nullif(trim(coalesce(p ->> 'note', '')), '');
  if length(v_note) > 300 then
    raise exception 'Please keep the note under 300 letters' using hint = 'invalid';
  end if;

  -- 4. Where the order goes.
  if v_token is not null then
    if v_outlet.qr_ordering not in ('staff_accept', 'auto') then
      raise exception 'Ordering from the table is switched off here. Please ask the staff.' using hint = 'ordering_off';
    end if;
    -- The table must be an active table OF THIS OUTLET. The row lock makes two
    -- phones at the same table wait for each other.
    if v_token ~ '^[0-9a-f]{64}$' then
      select * into v_table from public.dining_tables
      where qr_token = v_token and outlet_id = v_outlet.id and business_id = v_outlet.business_id and is_active
      for update;
    end if;
    if v_table.id is null then
      raise exception 'This table''s QR code is not in use. Please ask the staff.' using hint = 'table_invalid';
    end if;
    v_mode := v_outlet.qr_ordering;

    select * into v_order from public.orders
    where table_id = v_table.id and status in ('pending', 'open', 'billed')
    for update;
    if v_order.id is not null
       and (v_order.status <> 'open' or public.restaurant_bill_paid(v_order.id, 1)) then
      raise exception 'This table''s order cannot take more dishes right now. Please ask the staff.'
        using hint = 'table_busy';
    end if;
  else
    if not v_outlet.online_ordering then
      raise exception 'This restaurant is not taking orders online right now. Please ask the staff.'
        using hint = 'ordering_off';
    end if;
    if v_phone is null then
      raise exception 'Please enter your mobile number, so we can reach you about your order'
        using hint = 'phone_required';
    end if;
    v_mode := 'online';
  end if;

  -- 5. The guest: found or added by mobile number. Consent is only switched on.
  if v_phone is not null then
    insert into public.customers (business_id, name, phone, whatsapp_opt_in, marketing_opt_in)
    values (v_outlet.business_id, v_name, v_phone, v_whatsapp, v_marketing)
    on conflict (business_id, phone) where phone is not null do nothing
    returning id into v_customer_id;
    if v_customer_id is null then
      select id into v_customer_id from public.customers
      where business_id = v_outlet.business_id and phone = v_phone;
      if v_whatsapp or v_marketing then
        update public.customers
        set whatsapp_opt_in = whatsapp_opt_in or v_whatsapp,
            marketing_opt_in = marketing_opt_in or v_marketing
        where id = v_customer_id
          and ((v_whatsapp and not whatsapp_opt_in) or (v_marketing and not marketing_opt_in));
      end if;
    end if;
  end if;

  -- 6. A new order, or the table's running order.
  if v_order.id is null then
    v_new_order := true;
    insert into public.orders (
      business_id, outlet_id, order_date, order_no, order_type, channel, status, table_id,
      customer_id, customer_name, customer_phone, note, service_charge_percent, client_uuid
    ) values (
      v_outlet.business_id, v_outlet.id, public.ist_today(), public.next_restaurant_number(v_outlet.id, 'order'),
      case when v_table.id is null then 'takeaway' else 'dine_in' end,
      case when v_table.id is null then 'online' else 'qr' end,
      case when v_mode = 'auto' then 'open' else 'pending' end,
      v_table.id, v_customer_id, v_name, v_phone, v_note,
      case when v_table.id is null then 0 else v_outlet.service_charge_percent end,
      v_client
    ) returning * into v_order;
  else
    -- Fill in the guest only where the staff left it blank.
    update public.orders
    set customer_id = coalesce(customer_id, v_customer_id),
        customer_name = coalesce(customer_name, v_name),
        customer_phone = coalesce(customer_phone, v_phone),
        note = coalesce(note, v_note)
    where id = v_order.id
    returning * into v_order;
  end if;

  -- 7. The dishes, priced from the menu.
  v_item_status := case when v_order.status = 'pending' then 'pending' else 'new' end;
  for v_i in 1 .. jsonb_array_length(v_items) loop
    v_ids := v_ids || public.public_order_add_item(
      v_order, v_items -> (v_i - 1), v_item_status, public.public_order_item_uuid(v_client, v_i));
  end loop;

  -- A bill holds at most 300 lines (same cap as add_order_items).
  if not v_new_order
     and (select count(*) from public.order_items where order_id = v_order.id and status <> 'void') > 250 then
    raise exception 'This table''s order is too long to add more. Please ask the staff.' using hint = 'too_many_items';
  end if;

  -- 8. Automatic mode: the guest's dishes go straight to the kitchen as one KOT
  --    (like send_kot, but only these dishes: anything the staff have not sent yet stays theirs).
  if v_mode = 'auto' then
    v_kot_no := public.next_restaurant_number(v_order.outlet_id, 'kot');
    insert into public.kots (business_id, outlet_id, order_id, kot_date, kot_no)
    values (v_order.business_id, v_order.outlet_id, v_order.id, public.ist_today(), v_kot_no)
    returning id into v_kot_id;

    update public.order_items
    set status = 'sent', kot_id = v_kot_id, sent_at = now()
    where id = any (v_ids) and status = 'new';

    -- More food is coming: the pickup screen shows the token again.
    update public.orders set handed_over_at = null where id = v_order.id and handed_over_at is not null;
    perform public.refresh_restaurant_order_ready(v_order.id);
  end if;

  return jsonb_build_object('order_token', v_order.public_token, 'order_no', v_order.order_no,
                            'status', v_order.status, 'replayed', false);
end;
$$;

-- ── What the guest's order page shows ───────────────────────────────────────
-- Null for a malformed or unknown token. Only what the guest needs: no phone
-- numbers, staff names, notes or reasons.
create or replace function public.public_order_status(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
  v_result jsonb;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  select * into v_order from public.orders where public_token = p_token;
  if not found or v_order.public_token <> p_token then
    return null;
  end if;

  select jsonb_build_object(
    'order_no', v_order.order_no,
    'order_date', v_order.order_date,
    'status', v_order.status,
    'order_type', v_order.order_type,
    'channel', v_order.channel,
    'table_name', t.name,
    -- "Order more" goes back to this table's menu once the staff have accepted the order
    -- (a waiting or billed order takes no more dishes from the table, see place_public_order).
    'table_token', case when v_order.status = 'open' and t.is_active and ou.qr_ordering <> 'off'
                         and ou.menu_public and ou.is_active and ou.kind = 'restaurant'
                        then t.qr_token end,
    'created_at', v_order.created_at,
    'ready_at', v_order.ready_at,
    'handed_over_at', v_order.handed_over_at,
    'billed_at', v_order.billed_at,
    'settled_at', v_order.settled_at,
    'payment_claimed_at', v_order.payment_claimed_at,
    'cancelled_at', v_order.cancelled_at,
    'discount', v_order.discount,
    'service_charge_percent', v_order.service_charge_percent,
    'paid_bill_nos', (
      select coalesce(jsonb_agg(distinct b.bill_no), '[]'::jsonb)
      from public.order_bills b
      where b.order_id = v_order.id and public.restaurant_bill_paid(v_order.id, b.bill_no)
    ),
    'items', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', i.id,
               'product_id', i.product_id,
               'name', i.name,
               'variant_label', i.variant_label,
               'food_type', pr.food_type,
               'quantity', i.quantity,
               'modifiers', i.modifiers,
               'status', i.status,
               'unit_price_paise', i.unit_price_paise,
               'price_includes_tax', i.price_includes_tax,
               'gst_rate', i.gst_rate,
               'cess_rate', i.cess_rate,
               'hsn_code', i.hsn_code,
               'unit_code', i.unit_code,
               'is_comp', i.is_comp,
               'bill_no', i.bill_no
             ) order by i.created_at, i.id), '[]'::jsonb)
      from public.order_items i
      left join public.products pr on pr.id = i.product_id
      where i.order_id = v_order.id
    ),
    'business', jsonb_build_object(
      'name', coalesce(nullif(trim(b.trade_name), ''), b.legal_name),
      'brand_color', b.brand_color,
      'logo_path', b.logo_path,
      'upi_id', nullif(trim(coalesce(b.upi_id, '')), ''),
      'gst_scheme', b.gst_scheme,
      'round_off_enabled', b.round_off_enabled
    ),
    'outlet', jsonb_build_object(
      'name', ou.name,
      'phone', ou.phone,
      'slug', case when ou.menu_public and ou.is_active and ou.kind = 'restaurant' then ou.public_slug end,
      -- The web menu takes takeaway orders ("Order more" for a takeaway guest).
      'online_ordering', ou.menu_public and ou.is_active and ou.kind = 'restaurant' and ou.online_ordering
    )
  )
  into v_result
  from public.outlets ou
  join public.businesses b on b.id = ou.business_id
  left join public.dining_tables t on t.id = v_order.table_id
  where ou.id = v_order.outlet_id;

  return v_result;
end;
$$;

-- ── "I have paid by UPI" ────────────────────────────────────────────────────
-- Records the guest's claim once; a second tap keeps the first time. Staff see
-- it on the orders board and confirm when they settle the order.
create or replace function public.claim_upi_payment(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
  v_at timestamptz;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'This order is not available' using hint = 'not_found';
  end if;
  select * into v_order from public.orders where public_token = p_token for update;
  if not found then
    raise exception 'This order is not available' using hint = 'not_found';
  end if;
  if v_order.status = 'settled' then
    raise exception 'This order is already paid. Thank you!' using hint = 'order_settled';
  end if;
  if v_order.status = 'cancelled' then
    raise exception 'This order was cancelled. Please ask the staff.' using hint = 'order_closed';
  end if;
  if v_order.status = 'pending' then
    raise exception 'Please wait for the staff to confirm your order before you pay' using hint = 'not_accepted';
  end if;
  -- Only a restaurant that shows a UPI ID takes "I have paid" (the page offers it only then).
  if not exists (select 1 from public.businesses b
                 where b.id = v_order.business_id and nullif(trim(coalesce(b.upi_id, '')), '') is not null) then
    raise exception 'This restaurant does not take UPI here. Please pay at the counter.' using hint = 'upi_off';
  end if;

  v_at := v_order.payment_claimed_at;
  if v_at is null then
    update public.orders set payment_claimed_at = now() where id = v_order.id
    returning payment_claimed_at into v_at;
  end if;
  return jsonb_build_object('payment_claimed_at', v_at);
end;
$$;

revoke execute on function public.place_public_order(jsonb) from public, anon, authenticated;
revoke execute on function public.public_order_status(text) from public, anon, authenticated;
revoke execute on function public.claim_upi_payment(text) from public, anon, authenticated;
grant execute on function public.place_public_order(jsonb) to service_role;
grant execute on function public.public_order_status(text) to service_role;
grant execute on function public.claim_upi_payment(text) to service_role;
