begin;

-- Record only new paid transitions. Historical orders require verified cost records.
create table public.store_order_cost_snapshots (
  order_id uuid not null references public.store_orders(id),
  line_number integer not null check (line_number > 0),
  sku text not null,
  product_name text not null,
  collection text,
  quantity integer not null check (quantity > 0),
  unit_amount integer not null check (unit_amount >= 0),
  recorded_unit_cost integer check (recorded_unit_cost >= 0),
  tax_amount integer,
  discount_amount integer,
  shipping_amount integer,
  amount_paid integer,
  captured_at timestamptz not null default now(),
  primary key (order_id, line_number)
);

alter table public.store_order_cost_snapshots enable row level security;
revoke all on public.store_order_cost_snapshots from public, anon, authenticated, service_role;
create index store_order_cost_snapshots_sku_date
  on public.store_order_cost_snapshots(sku, captured_at);

comment on table public.store_order_cost_snapshots is
  'Legacy unit cost captured at payment. Tax, discount, shipping, and amount_paid are order totals repeated on each line.';

create function public.store_snapshot_paid_order_costs()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.store_order_cost_snapshots (
    order_id, line_number, sku, product_name, collection, quantity, unit_amount,
    recorded_unit_cost, tax_amount, discount_amount, shipping_amount, amount_paid
  )
  select new.id, item.position::integer, item.line->>'sku',
    coalesce(item.line->>'name', item.line->>'product_name', p.name, new.product_name),
    case when item.line ? 'collection' then item.line->>'collection' else p.collection end,
    (item.line->>'quantity')::integer, (item.line->>'unit_amount')::integer,
    cost.amount, new.tax_amount, new.discount_amount, new.shipping_amount, new.amount_paid
  from jsonb_array_elements(coalesce(new.bag_items, jsonb_build_array(jsonb_build_object(
    'sku', new.sku, 'name', new.product_name, 'quantity', new.quantity, 'unit_amount', new.unit_amount
  )))) with ordinality as item(line, position)
  left join public.store_products p on p.sku = item.line->>'sku'
  left join public.store_product_costs cost on cost.sku = item.line->>'sku'
  on conflict (order_id, line_number) do nothing;
  return new;
end;
$$;

revoke all on function public.store_snapshot_paid_order_costs() from public, anon, authenticated, service_role;
create trigger store_snapshot_paid_order_costs
  after update of status on public.store_orders
  for each row when (old.status = 'reserved' and new.status = 'paid')
  execute function public.store_snapshot_paid_order_costs();

commit;
