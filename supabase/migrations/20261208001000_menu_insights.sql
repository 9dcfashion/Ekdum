-- ════════════════════════════════════════════════════════════════════════════
-- Sethly · 25 · Menu insights: what's selling, and what isn't
-- ════════════════════════════════════════════════════════════════════════════
-- Menu engineering for cafés (contract: docs/RESTAURANTS.md, W2-INSIGHTS).
--
--   * menu_insights() looks at posted (not cancelled) bills in a period and,
--     for every dish sold, works out how often it sells (portions per day) and
--     how much it keeps (margin % after the cost of making it).
--   * Sizes are grouped under their main dish (products.variant_of).
--   * Only bill lines with a product count. Paid add-ons ("+ Extra shot"),
--     the service charge, free dishes / rewards ("… (complimentary)") and items
--     typed in by staff are manual lines with no product, so they are left out.
--     A dish line that was discounted to ₹0 was given away: it is left out too.
--   * Cost per portion: the dish's recipe (or, for a size without one, the main
--     dish's recipe) priced at today's ingredient purchase prices, exactly like
--     food_cost_report() in 20261208000900_recipes.sql; else the dish's own
--     purchase price (a bottled drink); else unknown. A recipe whose
--     ingredients have no purchase price at all counts as unknown, not ₹0.
--   * Margin % = (average price before GST − cost per portion) ÷ average price.
--     Costs need products.view_cost: without it every cost and margin is null.
--   * Each dish is compared with the menu's averages:
--       popular     = sold per day ≥ the average of the dishes sold
--       high margin = margin ≥ the average margin of dishes with a known margin
--     star (both), profitable_slow (high margin, sells little),
--     popular_low_profit (sells a lot, low margin), neither,
--     unknown (no margin: no cost yet, or the caller cannot see costs).
--   * Days in the period start at the first bill these outlets ever made (a new
--     café is not penalised for days before it opened) and stop today.
--   * Needs reports.view, plus access to the outlet when one is given.

create or replace function public.menu_insights(p_business_id uuid, p_outlet_id uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_today date := public.ist_today();
  v_to date := coalesce(p_to, public.ist_today());
  v_from date := coalesce(p_from, coalesce(p_to, public.ist_today()) - 29);
  v_first date;
  v_days integer;
  v_cost boolean;
  v_dishes jsonb;
  v_totals jsonb;
  v_averages jsonb;
  v_groups jsonb;
begin
  if p_business_id is null or not public.has_perm(p_business_id, 'reports.view') then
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

  v_cost := public.has_perm(p_business_id, 'products.view_cost');

  -- Days the outlets were selling in the period: from the first bill they ever
  -- made (or the start of the period, if later) up to today (or its end).
  select min(s.invoice_date) into v_first
  from public.sales_invoices s
  where s.business_id = p_business_id and s.status = 'posted'
    and s.outlet_id in (select public.report_outlets(p_business_id, p_outlet_id));
  v_days := greatest(least(v_to, v_today) - greatest(v_from, coalesce(v_first, v_from)) + 1, 1);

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
      and l.taxable_paise > 0
    group by l.product_id
  ),
  lines as (
    select so.product_id, coalesce(p.variant_of, p.id) as dish_id, p.variant_of is not null as is_size,
           coalesce(p.variant_label, p.name) as label, so.qty, so.sales,
           coalesce(own.unit_cost, main.unit_cost) as recipe_cost,
           coalesce(own.missing, main.missing, false) as recipe_missing,
           own.owner_id is not null or main.owner_id is not null as has_recipe,
           pc.purchase_price_paise as own_price
    from sold so
    join public.products p on p.id = so.product_id
    left join recipe_cost own on own.owner_id = p.id
    left join recipe_cost main on main.owner_id = p.variant_of
    left join public.product_costs pc on pc.product_id = p.id
    -- Dishes and their sizes (a size taken off the menu keeps its old sales),
    -- or anything with a recipe. Shop items are not dishes.
    where p.is_menu_item or p.variant_of is not null or own.owner_id is not null or main.owner_id is not null
  ),
  costed as (
    select l.*,
           case
             when not v_cost then null
             when l.recipe_cost > 0 then 'recipe'
             when l.own_price > 0 then 'purchase'
           end as cost_source,
           case
             when not v_cost then null
             when l.recipe_cost > 0 then l.recipe_cost
             when l.own_price > 0 then l.own_price::numeric
           end as unit_cost
    from lines l
  ),
  dishes as (
    select c.dish_id, d.name, d.food_type,
           sum(c.qty) as qty,
           sum(c.sales) as sales,
           sum(c.qty) filter (where c.unit_cost is not null) as costed_qty,
           sum(c.sales) filter (where c.unit_cost is not null) as costed_sales,
           sum(c.qty * c.unit_cost) filter (where c.unit_cost is not null) as cost,
           bool_and(c.unit_cost is not null) as fully_costed,
           bool_or(c.cost_source = 'recipe' and c.recipe_missing) as missing,
           bool_or(c.has_recipe) as has_recipe,
           case when count(distinct c.cost_source) > 1 then 'mixed' else min(c.cost_source) end as cost_source,
           coalesce(jsonb_agg(jsonb_build_object(
             'product_id', c.product_id,
             'label', c.label,
             'quantity', trim_scale(c.qty),
             'sales_paise', c.sales::bigint,
             'avg_price_paise', round(c.sales / c.qty)::bigint,
             'cost_per_portion_paise', round(c.unit_cost)::bigint,
             'margin_percent', case when c.unit_cost is not null
                                    then round((c.sales - c.qty * c.unit_cost) * 100.0 / c.sales, 1) end
           ) order by c.sales desc, c.label) filter (where c.is_size), '[]'::jsonb) as sizes
    from costed c
    join public.products d on d.id = c.dish_id
    group by c.dish_id, d.name, d.food_type
  ),
  measured as (
    select x.*,
           case when x.costed_sales > 0 then (x.costed_sales - x.cost) * 100.0 / x.costed_sales end as margin
    from dishes x
  ),
  compared as (
    select m.*,
           m.qty >= avg(m.qty) over () as popular,
           case when m.margin is not null then m.margin >= avg(m.margin) over () end as high_margin
    from measured m
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'product_id', c.dish_id,
           'name', c.name,
           'food_type', c.food_type,
           'quantity', trim_scale(c.qty),
           'per_day', round(c.qty / v_days, 2),
           'sales_paise', c.sales::bigint,
           'avg_price_paise', round(c.sales / c.qty)::bigint,
           'cost_per_portion_paise', case when c.costed_qty > 0 then round(c.cost / c.costed_qty)::bigint end,
           'cost_source', c.cost_source,
           'margin_percent', round(c.margin, 1),
           'partly_costed', coalesce(c.cost is not null and not c.fully_costed, false),
           'missing_prices', coalesce(c.missing, false),
           -- A recipe exists (its own, or the main dish's for a size), priced or not:
           -- tells "add a recipe" apart from "add prices for what goes in".
           'has_recipe', c.has_recipe,
           'popular', c.popular,
           'high_margin', c.high_margin,
           'class', case
                      when c.margin is null then 'unknown'
                      when c.popular and c.high_margin then 'star'
                      when c.high_margin then 'profitable_slow'
                      when c.popular then 'popular_low_profit'
                      else 'neither'
                    end,
           'sizes', c.sizes
         ) order by c.sales desc, c.name), '[]'::jsonb),
         jsonb_build_object(
           'dishes', count(*),
           'quantity', coalesce(trim_scale(sum(c.qty)), 0),
           'per_day', coalesce(round(sum(c.qty) / v_days, 2), 0),
           'sales_paise', coalesce(sum(c.sales), 0)::bigint,
           'costed_sales_paise', case when v_cost then coalesce(sum(c.costed_sales), 0)::bigint end,
           'cost_paise', case when v_cost then coalesce(round(sum(c.cost)), 0)::bigint end,
           'margin_percent', case when coalesce(sum(c.costed_sales), 0) > 0
                                  then round((sum(c.costed_sales) - sum(c.cost)) * 100.0 / sum(c.costed_sales), 1) end,
           'dishes_with_cost', count(*) filter (where c.margin is not null),
           'dishes_without_cost', count(*) filter (where c.margin is null),
           'dishes_missing_prices', count(*) filter (where c.missing)
         ),
         jsonb_build_object(
           'per_day', round(avg(c.qty) / v_days, 2),
           'margin_percent', round(avg(c.margin), 1)
         ),
         jsonb_build_object(
           'star', count(*) filter (where c.margin is not null and c.popular and c.high_margin),
           'profitable_slow', count(*) filter (where c.margin is not null and not c.popular and c.high_margin),
           'popular_low_profit', count(*) filter (where c.margin is not null and c.popular and not c.high_margin),
           'neither', count(*) filter (where c.margin is not null and not c.popular and not c.high_margin),
           'unknown', count(*) filter (where c.margin is null)
         )
  into v_dishes, v_totals, v_averages, v_groups
  from compared c;

  return jsonb_build_object(
    'from', v_from,
    'to', v_to,
    'outlet_id', p_outlet_id,
    'days', v_days,
    'can_view_cost', v_cost,
    'dishes', v_dishes,
    'totals', v_totals,
    'averages', v_averages,
    'groups', v_groups
  );
end;
$$;

revoke execute on function public.menu_insights(uuid, uuid, date, date) from public, anon, authenticated;
grant execute on function public.menu_insights(uuid, uuid, date, date) to authenticated;
