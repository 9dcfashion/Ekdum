-- ════════════════════════════════════════════════════════════════════════════
-- Sethly · 15 · Automatic SKU and barcode
-- ════════════════════════════════════════════════════════════════════════════
-- When a product is saved without a SKU or barcode, the database creates one,
-- whatever screen added it (product form, CSV import, onboarding, purchases):
--
--   SKU      P0001, P0002, … counted per business. Codes already taken (for
--            example typed in by hand) are skipped.
--   Barcode  EAN-13 in the GS1 in-store range "20": 20 + 10-digit number +
--            check digit (e.g. 2000000000015). Any scanner reads it, and it
--            never clashes with a manufacturer's barcode.
--
-- Leaving the field blank when editing keeps the code the product already has.
-- At the end, products saved before this change get codes too.

-- Last number handed out, per business. Only the trigger below touches it.
create table public.product_code_counters (
  business_id   uuid primary key references public.businesses (id) on delete cascade,
  last_sku      bigint not null default 0 check (last_sku >= 0),
  last_barcode  bigint not null default 0 check (last_barcode >= 0)
);

alter table public.product_code_counters enable row level security;
-- No policies: signed-in users never read or write it directly.
revoke all on public.product_code_counters from public, anon, authenticated;
grant all on public.product_code_counters to service_role;

-- EAN-13 check digit of 12 digits: weights 1, 3, 1, 3, … from the left.
create or replace function public.ean13_check_digit(p_digits text)
returns integer
language sql
immutable
strict
set search_path = public, pg_temp
as $$
  select (10 - sum(substr(p_digits, i, 1)::int * case when i % 2 = 0 then 3 else 1 end)::int % 10) % 10
  from generate_series(1, 12) as i
$$;

revoke execute on function public.ean13_check_digit(text) from public, anon;
grant execute on function public.ean13_check_digit(text) to authenticated, service_role;

create or replace function public.assign_product_codes()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_n    bigint;
  v_code text;
begin
  if tg_op = 'UPDATE' then
    -- Blank on edit keeps the current code.
    new.sku := coalesce(new.sku, old.sku);
    new.barcode := coalesce(new.barcode, old.barcode);
  end if;
  if new.sku is not null and new.barcode is not null then
    return new;
  end if;

  insert into public.product_code_counters (business_id) values (new.business_id)
  on conflict (business_id) do nothing;

  if new.sku is null then
    loop
      update public.product_code_counters set last_sku = last_sku + 1
      where business_id = new.business_id
      returning last_sku into v_n;
      -- lpad would cut longer numbers short, so pad only up to 4 digits.
      v_code := 'P' || lpad(v_n::text, greatest(4, length(v_n::text)), '0');
      exit when not exists (select 1 from public.products p where p.business_id = new.business_id and p.sku = v_code);
    end loop;
    new.sku := v_code;
  end if;

  if new.barcode is null then
    loop
      update public.product_code_counters set last_barcode = last_barcode + 1
      where business_id = new.business_id
      returning last_barcode into v_n;
      if v_n > 9999999999 then
        raise exception 'No automatic barcodes left for this business. Enter the barcode by hand.';
      end if;
      v_code := '20' || lpad(v_n::text, 10, '0');
      v_code := v_code || public.ean13_check_digit(v_code)::text;
      exit when not exists (select 1 from public.products p where p.business_id = new.business_id and p.barcode = v_code);
    end loop;
    new.barcode := v_code;
  end if;

  return new;
end;
$$;

-- Trigger functions never need to be called directly.
revoke execute on function public.assign_product_codes() from public, anon, authenticated;

create trigger products_assign_codes before insert or update of sku, barcode on public.products
  for each row execute function public.assign_product_codes();

-- ── Existing products ───────────────────────────────────────────────────────
-- Give codes to products saved without them, oldest first, so numbers follow
-- the order they were added. Products that already have codes are untouched.
do $$
declare
  r record;
begin
  for r in
    select id from public.products
    where sku is null or barcode is null
    order by business_id, created_at, id
  loop
    update public.products set sku = sku, barcode = barcode where id = r.id;
  end loop;
end;
$$;
