begin;

create table public.store_expenses (
  id uuid primary key,
  expense_date date not null,
  vendor text not null check (length(trim(vendor)) between 1 and 200),
  description text not null check (length(trim(description)) between 1 and 1000),
  category text not null check (category in ('CAD and design','Manufacturing','Gemstones','Packaging','Shipping','Marketing','Software','Photography','Professional services','Insurance','Office supplies','Registration','Other')),
  treatment text not null check (treatment in ('inventory','product_cost','development','operating')),
  amount integer not null check (amount > 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  payment_method text not null check (length(trim(payment_method)) between 1 and 100),
  sku text references public.store_products(sku),
  included_in_cost boolean not null default false,
  notes text not null default '' check (length(notes) <= 4000),
  actor uuid not null,
  created_at timestamptz not null default now(),
  check (treatment <> 'operating' or not included_in_cost)
);
alter table public.store_expenses enable row level security;
revoke all on public.store_expenses from public, anon, authenticated, service_role;
create index store_expenses_date on public.store_expenses(expense_date desc, id);
create index store_order_history_payment_date on public.store_order_history(order_id, occurred_at)
  where event = 'Payment confirmed';
create index store_refunds_financial_date on public.store_refunds(event_created)
  where status = 'succeeded';

create function public.store_financial_report(p_start date, p_end date)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  start_at timestamptz := p_start::timestamp at time zone 'America/New_York';
  end_at timestamptz := (p_end + 1)::timestamp at time zone 'America/New_York';
begin
  if public.store_admin_access()->>'role' is distinct from 'owner' then
    raise exception using errcode = '42501', message = 'Owner access is required';
  end if;
  if p_start > p_end or not coalesce(isfinite(p_start),true) or not coalesce(isfinite(p_end),true) then
    raise exception using errcode = '22023', message = 'Invalid report dates';
  end if;

  return (
    with paid as (
      select o.id, o.sku, o.product_name, o.quantity, o.unit_amount, o.bag_items,
        o.amount_paid, o.tax_amount, o.discount_amount, o.shipping_amount,
        (h.paid_at at time zone 'America/New_York')::date as sale_day
      from public.store_orders o
      left join lateral (
        select min(occurred_at) as paid_at from public.store_order_history
        where order_id = o.id and event = 'Payment confirmed'
      ) h on true
      where o.status = 'paid'
        and (start_at is null or h.paid_at >= start_at)
        and (end_at is null or h.paid_at < end_at)
    ), lines as (
      select p.id, p.sale_day, i.line->>'sku' as sku, i.line->>'name' as name,
        i.line->>'collection' as collection, (i.line->>'quantity')::integer as quantity,
        (i.line->>'unit_amount')::bigint as unit_amount,
        s.recorded_unit_cost
      from paid p
      cross join lateral jsonb_array_elements(coalesce(p.bag_items,jsonb_build_array(jsonb_build_object(
        'sku',p.sku,'name',p.product_name,'quantity',p.quantity,'unit_amount',p.unit_amount
      )))) with ordinality as i(line, position)
      left join public.store_order_cost_snapshots s on s.order_id=p.id and s.line_number=i.position
    ), products as (
      select sku, max(name) as name, collection, sum(quantity) as units,
        sum(unit_amount * quantity) as listed_sales,
        case when count(recorded_unit_cost) = count(*) then sum(recorded_unit_cost::bigint * quantity) end as cost
      from lines group by sku, collection
    ), days as (
      select sale_day, sum(quantity) as units, sum(unit_amount * quantity) as listed_sales
      from lines where sale_day is not null group by sale_day
    ), refunds as (
      select coalesce(sum(r.amount),0) as amount from public.store_refunds r
      where r.status = 'succeeded'
        and (start_at is null or r.event_created >= extract(epoch from start_at))
        and (end_at is null or r.event_created < extract(epoch from end_at))
    ), sales as (
      select count(*) as orders, count(*) filter (where sale_day is null) as undated_orders,
        case when count(amount_paid)=count(*) then coalesce(sum(amount_paid),0) end as payments,
        case when count(tax_amount)=count(*) then coalesce(sum(tax_amount),0) end as tax,
        case when count(discount_amount)=count(*) then coalesce(sum(discount_amount),0) end as discounts,
        case when count(shipping_amount)=count(*) then coalesce(sum(shipping_amount),0) end as shipping
      from paid
    ), costs as (
      select coalesce(sum(quantity),0) as units,
        case when count(recorded_unit_cost)=count(*) then coalesce(sum(recorded_unit_cost::bigint*quantity),0) end as cost
      from lines
    ), operating as (
      select coalesce(sum(amount) filter (where currency='USD'),0) as usd,
        count(*) filter (where currency <> 'USD') as other_currency
      from public.store_expenses where treatment='operating'
        and (p_start is null or expense_date >= p_start) and (p_end is null or expense_date <= p_end)
    )
    select jsonb_build_object(
      'orders',orders,'undated_orders',undated_orders,'payments',payments,'tax',tax,
      'discounts',discounts,'shipping',shipping,'refunds',refunds.amount,'units',costs.units,
      'gross_merchandise',payments-tax-shipping+discounts,
      'merchandise_before_refunds',payments-tax-shipping,
      'net_merchandise',case when refunds.amount=0 then payments-tax-shipping end,
      'gross_profit',case when refunds.amount=0 then payments-tax-shipping-costs.cost end,
      'cost',costs.cost,'operating_usd',operating.usd,'operating_other_currency',operating.other_currency,
      'products',(select coalesce(jsonb_agg(to_jsonb(products) order by sku,collection),'[]') from products),
      'days',(select coalesce(jsonb_agg(to_jsonb(days) order by sale_day),'[]') from days)
    ) from sales cross join costs cross join refunds cross join operating
  );
end;
$$;

create function public.store_manage_expense(p_action text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare expense public.store_expenses;
begin
  if public.store_admin_access()->>'role' is distinct from 'owner' then
    raise exception using errcode = '42501', message = 'Owner access is required';
  end if;
  if p_action = 'list' then
    return (select coalesce(jsonb_agg(to_jsonb(e) order by expense_date desc,id),'[]')
      from (select id,expense_date,vendor,description,category,treatment,amount,currency,
        payment_method,sku,included_in_cost,notes from public.store_expenses
        order by expense_date desc,id limit 200) e);
  elsif p_action = 'add' then
    insert into public.store_expenses(id,expense_date,vendor,description,category,treatment,
      amount,currency,payment_method,sku,included_in_cost,notes,actor)
    values((p_data->>'id')::uuid,(p_data->>'expense_date')::date,trim(p_data->>'vendor'),
      trim(p_data->>'description'),p_data->>'category',p_data->>'treatment',(p_data->>'amount')::int,
      upper(p_data->>'currency'),trim(p_data->>'payment_method'),nullif(trim(p_data->>'sku'),''),
      coalesce((p_data->>'included_in_cost')::boolean,false),coalesce(p_data->>'notes',''),auth.uid())
    on conflict (id) do nothing
    returning * into expense;
    return jsonb_build_object('saved',found);
  end if;
  raise exception using errcode = '22023', message = 'Invalid expense action';
end;
$$;

revoke all on function public.store_financial_report(date,date), public.store_manage_expense(text,jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.store_financial_report(date,date), public.store_manage_expense(text,jsonb)
  to authenticated;

commit;
