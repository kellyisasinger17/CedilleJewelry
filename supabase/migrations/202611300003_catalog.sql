begin;

create table public.store_collections (
  slug text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null
);
insert into public.store_collections values ('atelier','The Atelier'), ('botanicals','Botanicals'), ('heirloom','Heirloom');

alter table public.store_products
  add column slug text,
  add column collection text references public.store_collections,
  add column description text not null default '',
  add column specifications text not null default '',
  add column seo_title text not null default '',
  add column seo_description text not null default '',
  add column images jsonb not null default '[]',
  add column one_of_a_kind boolean not null default false,
  add column low_stock integer not null default 0 check (low_stock between 0 and 1000000),
  add column archived boolean not null default false,
  add column revision integer not null default 0;
update public.store_products set slug = sku;
alter table public.store_products alter column slug set not null,
  add unique (slug), add check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 64),
  add check (not archived or not active), add check (not one_of_a_kind or available <= 1);

create table public.store_product_costs (
  sku text primary key references public.store_products,
  amount integer not null check (amount >= 0),
  notes text not null default ''
);
create table public.store_inventory_changes (
  id bigint generated always as identity primary key,
  sku text not null references public.store_products,
  actor uuid not null references auth.users(id),
  delta integer not null,
  reason text not null,
  available_after integer not null,
  created_at timestamptz not null default now()
);
create table public.store_retired_photos (key text primary key);
create index store_inventory_changes_product on public.store_inventory_changes(sku,id desc);
create index store_orders_reserved_product on public.store_orders(sku) where status = 'reserved';

alter table public.store_collections enable row level security;
alter table public.store_product_costs enable row level security;
alter table public.store_inventory_changes enable row level security;
alter table public.store_retired_photos enable row level security;
revoke all on public.store_collections, public.store_product_costs, public.store_inventory_changes, public.store_retired_photos
  from public, anon, authenticated, service_role;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('store-product-images','store-product-images',false,2097152,array['image/jpeg','image/webp','image/png']);

-- A restrictive policy also protects the bucket if another application adds
-- a permissive policy that applies to multiple buckets.
create policy store_product_images_server_only on storage.objects as restrictive
  for all to anon, authenticated using (bucket_id <> 'store-product-images')
  with check (bucket_id <> 'store-product-images');

create function public.store_public_products()
returns table (sku text, slug text, name text, unit_amount integer, in_stock boolean, collection text,
  description text, specifications text, seo_title text, seo_description text, images jsonb)
language sql stable security definer set search_path = ''
as $$
  select p.sku,p.slug,p.name,p.unit_amount,p.available > 0,p.collection,
    p.description,p.specifications,p.seo_title,p.seo_description,p.images
  from public.store_products p where p.active and not p.archived order by p.sku
$$;
revoke execute on function public.store_public_products() from public, anon, authenticated;
grant execute on function public.store_public_products() to service_role;

create function public.store_photo_public(p_key text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists(select 1 from public.store_products p where p.active and not p.archived
    and p.images @> jsonb_build_array(jsonb_build_object('key',p_key)))
$$;
revoke execute on function public.store_photo_public(text) from public, anon, authenticated;
grant execute on function public.store_photo_public(text) to service_role;

create function public.store_retire_photo(p_key text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if public.store_admin_access()->>'role' is null then
    raise exception using errcode = '42501', message = 'administrator MFA required';
  end if;
  if p_key is null or p_key !~ '^[0-9a-f-]{36}\.(webp|jpg|png)$' then
    raise exception using errcode = '22023', message = 'invalid product photo key';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('store-photo:' || p_key,0));
  if exists(select 1 from public.store_products p where p.images @> jsonb_build_array(jsonb_build_object('key',p_key))) then
    return false;
  end if;
  insert into public.store_retired_photos(key) values(p_key) on conflict do nothing;
  return true;
end;
$$;
revoke execute on function public.store_retire_photo(text) from public, anon, authenticated, service_role;
grant execute on function public.store_retire_photo(text) to authenticated;

create function public.store_manage_product(p_action text, p_sku text, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor_role text := public.store_admin_access()->>'role';
  product public.store_products;
  held integer;
  delta integer;
  photo jsonb;
  next_sku text := p_data->>'sku';
  next_slug text := p_data->>'slug';
  amount integer;
  unique_piece boolean;
begin
  if actor_role is null then
    raise exception using errcode = '42501', message = 'administrator MFA required';
  end if;
  if p_action = 'list' then
    return jsonb_build_object(
      'collections',(select coalesce(jsonb_agg(to_jsonb(c) order by c.name),'[]') from public.store_collections c),
      'products',(select coalesce(jsonb_agg(to_jsonb(p) - 'images' - 'description' - 'specifications' order by p.name),'[]')
        from public.store_products p));
  end if;
  if p_action = 'create' then
    if next_sku is null or next_sku !~ '^[a-z0-9-]{1,40}$' or next_slug is null
      or not coalesce(length(trim(p_data->>'name')) between 1 and 180,false) then
      raise exception using errcode = '22023', message = 'invalid product identity';
    end if;
    insert into public.store_products(sku,slug,name,unit_amount)
      values(next_sku,next_slug,trim(p_data->>'name'),(p_data->>'unit_amount')::integer);
    return jsonb_build_object('sku',next_sku);
  end if;
  select * into product from public.store_products where sku = p_sku for update;
  if not found then raise exception using errcode = 'P0002', message = 'product missing'; end if;
  select coalesce(sum(o.quantity),0) into held from public.store_orders o
    where o.sku = p_sku and o.status = 'reserved';

  if p_action = 'get' then
    return to_jsonb(product) || jsonb_build_object('reserved',held,
      'history',(select coalesce(jsonb_agg(to_jsonb(h) order by h.id desc),'[]')
        from (select * from public.store_inventory_changes where sku = p_sku order by id desc limit 50) h),
      'cost',case when actor_role = 'owner' then
        (select to_jsonb(c) from public.store_product_costs c where c.sku = p_sku) end);
  end if;
  if p_action = 'duplicate' then
    if next_sku is null or next_sku !~ '^[a-z0-9-]{1,40}$' or next_slug is null
      or not coalesce(length(trim(p_data->>'name')) between 1 and 180,false) then
      raise exception using errcode = '22023', message = 'invalid product identity';
    end if;
    insert into public.store_products(sku,slug,name,unit_amount,collection,description,specifications,images,one_of_a_kind,low_stock)
      values(next_sku,next_slug,trim(p_data->>'name'),product.unit_amount,product.collection,product.description,
        product.specifications,product.images,product.one_of_a_kind,product.low_stock);
    return jsonb_build_object('sku',next_sku);
  end if;
  if p_action = 'adjust' then
    delta := (p_data->>'delta')::integer;
    if delta is null or delta = 0 or delta not between -1000000 and 1000000
      or product.available + delta not between 0 and 1000000
      or (product.one_of_a_kind and product.available + delta + held > 1)
      or not coalesce(length(trim(p_data->>'reason')) between 1 and 500,false) then
      raise exception using errcode = '22023', message = 'invalid inventory adjustment';
    end if;
    update public.store_products set available = available + delta where sku = p_sku returning * into product;
    insert into public.store_inventory_changes(sku,actor,delta,reason,available_after)
      values(p_sku,auth.uid(),delta,trim(p_data->>'reason'),product.available);
    return jsonb_build_object('sku',p_sku);
  end if;
  if (p_data->>'revision')::integer is distinct from product.revision then
    raise exception using errcode = '40001', message = 'product changed';
  end if;
  if p_action in ('publish','unpublish','archive') then
    if p_action = 'publish' and (product.archived or trim(product.description) = '' or jsonb_array_length(product.images) = 0) then
      raise exception using errcode = '22023', message = 'publication requires a description and photo';
    end if;
    update public.store_products set active = (p_action = 'publish'),
      archived = archived or p_action = 'archive', revision = revision + 1 where sku = p_sku;
  elsif p_action = 'save' then
    unique_piece := coalesce((p_data->>'one_of_a_kind')::boolean,false);
    if (unique_piece and product.available + held > 1)
      or not coalesce(length(trim(p_data->>'name')) between 1 and 180,false)
      or length(coalesce(p_data->>'description','')) > 12000
      or length(coalesce(p_data->>'specifications','')) > 6000
      or length(coalesce(p_data->>'seo_title','')) > 180
      or length(coalesce(p_data->>'seo_description','')) > 400
      or jsonb_typeof(p_data->'images') is distinct from 'array'
      or jsonb_array_length(p_data->'images') > 12
      or (product.active and (trim(coalesce(p_data->>'description','')) = '' or jsonb_array_length(p_data->'images') = 0)) then
      raise exception using errcode = '22023', message = 'invalid product details';
    end if;
    for photo in select value from jsonb_array_elements(p_data->'images') order by value->>'key' loop
      if coalesce(photo->>'key' ~ '^[0-9a-f-]{36}\.(webp|jpg|png)$',false) then
        perform pg_advisory_xact_lock(hashtextextended('store-photo:' || (photo->>'key'),0));
        if exists (select 1 from public.store_retired_photos r where r.key = photo->>'key') then
          raise exception using errcode = '22023', message = 'photo was removed';
        end if;
      end if;
      if not coalesce(length(trim(photo->>'alt')) between 1 and 250,false)
        or not (
          coalesce(photo->>'key' ~ '^[0-9a-f-]{36}\.(webp|jpg|png)$',false) and exists (
            select 1 from storage.objects o where o.bucket_id = 'store-product-images' and o.name = photo->>'key'
          ) or exists (
            select 1 from jsonb_array_elements(product.images) i
            where i->>'key' like '/assets/%' and i->>'key' = photo->>'key'
          )
        ) then raise exception using errcode = '22023', message = 'invalid product photo'; end if;
    end loop;
    update public.store_products set
      name = trim(p_data->>'name'), collection = nullif(p_data->>'collection',''),
      unit_amount = (p_data->>'unit_amount')::integer, description = coalesce(p_data->>'description',''),
      specifications = coalesce(p_data->>'specifications',''), seo_title = coalesce(p_data->>'seo_title',''),
      seo_description = coalesce(p_data->>'seo_description',''), one_of_a_kind = unique_piece,
      low_stock = (p_data->>'low_stock')::integer,
      images = (select coalesce(jsonb_agg(jsonb_build_object('key',i->>'key','alt',i->>'alt') order by ord),'[]')
        from jsonb_array_elements(p_data->'images') with ordinality as photos(i,ord)),
      revision = revision + 1 where sku = p_sku;
    if p_data ? 'cost' then
      if actor_role <> 'owner' then raise exception using errcode = '42501', message = 'owner required'; end if;
      amount := nullif(p_data->'cost'->>'amount','')::integer;
      if amount is null then
        delete from public.store_product_costs where sku = p_sku;
      else
        insert into public.store_product_costs(sku,amount,notes)
          values(p_sku,amount,left(coalesce(p_data->'cost'->>'notes',''),3000))
          on conflict (sku) do update set amount = excluded.amount,notes = excluded.notes;
      end if;
    end if;
  else
    raise exception using errcode = '22023', message = 'unknown action';
  end if;
  return jsonb_build_object('sku',p_sku);
end;
$$;

revoke execute on function public.store_manage_product(text,text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.store_manage_product(text,text,jsonb) to authenticated;
commit;
