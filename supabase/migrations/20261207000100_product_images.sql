-- ════════════════════════════════════════════════════════════════════════════
-- Sethly · 14 · Product photos
-- ════════════════════════════════════════════════════════════════════════════
-- One photo per product, shown on the product form, the product and inventory
-- lists and the POS tiles. The browser shrinks the photo and uploads it
-- straight to storage; the product row keeps only the object path.
--
-- The bucket is public-read, like `logos`: catalog photos are not sensitive,
-- object paths carry a random suffix, and public URLs let phones cache the
-- photos for billing. Only people who may edit products can upload or remove.
-- Object path: product-images/{business_id}/products/{file}

alter table public.products
  add column image_path text;

alter table public.products
  add constraint products_image_path_scoped check (
    image_path is null
    or (
      image_path like business_id::text || '/products/%'
      and length(image_path) <= 300
      and position('..' in image_path) = 0
    )
  );

-- ── Storage ─────────────────────────────────────────────────────────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('product-images', 'product-images', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Anyone can view a photo through its public URL. Listing objects through the
-- API stays limited to members of the business.
create policy ekdum_product_images_select on storage.objects for select to authenticated
  using (bucket_id = 'product-images' and public.is_member(public.storage_business_id(name)));

create policy ekdum_product_images_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and public.has_perm(public.storage_business_id(name), 'products.manage'));

create policy ekdum_product_images_update on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and public.has_perm(public.storage_business_id(name), 'products.manage'))
  with check (bucket_id = 'product-images' and public.has_perm(public.storage_business_id(name), 'products.manage'));

create policy ekdum_product_images_delete on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and public.has_perm(public.storage_business_id(name), 'products.manage'));
