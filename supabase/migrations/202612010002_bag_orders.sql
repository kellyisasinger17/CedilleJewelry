begin;

alter table public.store_orders
  add column bag_items jsonb check (bag_items is null or jsonb_typeof(bag_items) = 'array'),
  add column amount_paid integer,
  add column tax_amount integer,
  add column discount_amount integer,
  add column shipping_amount integer,
  add column fulfillment text not null default 'unfulfilled'
    check (fulfillment in ('unfulfilled','processing','shipped','fulfilled')),
  add column carrier text,
  add column tracking text,
  add column admin_notes text;

create function public.store_reserve_bag(p_id uuid, p_items jsonb)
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
      'description',left(product.description,500),'image',product.images->0->>'key'));
  end loop;
  first_item := snapshots->0;
  insert into public.store_orders (id,sku,product_name,quantity,unit_amount,bag_items)
  values (p_id,first_item->>'sku',first_item->>'name',(first_item->>'quantity')::int,
    (first_item->>'unit_amount')::int,snapshots) returning * into existing;
  return to_jsonb(existing);
end;
$$;

-- A definitive pre-creation failure may release an unattached reservation.
-- Ambiguous network and Stripe server errors must be reconciled first.
create function public.store_release_unattached(p_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  reservation public.store_orders;
  item record;
begin
  update public.store_orders set status = 'expired'
    where id = p_id and status = 'reserved' and stripe_session is null and bag_items is not null
    returning * into reservation;
  if not found then return false; end if;
  for item in select * from jsonb_to_recordset(reservation.bag_items) as i(sku text, quantity integer) order by sku collate "C" loop
    update public.store_products set available = available + item.quantity where sku = item.sku;
  end loop;
  return true;
end;
$$;

create function public.store_manage_order(p_action text, p_id uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  order_row public.store_orders;
  search text := left(trim(coalesce(p_data->>'search','')),200);
  filter text := p_data->>'status';
  next_state text := p_data->>'fulfillment';
  page_offset int := greatest(0,least(100000,coalesce((p_data->>'offset')::int,0)));
begin
  if public.store_admin_access()->>'role' is null then
    raise exception using errcode = '42501', message = 'administrator required';
  end if;
  if p_action = 'list' then
    return (select coalesce(jsonb_agg(to_jsonb(view_rows)),'[]') from (
      select o.id,o.created_at,o.status,o.fulfillment,o.delivery->>'email' as email,
        o.delivery->>'name' as name, o.amount_paid,o.product_name
      from public.store_orders o
      where (nullif(filter,'') is null or o.status = filter or o.fulfillment = filter)
        and (search = '' or strpos(lower(o.id::text),lower(search)) > 0
          or strpos(lower(coalesce(o.delivery->>'email','')),lower(search)) > 0
          or strpos(lower(coalesce(o.delivery->>'name','')),lower(search)) > 0
          or strpos(lower(o.product_name),lower(search)) > 0)
      order by case when p_data->>'sort' = 'oldest' then o.created_at end asc,
        o.created_at desc, o.id
      limit 51 offset page_offset
    ) view_rows);
  end if;
  if p_action = 'update' then
    if next_state is null or next_state not in ('unfulfilled','processing','shipped','fulfilled')
      or length(coalesce(p_data->>'carrier','')) > 100 or length(coalesce(p_data->>'tracking','')) > 200
      or length(coalesce(p_data->>'notes','')) > 5000
      or (next_state = 'shipped' and (nullif(trim(p_data->>'carrier'),'') is null or nullif(trim(p_data->>'tracking'),'') is null)) then
      raise exception using errcode = '22023', message = 'invalid fulfillment details';
    end if;
    update public.store_orders set fulfillment = next_state, carrier = nullif(trim(p_data->>'carrier'),''),
      tracking = nullif(trim(p_data->>'tracking'),''), admin_notes = p_data->>'notes'
    where id = p_id and status = 'paid';
    if not found then raise exception using errcode = 'P0002', message = 'paid order missing'; end if;
  elsif p_action is distinct from 'get' then
    raise exception using errcode = '22023', message = 'invalid order action';
  end if;
  select * into strict order_row from public.store_orders where id = p_id;
  return to_jsonb(order_row) || jsonb_build_object('refunds',
    (select coalesce(jsonb_agg(to_jsonb(r) order by r.event_created desc),'[]')
     from public.store_refunds r where r.order_id = p_id));
end;
$$;

revoke execute on function public.store_reserve_bag(uuid,jsonb), public.store_release_unattached(uuid)
from public, anon, authenticated;
grant execute on function public.store_reserve_bag(uuid,jsonb), public.store_release_unattached(uuid) to service_role;
revoke execute on function public.store_manage_order(text,uuid,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.store_manage_order(text,uuid,jsonb) to authenticated;

create or replace function public.store_record_event(
  p_event text, p_id uuid, p_kind text, p_data jsonb, p_created bigint
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  reservation public.store_orders;
  expected_amount integer;
  item record;
begin
  insert into public.store_events(id) values (p_event) on conflict do nothing;
  if not found then return; end if;
  select * into strict reservation from public.store_orders where id = p_id for update;

  if p_kind = 'refund' then
    if reservation.status <> 'paid' or reservation.payment_intent is distinct from p_data->>'payment_intent'
        or p_data->>'currency' is distinct from 'usd' then
      raise exception 'refund order mismatch';
    end if;
    insert into public.store_refunds (id, order_id, amount, status, event_created)
      values (p_data->>'id', p_id, (p_data->>'amount')::integer, p_data->>'status', p_created)
      on conflict (id) do update set status = excluded.status, event_created = excluded.event_created
      where excluded.event_created >= store_refunds.event_created
        and (store_refunds.status not in ('succeeded', 'failed', 'canceled')
          or (store_refunds.status = 'succeeded' and excluded.status = 'failed'));
    return;
  end if;

  if reservation.stripe_session is not null and reservation.stripe_session <> p_data->>'id' then
    raise exception 'checkout session mismatch';
  end if;
  select coalesce(sum((i->>'unit_amount')::int * (i->>'quantity')::int),reservation.unit_amount * reservation.quantity)
    into expected_amount from jsonb_array_elements(reservation.bag_items) i;
  if p_data->>'currency' is distinct from 'usd'
      or (p_data->>'amount_total')::integer is distinct from expected_amount then
    raise exception 'checkout amount mismatch';
  end if;
  if p_kind = 'paid' then
    if reservation.status = 'expired' or p_data->>'payment_intent' is null then
      raise exception 'invalid paid transition';
    end if;
    update public.store_orders set status = 'paid', stripe_session = p_data->>'id',
      payment_intent = p_data->>'payment_intent', delivery = p_data->'delivery',
      amount_paid = expected_amount, tax_amount = (p_data->>'tax_amount')::int,
      discount_amount = (p_data->>'discount_amount')::int, shipping_amount = (p_data->>'shipping_amount')::int
      where id = p_id and status = 'reserved';
  elsif p_kind = 'expired' and reservation.status = 'reserved' then
    update public.store_orders set status = 'expired', stripe_session = p_data->>'id' where id = p_id;
    if reservation.bag_items is null then
      update public.store_products set available = available + reservation.quantity where sku = reservation.sku;
    else
      for item in select * from jsonb_to_recordset(reservation.bag_items) as i(sku text,quantity integer) order by sku collate "C" loop
        update public.store_products set available = available + item.quantity where sku = item.sku;
      end loop;
    end if;
  end if;
end;
$$;

create or replace function public.store_manage_product(p_action text, p_sku text, p_data jsonb)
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
    raise exception using errcode = '42501', message = 'administrator required';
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
  select coalesce(sum(q.quantity),0) into held from (
    select o.quantity from public.store_orders o
    where o.sku = p_sku and o.status = 'reserved' and o.bag_items is null
    union all
    select (i->>'quantity')::int from public.store_orders o
    cross join lateral jsonb_array_elements(o.bag_items) i
    where o.status = 'reserved' and i->>'sku' = p_sku
  ) q;

  if p_action = 'get' then
    return to_jsonb(product) || jsonb_build_object('reserved',held,
      'sold',(select coalesce(sum(q.quantity),0) from (
        select o.quantity from public.store_orders o where o.sku = p_sku and o.status = 'paid' and o.bag_items is null
        union all
        select (i->>'quantity')::int from public.store_orders o
        cross join lateral jsonb_array_elements(o.bag_items) i where o.status = 'paid' and i->>'sku' = p_sku
      ) q),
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

commit;
