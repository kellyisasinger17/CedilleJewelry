begin;

-- Management estimate using recorded unit costs. No inventory or ledger writes.
create function public.store_inventory_valuation()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if public.store_admin_access()->>'role' is distinct from 'owner' then
    raise exception using errcode = '42501', message = 'Owner access is required';
  end if;

  return (
    with reservations as (
      select o.sku, o.quantity
      from public.store_orders o
      where o.status = 'reserved' and o.bag_items is null
      union all
      select line.sku, line.quantity
      from public.store_orders o
      cross join lateral jsonb_to_recordset(o.bag_items) as line(sku text, quantity integer)
      where o.status = 'reserved'
    ), held as (
      select sku, sum(quantity) as units from reservations group by sku
    ), stock as (
      select p.sku, p.name, coalesce(col.name, p.collection) as collection,
        p.available, coalesce(h.units, 0) as reserved,
        p.available + coalesce(h.units, 0) as physical,
        c.amount as unit_cost, p.unit_amount
      from public.store_products p
      left join held h on h.sku = p.sku
      left join public.store_collections col on col.slug = p.collection
      left join public.store_product_costs c on c.sku = p.sku
      where p.available > 0 or h.units > 0
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'sku', sku, 'name', name, 'collection', collection,
      'available', available, 'reserved', reserved, 'physical', physical,
      'unit_cost', unit_cost, 'stock_cost', unit_cost * physical,
      'potential_retail', unit_amount * physical
    ) order by name, sku), '[]'::jsonb)
    from stock
  );
end;
$$;

revoke all on function public.store_inventory_valuation() from public, anon, authenticated, service_role;
grant execute on function public.store_inventory_valuation() to authenticated;

commit;
