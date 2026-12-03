begin;

create function public.store_checkout_catalog()
returns table (sku text, name text, unit_amount integer, available integer, images jsonb, reserved boolean)
language sql stable security definer set search_path = ''
as $$
  select p.sku,p.name,p.unit_amount,p.available,p.images,
    p.available=0 and exists (
      select 1 from public.store_orders o
      where o.status='reserved' and (
        (o.bag_items is null and o.sku=p.sku) or
        o.bag_items @> jsonb_build_array(jsonb_build_object('sku',p.sku))
      )
    )
  from public.store_products p where p.active and not p.archived
$$;
revoke execute on function public.store_checkout_catalog() from public, anon, authenticated, service_role;
grant execute on function public.store_checkout_catalog() to service_role;
create or replace function public.store_reserve_bag(p_id uuid, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  item record;
  product public.store_products;
  existing public.store_orders;
  snapshots jsonb := '[]';
  first_item jsonb;
begin
  if p_id is null or jsonb_typeof(p_items) is distinct from 'array'
      or jsonb_array_length(p_items) not between 1 and 10 then
    raise exception using errcode = '22023', message = 'invalid bag';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  select * into existing from public.store_orders where id = p_id;
  if found then
    if existing.status <> 'reserved' or existing.bag_items is null
      or existing.created_at < now() - interval '32 minutes'
      or (select jsonb_agg(jsonb_build_object('sku', i->>'sku', 'quantity', i->'quantity', 'expected', i->'unit_amount') order by (i->>'sku') collate "C")
          from jsonb_array_elements(existing.bag_items) i) is distinct from p_items then
      raise exception using errcode = '22023', message = 'checkout attempt cannot be reused';
    end if;
    if exists (
      select 1 from jsonb_array_elements(existing.bag_items) i
      where not exists(select 1 from public.store_products p
        where p.sku=i->>'sku' and p.active and not p.archived)
    ) then
      raise exception using errcode='P0002', message='product no longer published';
    end if;
    return to_jsonb(existing);
  end if;
  if (select count(distinct i->>'sku') from jsonb_array_elements(p_items) i) <> jsonb_array_length(p_items) then
    raise exception using errcode = '22023', message = 'invalid or duplicate product';
  end if;
  for item in select * from jsonb_to_recordset(p_items) as i(sku text, quantity integer, expected integer) order by sku collate "C" loop
    if item.quantity is null or item.quantity not between 1 and 5 or item.expected is null then
      raise exception using errcode = '22023', message = 'invalid bag item';
    end if;
    update public.store_products set available = available - item.quantity
      where sku = item.sku and active and not archived and available >= item.quantity and unit_amount = item.expected
      returning * into product;
    if not found then raise exception using errcode = 'P0002', message = 'product pricing or availability changed'; end if;
    snapshots := snapshots || jsonb_build_array(jsonb_build_object(
      'sku',product.sku,'name',product.name,'quantity',item.quantity,'unit_amount',product.unit_amount,
      'collection',product.collection,'specifications',product.specifications,'description',left(product.description,500),'image',product.images->0->>'key'));
  end loop;
  first_item := snapshots->0;
  insert into public.store_orders (id,sku,product_name,quantity,unit_amount,bag_items)
  values (p_id,first_item->>'sku',first_item->>'name',(first_item->>'quantity')::int,
    (first_item->>'unit_amount')::int,snapshots) returning * into existing;
  return to_jsonb(existing);
end;
$$;

commit;
