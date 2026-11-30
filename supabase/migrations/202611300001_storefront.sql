begin;

create table public.store_products (
  sku text primary key,
  name text not null,
  unit_amount integer not null check (unit_amount between 50 and 1000000),
  available integer not null default 0 check (available >= 0),
  active boolean not null default false
);

insert into public.store_products (sku, name, unit_amount) values
  ('majora', 'MAJORA Snapdragon Drop Earrings', 28500),
  ('wisteria', 'WISTERIA Vine Stud Earrings', 32000),
  ('olea', 'OLEA Olive Branch Stud Earrings', 32000),
  ('fortuna', 'FORTUNA Four-Leaf Clover Earrings', 25000),
  ('peridotstuds', 'Natural Peridot Stud Earrings | 10K Yellow Gold', 79500);

create table public.store_orders (
  id uuid primary key,
  sku text not null references public.store_products,
  product_name text not null,
  quantity integer not null check (quantity between 1 and 5),
  unit_amount integer not null,
  status text not null default 'reserved' check (status in ('reserved', 'paid', 'expired')),
  created_at timestamptz not null default now(),
  stripe_session text unique,
  payment_intent text unique,
  delivery jsonb
);

create table public.store_events (
  id text primary key,
  received_at timestamptz not null default now()
);

create table public.store_refunds (
  id text primary key,
  order_id uuid not null references public.store_orders,
  amount integer not null check (amount > 0),
  status text not null,
  event_created bigint not null
);

alter table public.store_products enable row level security;
alter table public.store_orders enable row level security;
alter table public.store_events enable row level security;
alter table public.store_refunds enable row level security;
revoke all on public.store_products, public.store_orders, public.store_events, public.store_refunds
  from public, anon, authenticated, service_role;
grant select on public.store_products to service_role;

create function public.store_reserve(p_id uuid, p_sku text, p_quantity integer, p_expected integer)
returns public.store_orders
language plpgsql security definer set search_path = ''
as $$
declare
  product public.store_products;
  reservation public.store_orders;
begin
  if p_quantity is null or p_quantity not between 1 and 5 then
    raise exception using errcode = '22023', message = 'invalid quantity';
  end if;
  update public.store_products set available = available - p_quantity
    where sku = p_sku and active and available >= p_quantity and unit_amount = p_expected
    returning * into product;
  if not found then return null; end if;
  insert into public.store_orders (id, sku, quantity, unit_amount, product_name)
    values (p_id, p_sku, p_quantity, product.unit_amount, product.name)
    returning * into reservation;
  return reservation;
end;
$$;

create function public.store_attach(p_id uuid, p_session text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.store_orders set stripe_session = p_session
    where id = p_id and (stripe_session is null or stripe_session = p_session);
  if not found then raise exception 'checkout session mismatch'; end if;
end;
$$;

create function public.store_record_event(
  p_event text, p_id uuid, p_kind text, p_data jsonb, p_created bigint
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  reservation public.store_orders;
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
  if p_data->>'currency' is distinct from 'usd'
      or (p_data->>'amount_total')::integer is distinct from reservation.unit_amount * reservation.quantity then
    raise exception 'checkout amount mismatch';
  end if;
  if p_kind = 'paid' then
    if reservation.status = 'expired' or p_data->>'payment_intent' is null then
      raise exception 'invalid paid transition';
    end if;
    update public.store_orders set status = 'paid', stripe_session = p_data->>'id',
      payment_intent = p_data->>'payment_intent', delivery = p_data->'delivery'
      where id = p_id and status = 'reserved';
  elsif p_kind = 'expired' and reservation.status = 'reserved' then
    update public.store_orders set status = 'expired', stripe_session = p_data->>'id' where id = p_id;
    update public.store_products set available = available + reservation.quantity where sku = reservation.sku;
  end if;
end;
$$;

revoke execute on function public.store_reserve(uuid,text,integer,integer),
  public.store_attach(uuid,text), public.store_record_event(text,uuid,text,jsonb,bigint)
  from public, anon, authenticated;
grant execute on function public.store_reserve(uuid,text,integer,integer),
  public.store_attach(uuid,text), public.store_record_event(text,uuid,text,jsonb,bigint)
  to service_role;
commit;
