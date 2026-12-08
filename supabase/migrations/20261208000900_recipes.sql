-- ════════════════════════════════════════════════════════════════════════════
-- Sethly · 24 · Recipes, food cost and wastage
-- ════════════════════════════════════════════════════════════════════════════
-- Know tonight's food cost (contract: docs/RESTAURANTS.md, W2-RECIPES).
--
--   * A recipe says how much of each stock item one portion of a dish uses:
--     "Cold coffee 300 ml = 200 ml milk + 18 g coffee + 15 ml syrup".
--     Recipes live on the dish, or on one of its sizes. A size with no recipe
--     of its own uses its main dish's recipe ("same for every size").
--   * Quantities are written in the ingredient's own stock unit, or in grams /
--     millilitres for an item counted in kg / litres (÷ 1000 when stock moves).
--   * Every posted bill line with a product takes its ingredients out of stock
--     at the bill's outlet (movement 'consumption'). This never blocks a sale:
--     there is no stock check, and a failure only skips the stock entry.
--     The stock ledger keeps 3 decimals of the stock unit, so each bill line's
--     use is rounded to 0.001 kg / L / pcs (less than half of that is skipped;
--     the food cost report uses the exact amounts).
--     Cancelling the bill puts the ingredients back ('consumption_reversal').
--     Credit notes (returns) do not put ingredients back: a returned dish has
--     already been cooked.
--   * Free dishes (comps) and reward redemptions are ₹0 manual lines with no
--     product (docs/RESTAURANTS.md §1.7), so they use no ingredients here.
--     Paid add-ons are manual lines too and use none either.
--   * log_wastage() records stock thrown away (expired, spilled, burnt,
--     over-prepared, other) as a 'wastage' movement with an audit entry.
--   * food_cost_report() prices each dish from today's ingredient purchase
--     prices (product_costs) and compares it with what the dish sold for.
--   * stock_movements.movement_type already allows consumption /
--     consumption_reversal / wastage (widened once in
--     20261208000100_restaurant_core.sql); not touched here.

-- ── Unit conversion ─────────────────────────────────────────────────────────
-- How many stock units one recipe unit is. Null when the two do not convert
-- (the ingredient's unit was changed after the recipe was written).

create or replace function public.recipe_unit_factor(p_recipe_unit text, p_stock_unit text)
returns numeric
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_recipe_unit = p_stock_unit then 1::numeric
    when p_recipe_unit = 'GMS' and p_stock_unit = 'KGS' then 0.001
    when p_recipe_unit = 'MLT' and p_stock_unit = 'LTR' then 0.001
    when p_recipe_unit = 'KGS' and p_stock_unit = 'GMS' then 1000::numeric
    when p_recipe_unit = 'LTR' and p_stock_unit = 'MLT' then 1000::numeric
  end
$$;

revoke execute on function public.recipe_unit_factor(text, text) from public, anon, authenticated;

-- ── Table ───────────────────────────────────────────────────────────────────

create table public.recipe_items (
  id             uuid primary key default gen_random_uuid(),
  business_id    uuid not null references public.businesses (id) on delete cascade,
  -- The dish, a size of it, or a main dish with sizes ("same for every size").
  product_id     uuid not null references public.products (id) on delete cascade,
  -- A stock item. It cannot be deleted while a recipe uses it.
  ingredient_id  uuid not null references public.products (id) on delete restrict,
  -- For ONE portion, in unit_code.
  quantity       numeric(12,4) not null check (quantity > 0 and quantity <= 100000),
  unit_code      text not null references public.units (code),
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (product_id, ingredient_id),
  constraint recipe_items_not_self check (product_id <> ingredient_id)
);

create index recipe_items_business_idx on public.recipe_items (business_id);
create index recipe_items_ingredient_idx on public.recipe_items (ingredient_id);
create trigger recipe_items_set_updated_at before update on public.recipe_items
  for each row execute function public.set_updated_at();

-- ── Guard ───────────────────────────────────────────────────────────────────
-- Whatever writes a recipe line: dish and ingredient in the same business, the
-- ingredient is a stock item (tracked, not a dish with sizes) and the unit is
-- the ingredient's own unit (or g / ml for kg / litre).

create or replace function public.guard_recipe_items()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_dish public.products;
  v_ing public.products;
begin
  select * into v_dish from public.products where id = new.product_id;
  if not found or v_dish.business_id <> new.business_id then
    raise exception 'The dish must belong to this business' using hint = 'invalid';
  end if;
  select * into v_ing from public.products where id = new.ingredient_id;
  if not found or v_ing.business_id <> new.business_id then
    raise exception 'The ingredient must belong to this business' using hint = 'invalid';
  end if;
  if new.ingredient_id = new.product_id then
    raise exception 'A dish cannot be an ingredient of itself' using hint = 'invalid';
  end if;
  if v_ing.has_variants then
    raise exception '"%" is a dish with sizes, not a stock item. Pick a stock item as the ingredient.', v_ing.name
      using hint = 'not_ingredient';
  end if;
  if not v_ing.track_inventory then
    raise exception 'Stock is not tracked for "%". Turn on stock tracking for it first.', v_ing.name
      using hint = 'not_tracked';
  end if;

  new.unit_code := upper(trim(coalesce(new.unit_code, '')));
  if not (new.unit_code = v_ing.unit_code
          or (new.unit_code = 'GMS' and v_ing.unit_code = 'KGS')
          or (new.unit_code = 'MLT' and v_ing.unit_code = 'LTR')) then
    raise exception '"%" is counted in %. Use % for it in a recipe.', v_ing.name, v_ing.unit_code,
      case v_ing.unit_code when 'KGS' then 'KGS or GMS' when 'LTR' then 'LTR or MLT' else v_ing.unit_code end
      using hint = 'invalid_unit';
  end if;

  -- An upsert fires this BEFORE INSERT too, so the line itself is not counted.
  if tg_op = 'INSERT' and (
    select count(*) from public.recipe_items r
    where r.product_id = new.product_id and r.ingredient_id <> new.ingredient_id
  ) >= 50 then
    raise exception 'A recipe can have at most 50 ingredients' using hint = 'too_many_items';
  end if;
  return new;
end;
$$;

create trigger recipe_items_guard before insert or update on public.recipe_items
  for each row execute function public.guard_recipe_items();

revoke execute on function public.guard_recipe_items() from public, anon, authenticated;

-- ── Row Level Security and privileges ───────────────────────────────────────

alter table public.recipe_items enable row level security;

-- Every member can read recipes (kitchen staff follow them). Quantities are
-- not money; ingredient prices stay in product_costs (products.view_cost).
create policy recipe_items_select on public.recipe_items for select to authenticated
  using (public.is_member(business_id));
create policy recipe_items_insert on public.recipe_items for insert to authenticated
  with check (public.has_perm(business_id, 'menu.manage'));
create policy recipe_items_update on public.recipe_items for update to authenticated
  using (public.has_perm(business_id, 'menu.manage')) with check (public.has_perm(business_id, 'menu.manage'));
create policy recipe_items_delete on public.recipe_items for delete to authenticated
  using (public.has_perm(business_id, 'menu.manage'));

-- Supabase grants ALL on new tables by default (and TRUNCATE ignores RLS): start from nothing.
revoke all on public.recipe_items from public, anon, authenticated;
grant select, insert, update, delete on public.recipe_items to authenticated;
grant all on public.recipe_items to service_role;

-- ── Save a whole recipe ─────────────────────────────────────────────────────
-- p_items: [{ingredient_id, quantity, unit_code?}] for ONE portion. Replaces the
-- recipe of p_product_id in one go; an empty list removes it (a size then uses
-- its main dish's recipe again). Returns the number of ingredients.

create or replace function public.save_recipe(p_product_id uuid, p_items jsonb)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_product public.products;
  v_item jsonb;
  v_line integer := 0;
  v_ing public.products;
  v_qty_text text;
  v_qty numeric;
  v_ids uuid[] := '{}';
  v_qtys numeric[] := '{}';
  v_units text[] := '{}';
  v_before jsonb;
  v_after jsonb;
begin
  select * into v_product from public.products where id = p_product_id;
  if not found or not public.has_perm(v_product.business_id, 'menu.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'The recipe is not valid' using hint = 'invalid';
  end if;
  if jsonb_array_length(p_items) > 50 then
    raise exception 'A recipe can have at most 50 ingredients' using hint = 'too_many_items';
  end if;

  -- Two saves of the same recipe at once run one after the other.
  perform pg_advisory_xact_lock(hashtextextended('save_recipe:' || p_product_id::text, 0));

  -- 1. Check every line before changing anything.
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_line := v_line + 1;
    if jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item ->> 'ingredient_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Line % is not valid', v_line using hint = 'invalid';
    end if;
    select * into v_ing from public.products
    where id = (v_item ->> 'ingredient_id')::uuid and business_id = v_product.business_id;
    if not found then
      raise exception 'Line %: ingredient not found', v_line using hint = 'invalid';
    end if;
    if v_ing.id = any (v_ids) then
      raise exception '"%" is listed twice. Put the full quantity on one line.', v_ing.name
        using hint = 'duplicate_ingredient';
    end if;
    v_qty_text := trim(coalesce(v_item ->> 'quantity', ''));
    v_qty := null;
    if v_qty_text ~ '^[0-9]{1,6}(\.[0-9]{1,4})?$' then
      v_qty := v_qty_text::numeric;
    end if;
    if v_qty is null or v_qty <= 0 or v_qty > 100000 then
      raise exception 'Enter a quantity greater than zero for "%" (up to 4 decimals)', v_ing.name
        using hint = 'invalid_quantity';
    end if;
    v_ids := v_ids || v_ing.id;
    v_qtys := v_qtys || v_qty;
    v_units := v_units || coalesce(nullif(upper(trim(coalesce(v_item ->> 'unit_code', ''))), ''), v_ing.unit_code);
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object('ingredient', p.name, 'quantity', r.quantity, 'unit', r.unit_code)
                            order by p.name), '[]'::jsonb)
  into v_before
  from public.recipe_items r join public.products p on p.id = r.ingredient_id
  where r.product_id = p_product_id;

  -- 2. Lines taken out, then the rest added or changed (the guard checks each).
  delete from public.recipe_items where product_id = p_product_id and not (ingredient_id = any (v_ids));

  insert into public.recipe_items as r (business_id, product_id, ingredient_id, quantity, unit_code, created_by)
  select v_product.business_id, p_product_id, x.ingredient_id, x.quantity, x.unit_code, v_user
  from unnest(v_ids, v_qtys, v_units) as x (ingredient_id, quantity, unit_code)
  on conflict (product_id, ingredient_id)
  do update set quantity = excluded.quantity, unit_code = excluded.unit_code
  where r.quantity is distinct from excluded.quantity or r.unit_code is distinct from excluded.unit_code;

  select coalesce(jsonb_agg(jsonb_build_object('ingredient', p.name, 'quantity', r.quantity, 'unit', r.unit_code)
                            order by p.name), '[]'::jsonb)
  into v_after
  from public.recipe_items r join public.products p on p.id = r.ingredient_id
  where r.product_id = p_product_id;

  if v_before is distinct from v_after then
    perform public.write_audit(v_product.business_id, v_user, 'menu.recipe_saved', 'products', p_product_id,
      jsonb_build_object('dish', v_product.name, 'items', v_before),
      jsonb_build_object('dish', v_product.name, 'items', v_after));
  end if;
  return coalesce(array_length(v_ids, 1), 0);
end;
$$;

revoke execute on function public.save_recipe(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_recipe(uuid, jsonb) to authenticated;

-- ── Ingredients used by a sale ──────────────────────────────────────────────
-- After each bill line with a product: the dish's recipe (or its main dish's,
-- for a size without one) × quantity sold, out of stock at the bill's outlet.
-- Runs inside post_sales_invoice; it must never stop a bill being saved.

create or replace function public.consume_recipe_on_sale()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner uuid;
  v_inv record;
begin
  select case
           when exists (select 1 from public.recipe_items r where r.product_id = new.product_id) then new.product_id
           else (select p.variant_of from public.products p
                 where p.id = new.product_id and p.variant_of is not null
                   and exists (select 1 from public.recipe_items r where r.product_id = p.variant_of))
         end
  into v_owner;
  if v_owner is null then
    return new;
  end if;

  select s.id, s.business_id, s.outlet_id, s.invoice_number, s.status, s.created_by into v_inv
  from public.sales_invoices s where s.id = new.invoice_id;
  if not found or v_inv.status <> 'posted' then
    return new;
  end if;

  begin
    -- In ingredient order, so two bills at once lock stock_levels rows in the same order.
    insert into public.stock_movements (business_id, outlet_id, product_id, quantity_delta, movement_type,
                                        source_table, source_id, note, created_by)
    select v_inv.business_id, v_inv.outlet_id, x.ingredient_id, -x.qty, 'consumption',
           'sales_invoices', v_inv.id, format('Used in %s · %s', new.description, v_inv.invoice_number), v_inv.created_by
    from (
      select r.ingredient_id,
             round(new.quantity * r.quantity * public.recipe_unit_factor(r.unit_code, i.unit_code), 3) as qty
      from public.recipe_items r
      join public.products i on i.id = r.ingredient_id
      where r.product_id = v_owner and r.business_id = v_inv.business_id
        and i.business_id = v_inv.business_id and i.track_inventory
    ) x
    where x.qty is not null and x.qty > 0
    order by x.ingredient_id;
  exception when others then
    raise warning 'Recipe stock was not updated for bill % (%): %', v_inv.invoice_number, new.description, sqlerrm;
  end;
  return new;
end;
$$;

create trigger sales_invoice_items_consume_recipe after insert on public.sales_invoice_items
  for each row when (new.product_id is not null) execute function public.consume_recipe_on_sale();

revoke execute on function public.consume_recipe_on_sale() from public, anon, authenticated;

-- A cancelled bill gives its ingredients back, exactly as they went out.
create or replace function public.reverse_recipe_on_cancel()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  begin
    insert into public.stock_movements (business_id, outlet_id, product_id, quantity_delta, movement_type,
                                        source_table, source_id, note, created_by)
    select new.business_id, m.outlet_id, m.product_id, -sum(m.quantity_delta), 'consumption_reversal',
           'sales_invoices', new.id, 'Cancelled ' || new.invoice_number, new.cancelled_by
    from public.stock_movements m
    where m.source_table = 'sales_invoices' and m.source_id = new.id
      and m.movement_type in ('consumption', 'consumption_reversal')
    group by m.outlet_id, m.product_id
    having sum(m.quantity_delta) <> 0
    order by m.product_id;
  exception when others then
    raise warning 'Recipe stock was not given back for cancelled bill %: %', new.invoice_number, sqlerrm;
  end;
  return new;
end;
$$;

create trigger sales_invoices_reverse_recipe after update of status on public.sales_invoices
  for each row when (old.status = 'posted' and new.status = 'cancelled')
  execute function public.reverse_recipe_on_cancel();

revoke execute on function public.reverse_recipe_on_cancel() from public, anon, authenticated;

-- ── Wastage ─────────────────────────────────────────────────────────────────
-- Stock thrown away. Not blocked by the negative-stock rule: recipes already
-- take stock below zero without a check, and a spill that happened should be
-- recorded anyway.

create or replace function public.log_wastage(
  p_outlet_id uuid,
  p_product_id uuid,
  p_quantity numeric,
  p_reason text,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_product public.products;
  v_outlet public.outlets;
  v_reason text := lower(trim(coalesce(p_reason, '')));
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_qty numeric;
  v_before numeric;
  v_id uuid;
begin
  -- Unknown and forbidden look the same.
  select * into v_product from public.products where id = p_product_id;
  if not found or not public.has_perm(v_product.business_id, 'inventory.adjust') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into v_outlet from public.outlets where id = p_outlet_id;
  if not found or v_outlet.business_id <> v_product.business_id or not public.can_access_outlet(p_outlet_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  if v_reason not in ('expired', 'spilled', 'burnt', 'over-prepared', 'other') then
    raise exception 'Pick a reason: expired, spilled, burnt, over-prepared or other' using hint = 'reason_required';
  end if;
  if v_reason = 'other' and v_note is null then
    raise exception 'Add a note saying what happened' using hint = 'note_required';
  end if;
  if v_note is not null and length(v_note) > 200 then
    raise exception 'Keep the note under 200 letters' using hint = 'invalid';
  end if;
  v_qty := round(p_quantity, 3);
  if v_qty is null or v_qty <= 0 then
    raise exception 'Enter a quantity greater than zero (up to 3 decimals)' using hint = 'invalid_quantity';
  end if;
  if v_qty >= 1000000000 then
    raise exception 'That quantity is too large' using hint = 'invalid_quantity';
  end if;
  if not v_product.track_inventory then
    raise exception 'Stock is not tracked for "%". Turn on stock tracking for it first.', v_product.name
      using hint = 'not_tracked';
  end if;

  select quantity into v_before from public.stock_levels where product_id = p_product_id and outlet_id = p_outlet_id;
  v_before := coalesce(v_before, 0);

  insert into public.stock_movements (business_id, outlet_id, product_id, quantity_delta, movement_type,
                                      source_table, reason, note, created_by)
  values (v_product.business_id, p_outlet_id, p_product_id, -v_qty, 'wastage', 'wastage', v_reason, v_note, v_user)
  returning id into v_id;

  perform public.write_audit(v_product.business_id, v_user, 'stock.wastage', 'stock_movements', v_id,
    jsonb_build_object('quantity', v_before),
    jsonb_build_object('quantity', v_before - v_qty, 'wasted', v_qty, 'unit', v_product.unit_code,
                       'reason', v_reason, 'note', v_note, 'product_id', p_product_id, 'product', v_product.name,
                       'outlet_id', p_outlet_id, 'outlet', v_outlet.name));
  return v_id;
end;
$$;

revoke execute on function public.log_wastage(uuid, uuid, numeric, text, text) from public, anon, authenticated;
grant execute on function public.log_wastage(uuid, uuid, numeric, text, text) to authenticated;

-- ── Food cost report ────────────────────────────────────────────────────────
-- For posted bills dated p_from..p_to at one outlet (or every outlet the
-- caller can see): per dish, sizes grouped under the main dish:
--   quantity sold, sales (taxable value, after discounts, before GST),
--   cost per portion = Σ recipe quantity (converted) × ingredient purchase price,
--   total cost, food cost % = cost ÷ sales.
-- A dish with no recipe that is itself a stock item (a bottled drink) is
-- costed at its own purchase price. Dishes with no cost at all are listed
-- with nulls and left out of the food cost %. Prices are today's purchase
-- prices, not the prices on the day of the sale.
-- Also: the value of stock logged as wastage in the period.
-- Needs products.view_cost AND reports.view.

create or replace function public.food_cost_report(p_business_id uuid, p_outlet_id uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_from date := coalesce(p_from, public.ist_today());
  v_to date := coalesce(p_to, coalesce(p_from, public.ist_today()));
  v_dishes jsonb;
  v_totals jsonb;
  v_wastage_paise bigint;
  v_wastage_count integer;
begin
  if p_business_id is null
     or not public.has_perm(p_business_id, 'products.view_cost')
     or not public.has_perm(p_business_id, 'reports.view') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_outlet_id is not null and (
    not exists (select 1 from public.outlets o where o.id = p_outlet_id and o.business_id = p_business_id)
    or not public.can_access_outlet(p_outlet_id)
  ) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_from > v_to then
    raise exception 'The start date is after the end date' using hint = 'invalid_range';
  end if;
  if v_to - v_from > 366 then
    raise exception 'Pick a period of one year or less' using hint = 'range_too_long';
  end if;

  with recipe_cost as (
    select r.product_id as owner_id,
           sum(r.quantity * coalesce(public.recipe_unit_factor(r.unit_code, i.unit_code), 0)
               * coalesce(pc.purchase_price_paise, 0)) as unit_cost,
           bool_or(pc.product_id is null or pc.purchase_price_paise = 0
                   or public.recipe_unit_factor(r.unit_code, i.unit_code) is null) as missing
    from public.recipe_items r
    join public.products i on i.id = r.ingredient_id
    left join public.product_costs pc on pc.product_id = r.ingredient_id
    where r.business_id = p_business_id
    group by r.product_id
  ),
  sold as (
    select l.product_id, sum(l.quantity) as qty, sum(l.taxable_paise) as sales
    from public.sales_invoice_items l
    join public.sales_invoices s on s.id = l.invoice_id
    where s.business_id = p_business_id and s.status = 'posted'
      and s.outlet_id in (select public.report_outlets(p_business_id, p_outlet_id))
      and s.invoice_date between v_from and v_to
      and l.product_id is not null
    group by l.product_id
  ),
  lines as (
    select so.product_id, coalesce(p.variant_of, p.id) as dish_id, p.variant_of is not null as is_size,
           coalesce(p.variant_label, p.name) as label, so.qty, so.sales,
           case
             when own.owner_id is not null then own.unit_cost
             when main.owner_id is not null then main.unit_cost
             when p.track_inventory then pc.purchase_price_paise::numeric
           end as unit_cost,
           case
             when own.owner_id is not null then 'recipe'
             when main.owner_id is not null then 'main_recipe'
             when p.track_inventory and pc.product_id is not null then 'purchase'
           end as cost_source,
           coalesce(own.missing, main.missing, p.track_inventory and pc.purchase_price_paise = 0, false) as missing
    from sold so
    join public.products p on p.id = so.product_id
    left join recipe_cost own on own.owner_id = p.id
    left join recipe_cost main on main.owner_id = p.variant_of
    left join public.product_costs pc on pc.product_id = p.id
    -- Dishes and their sizes (a size taken off the menu keeps its old sales),
    -- or anything with a recipe. Shop items without one are not dishes.
    where p.is_menu_item or p.variant_of is not null or own.owner_id is not null or main.owner_id is not null
  ),
  costed as (
    select l.*, case when l.unit_cost is not null then round(l.qty * l.unit_cost)::bigint end as cost
    from lines l
  ),
  dishes as (
    select c.dish_id, d.name, d.food_type,
           sum(c.qty) as qty,
           sum(c.sales)::bigint as sales,
           sum(c.cost)::bigint as cost,
           sum(c.qty) filter (where c.cost is not null) as costed_qty,
           coalesce(sum(c.sales) filter (where c.cost is not null), 0)::bigint as costed_sales,
           bool_and(c.cost is not null) as fully_costed,
           bool_or(c.missing) as missing,
           coalesce(jsonb_agg(jsonb_build_object(
             'product_id', c.product_id,
             'label', c.label,
             'quantity', trim_scale(c.qty),
             'sales_paise', c.sales,
             'cost_source', c.cost_source,
             'cost_per_portion_paise', round(c.unit_cost)::bigint,
             'cost_paise', c.cost,
             'food_cost_percent', case when c.cost is not null and c.sales > 0 then round(c.cost * 100.0 / c.sales, 1) end,
             'missing_prices', c.missing
           ) order by c.sales desc, c.label) filter (where c.is_size), '[]'::jsonb) as sizes,
           min(c.cost_source) filter (where not c.is_size) as own_source
    from costed c
    join public.products d on d.id = c.dish_id
    group by c.dish_id, d.name, d.food_type
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'product_id', x.dish_id,
           'name', x.name,
           'food_type', x.food_type,
           'quantity', trim_scale(x.qty),
           'sales_paise', x.sales,
           'cost_source', case when x.cost is null then null when jsonb_array_length(x.sizes) > 0 then 'sizes' else x.own_source end,
           'cost_per_portion_paise', case when x.costed_qty > 0 then round(x.cost / x.costed_qty)::bigint end,
           'cost_paise', x.cost,
           'food_cost_percent', case when x.cost is not null and x.costed_sales > 0 then round(x.cost * 100.0 / x.costed_sales, 1) end,
           'partly_costed', x.cost is not null and not x.fully_costed,
           'missing_prices', x.missing,
           'sizes', x.sizes
         ) order by x.sales desc, x.name), '[]'::jsonb),
         jsonb_build_object(
           'dishes', count(*),
           'quantity', coalesce(trim_scale(sum(x.qty)), 0),
           'sales_paise', coalesce(sum(x.sales), 0)::bigint,
           'costed_sales_paise', coalesce(sum(x.costed_sales), 0)::bigint,
           'cost_paise', coalesce(sum(x.cost), 0)::bigint,
           'food_cost_percent', case when coalesce(sum(x.costed_sales), 0) > 0
                                     then round(coalesce(sum(x.cost), 0) * 100.0 / sum(x.costed_sales), 1) end,
           'dishes_without_cost', count(*) filter (where x.cost is null),
           'dishes_missing_prices', count(*) filter (where x.missing)
         )
  into v_dishes, v_totals
  from dishes x;

  select coalesce(sum(round(-m.quantity_delta * coalesce(pc.purchase_price_paise, 0))), 0)::bigint, count(*)::int
  into v_wastage_paise, v_wastage_count
  from public.stock_movements m
  left join public.product_costs pc on pc.product_id = m.product_id
  where m.business_id = p_business_id and m.movement_type = 'wastage'
    and m.outlet_id in (select public.report_outlets(p_business_id, p_outlet_id))
    and public.ist_date(m.created_at) between v_from and v_to;

  return jsonb_build_object(
    'from', v_from,
    'to', v_to,
    'outlet_id', p_outlet_id,
    'dishes', v_dishes,
    'totals', v_totals || jsonb_build_object('wastage_paise', v_wastage_paise, 'wastage_count', v_wastage_count)
  );
end;
$$;

revoke execute on function public.food_cost_report(uuid, uuid, date, date) from public, anon, authenticated;
grant execute on function public.food_cost_report(uuid, uuid, date, date) to authenticated;
