begin;

create table public.store_vendors (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) between 1 and 180),
  category text not null check (category in ('manufacturer','gemstone','cad','packaging','appraisal','repair','shipping','other')),
  contact text, email text, phone text, website text, address text, services text,
  payment_terms text, lead_days integer check (lead_days > 0), minimum_quantity integer check (minimum_quantity > 0),
  currency text check (currency ~ '^[A-Z]{3}$'),
  preferred boolean not null default false,
  active boolean not null default true,
  notes text
);

insert into public.store_vendors(name,category,preferred)
values ('Dia-Co Jewelry','manufacturer',true), ('Ornovai','manufacturer',false);

create table public.store_production_orders (
  id bigint generated always as identity primary key,
  vendor_id uuid not null references public.store_vendors,
  collection text references public.store_collections,
  status text not null default 'design_concept' check (status in (
    'design_concept','quote_requested','quote_received','cad_development','cad_revision_requested',
    'cad_approved','awaiting_deposit','approved_for_production','in_production','manufacturer_qc',
    'ready_to_ship','shipped','received','internal_qc','completed','on_hold','canceled'
  )),
  eta date,
  completed_at timestamptz,
  tracking text,
  notes text,
  created_at timestamptz not null default now()
);
create index store_production_vendor_status on public.store_production_orders(vendor_id,status);
create index store_production_eta on public.store_production_orders(eta) where status not in ('completed','canceled');

create table public.store_production_items (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.store_production_orders,
  sku text references public.store_products,
  design_name text not null check (length(trim(design_name)) between 1 and 180),
  quantity integer not null check (quantity between 1 and 100000),
  metal text,
  gemstones text,
  instructions text
);
create index store_production_items_order on public.store_production_items(order_id);

create table public.store_production_receipts (
  id uuid primary key,
  item_id bigint not null references public.store_production_items,
  received integer not null check (received > 0),
  accepted integer not null check (accepted >= 0),
  rejected integer not null check (rejected >= 0),
  acquisition_cost integer not null check (acquisition_cost >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  disposition text not null check (disposition in ('accepted','rejected','repair_required','replacement_required')),
  inspection text not null check (length(trim(inspection)) between 1 and 4000),
  actor uuid not null,
  inspected_at timestamptz not null default now(),
  check (accepted = received - rejected),
  check ((rejected = 0) = (disposition = 'accepted')),
  check (accepted > 0 or acquisition_cost = 0)
);
create index store_production_receipts_item on public.store_production_receipts(item_id);

create table public.store_production_history (
  id bigint generated always as identity primary key,
  event text not null,
  order_id bigint references public.store_production_orders,
  vendor_id uuid references public.store_vendors,
  actor uuid not null,
  detail jsonb not null,
  occurred_at timestamptz not null default now()
);

alter table public.store_vendors enable row level security;
alter table public.store_production_orders enable row level security;
alter table public.store_production_items enable row level security;
alter table public.store_production_receipts enable row level security;
alter table public.store_production_history enable row level security;
revoke all on public.store_vendors, public.store_production_orders, public.store_production_items,
  public.store_production_receipts, public.store_production_history from public, anon, authenticated, service_role;

create function public.store_manage_production(p_action text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  po public.store_production_orders;
  line public.store_production_items;
  entry public.store_production_receipts;
  vendor uuid;
  receipt_id uuid;
  receipt_counted bigint;
begin
  if public.store_admin_access()->>'role' is distinct from 'owner' then
    raise exception using errcode='42501', message='Owner access is required';
  end if;
  if p_action = 'overview' then
    return jsonb_build_object(
      'vendors',(select coalesce(jsonb_agg(to_jsonb(v) order by name),'[]') from public.store_vendors v),
      'orders',(select coalesce(jsonb_agg(to_jsonb(o) order by id desc),'[]') from (
        select p.*, v.name as manufacturer,
          (p.eta < (now() at time zone 'America/New_York')::date and p.status not in ('completed','canceled')) as overdue
        from public.store_production_orders p join public.store_vendors v on v.id=p.vendor_id
        where (nullif(p_data->>'vendor_id','') is null or p.vendor_id=(p_data->>'vendor_id')::uuid)
          and (nullif(p_data->>'collection','') is null or p.collection=p_data->>'collection')
          and (nullif(p_data->>'status','') is null or p.status=p_data->>'status')
          and (not (p_data ? 'start') or p.created_at >= (p_data->>'start')::date::timestamp at time zone 'America/New_York')
          and (not (p_data ? 'end') or p.created_at < ((p_data->>'end')::date + 1)::timestamp at time zone 'America/New_York')
        order by p.id desc limit 100
      ) o),
      'history',(select coalesce(jsonb_agg(to_jsonb(h) order by id desc),'[]')
        from (select * from public.store_production_history order by id desc limit 30) h),
      'low_stock',(select coalesce(jsonb_agg(jsonb_build_object('sku',sku,'name',name,'available',available) order by sku),'[]')
        from public.store_products where active and not archived and available <= low_stock)
    );
  elsif p_action = 'vendor' then
    if nullif(p_data->>'id','') is null then
      insert into public.store_vendors(name,category) values(trim(p_data->>'name'),p_data->>'category') returning id into vendor;
    else
      vendor := (p_data->>'id')::uuid;
    end if;
    update public.store_vendors set name=trim(p_data->>'name'), category=p_data->>'category',
      contact=nullif(p_data->>'contact',''), email=nullif(p_data->>'email',''), phone=nullif(p_data->>'phone',''),
      website=nullif(p_data->>'website',''), address=nullif(p_data->>'address',''), services=nullif(p_data->>'services',''),
      payment_terms=nullif(p_data->>'payment_terms',''), lead_days=nullif(p_data->>'lead_days','')::integer,
      minimum_quantity=nullif(p_data->>'minimum_quantity','')::integer, currency=nullif(upper(p_data->>'currency'),''),
      preferred=coalesce((p_data->>'preferred')::boolean,false), active=coalesce((p_data->>'active')::boolean,true),
      notes=nullif(p_data->>'notes','') where id=vendor;
    if not found then raise exception no_data_found; end if;
    insert into public.store_production_history(event,vendor_id,actor,detail)
      values('Vendor saved',vendor,auth.uid(),'{}');
    return jsonb_build_object('id',vendor);
  elsif p_action = 'create' then
    if jsonb_typeof(p_data->'items') is distinct from 'array'
      or jsonb_array_length(p_data->'items') not between 1 and 50 then
      raise exception using errcode='22023', message='Provide 1 to 50 production items';
    end if;
    select id into strict vendor from public.store_vendors
      where id=(p_data->>'vendor_id')::uuid and active and category='manufacturer' for share;
    insert into public.store_production_orders(vendor_id,collection,eta,notes)
      values(vendor,nullif(p_data->>'collection',''),nullif(p_data->>'eta','')::date,p_data->>'notes') returning * into po;
    insert into public.store_production_items(order_id,sku,design_name,quantity,metal,gemstones,instructions)
      select po.id,i.sku,trim(i.design_name),i.quantity,i.metal,i.gemstones,i.instructions
      from jsonb_to_recordset(p_data->'items') i(sku text,design_name text,quantity integer,metal text,gemstones text,instructions text);
    insert into public.store_production_history(event,order_id,actor,detail)
      values('Production order created',po.id,auth.uid(),jsonb_build_object('status',po.status,'eta',po.eta));
    return jsonb_build_object('id',po.id);
  end if;

  select * into strict po from public.store_production_orders where id=(p_data->>'order_id')::bigint for update;
  if p_action = 'detail' then
    return to_jsonb(po) || jsonb_build_object(
      'items',(select jsonb_agg(to_jsonb(i) order by id) from public.store_production_items i where i.order_id=po.id),
      'receipts',(select coalesce(jsonb_agg(to_jsonb(r) order by inspected_at),'[]')
        from public.store_production_receipts r join public.store_production_items i on i.id=r.item_id where i.order_id=po.id)
    );
  elsif p_action = 'status' then
    if po.status is distinct from p_data->>'expected_status' or po.status in ('completed','canceled') then
      raise exception using errcode='22023', message='Refresh the order before changing its status';
    end if;
    if p_data->>'status' = 'completed' and exists (
      select 1 from public.store_production_items i where i.order_id=po.id and i.quantity >
        (select coalesce(sum(r.received),0) from public.store_production_receipts r where r.item_id=i.id)
    ) then
      raise exception using errcode='22023', message='Record inspection for each ordered unit before completing';
    end if;
    update public.store_production_orders set status=p_data->>'status', eta=nullif(p_data->>'eta','')::date,
      tracking=nullif(p_data->>'tracking',''), completed_at=case when p_data->>'status'='completed' then now() end
      where id=po.id;
    insert into public.store_production_history(event,order_id,actor,detail)
      values('Production status or schedule updated',po.id,auth.uid(),jsonb_build_object(
        'from',po.status,'to',p_data->>'status','previous_eta',po.eta,'eta',nullif(p_data->>'eta','')));
    return jsonb_build_object('id',po.id);
  elsif p_action = 'receive' then
    select * into strict line from public.store_production_items where id=(p_data->>'item_id')::bigint and order_id=po.id;
    receipt_id := (p_data->>'id')::uuid;
    select * into entry from public.store_production_receipts where id=receipt_id;
    if found then
      if entry.item_id is distinct from line.id or entry.actor is distinct from auth.uid()
        or entry.received is distinct from (p_data->>'received')::integer
        or entry.accepted is distinct from (p_data->>'accepted')::integer
        or entry.rejected is distinct from (p_data->>'rejected')::integer
        or entry.acquisition_cost is distinct from (p_data->>'acquisition_cost')::integer
        or entry.currency is distinct from upper(p_data->>'currency')
        or entry.disposition is distinct from p_data->>'disposition'
        or entry.inspection is distinct from trim(p_data->>'inspection') then
        raise exception using errcode='22023', message='Receipt ID already exists with different details';
      end if;
      return jsonb_build_object('id',receipt_id,'duplicate',true);
    end if;
    if po.status not in ('shipped','received','internal_qc') then
      raise exception using errcode='22023', message='Receiving requires a shipped, received, or internal QC order';
    end if;
    select coalesce(sum(received),0) into receipt_counted from public.store_production_receipts where item_id=line.id;
    if receipt_counted + (p_data->>'received')::integer > line.quantity then
      raise exception using errcode='22023', message='Receipt exceeds ordered quantity';
    end if;
    insert into public.store_production_receipts(id,item_id,received,accepted,rejected,acquisition_cost,currency,disposition,inspection,actor)
      values(receipt_id,line.id,(p_data->>'received')::integer,(p_data->>'accepted')::integer,
        (p_data->>'rejected')::integer,(p_data->>'acquisition_cost')::integer,
        upper(p_data->>'currency'),p_data->>'disposition',trim(p_data->>'inspection'),auth.uid()) returning * into entry;
    if entry.accepted > 0 then
      perform 1 from public.store_products where sku=line.sku and not archived for update;
      if not found then
        raise exception using errcode='22023', message='Accepted stock requires a non-archived product SKU';
      end if;
      perform public.store_manage_product('adjust',line.sku,jsonb_build_object(
        'delta',entry.accepted,'reason','Production order '||po.id||' receipt '||receipt_id));
    end if;
    update public.store_production_orders set status='internal_qc' where id=po.id;
    insert into public.store_production_history(event,order_id,actor,detail)
      values('Production receipt inspected',po.id,auth.uid(),
        jsonb_build_object('id',receipt_id,'status_from',po.status,'status_to','internal_qc',
          'received',entry.received,'accepted',entry.accepted,'rejected',entry.rejected));
    return jsonb_build_object('id',receipt_id,'duplicate',false);
  end if;
  raise exception using errcode='22023', message='Invalid production action';
end;
$$;

revoke all on function public.store_manage_production(text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.store_manage_production(text,jsonb) to authenticated;
commit;
