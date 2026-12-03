begin;

alter table public.store_orders
  drop constraint store_orders_fulfillment_check,
  add constraint store_orders_fulfillment_check check (
    fulfillment in ('unfulfilled','processing','ready_to_ship','shipped','fulfilled','delivered','canceled')
  ),
  add column tracking_url text,
  add column shipped_at timestamptz,
  add column delivered_at timestamptz,
  add column canceled_at timestamptz,
  add column cancellation_reason text;

alter table public.store_order_mail
  add column order_id uuid references public.store_orders(id),
  add column email_type text,
  add column recipient text,
  add column template_reference text,
  add column resend_message_id text,
  add column last_failure text,
  add column attempt_history jsonb not null default '[]';

-- Old unsent expiry notices must not be delivered after this policy change.
update public.store_order_mail set last_failure = 'Legacy expiry notice suppressed'
where sent_at is null and id like 'canceled-%';

create table public.store_order_history (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.store_orders(id),
  event text not null,
  actor uuid,
  occurred_at timestamptz not null default now()
);
alter table public.store_order_history enable row level security;
revoke all on public.store_order_history from public, anon, authenticated, service_role;
create index store_order_history_order on public.store_order_history(order_id, id);

create function public.store_log_order_transition()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.store_order_history(order_id,event,actor) values(new.id,'Order created',auth.uid());
  else
    if old.status is distinct from new.status then
      insert into public.store_order_history(order_id,event,actor)
        values(new.id,case when new.status = 'paid' then 'Payment confirmed' else 'Reservation released' end,auth.uid());
    end if;
    if old.fulfillment is distinct from new.fulfillment then
      insert into public.store_order_history(order_id,event,actor)
        values(new.id,'Fulfillment: ' || new.fulfillment,auth.uid());
    elsif (old.carrier,old.tracking,old.tracking_url,old.admin_notes)
      is distinct from (new.carrier,new.tracking,new.tracking_url,new.admin_notes) then
      insert into public.store_order_history(order_id,event,actor) values(new.id,'Order details updated',auth.uid());
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.store_log_order_transition() from public,anon,authenticated,service_role;
create trigger store_order_history_transition after insert or update on public.store_orders
for each row execute function public.store_log_order_transition();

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

create or replace function public.store_queue_order_mail()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  order_row public.store_orders;
  event_key text;
  subject text;
  message text;
  amount integer;
  order_ref text;
  mail_type text;
begin
  if tg_table_name = 'store_orders' then
    order_row := new;
    if old.status = 'reserved' and new.status = 'paid' then
      event_key := 'paid';
      subject := 'Order confirmation';
      amount := new.amount_paid;
      select string_agg((i->>'quantity') || ' × ' || (i->>'name'), E'\n')
        into message from jsonb_array_elements(new.bag_items) i;
      message := 'Thank you for your order.' || E'\n\n' ||
        coalesce(message,new.quantity || ' × ' || new.product_name);
    elsif old.fulfillment <> 'canceled' and new.fulfillment = 'canceled' then
      event_key := 'canceled';
      subject := 'Order cancellation';
      message := 'Your order was canceled.' ||
        case when new.cancellation_reason is null then '' else E'\n\n' || new.cancellation_reason end ||
        case when new.status = 'paid' then E'\n\nA refund, if applicable, is confirmed separately.' else '' end;
    elsif old.fulfillment <> 'shipped' and new.fulfillment = 'shipped' and new.status = 'paid' then
      event_key := 'shipped';
      subject := 'Your order has shipped';
      message := 'Carrier: ' || new.carrier || E'\nTracking: ' || new.tracking;
    else
      return new;
    end if;
  else
    if new.status is distinct from 'succeeded' then return new; end if;
    select * into order_row from public.store_orders where id = new.order_id;
    event_key := 'refund-' || new.id;
    subject := 'Refund confirmation';
    message := 'A refund has been issued to your original payment method.';
    amount := new.amount;
  end if;
  if nullif(order_row.delivery->>'email','') is null or message is null then return new; end if;
  order_ref := order_row.id::text;
  mail_type := case when event_key like 'refund-%' then 'refund' else event_key end;
  insert into public.store_order_mail(id, payload, order_id, email_type, recipient) values (
    event_key || '-' || order_ref, jsonb_build_object(
      'email',order_row.delivery->>'email','subject',subject,'template_version',2,
      'fields', jsonb_strip_nulls(jsonb_build_object(
        'order_number',order_ref,'order_date',to_char(order_row.created_at at time zone 'UTC','YYYY-MM-DD'),
        'customer_name',coalesce(order_row.delivery->>'name',order_row.delivery->'shipping'->>'name'),
        'customer_email',order_row.delivery->>'email','carrier',order_row.carrier,'tracking_number',order_row.tracking,
        'tracking_url',order_row.tracking_url,'cancellation_reason',order_row.cancellation_reason,
        'items',coalesce((select string_agg((i->>'quantity') || ' × ' || (i->>'name'), E'\n' order by n)
          from jsonb_array_elements(order_row.bag_items) with ordinality as x(i,n)),
          order_row.quantity || ' × ' || order_row.product_name),
        'first_product_image',order_row.bag_items->0->>'image',
        'total_paid_cents',order_row.amount_paid,'refund_cents',case when mail_type = 'refund' then amount end,
        'currency','USD'
      )),
      'text',message || case when amount is null then '' else E'\n\nAmount: USD ' || to_char(amount::numeric / 100,'FM999999990.00') end
        || E'\n\nOrder ' || order_ref || E'\nCédille & Co. Jewelry'
    ), order_row.id, mail_type, order_row.delivery->>'email'
  ) on conflict do nothing;
  return new;
end;
$$;

create view public.store_order_summary as
select o.id,o.created_at,o.status,o.fulfillment,o.delivery->>'email' as email,
  coalesce(o.delivery->>'name',o.delivery->'shipping'->>'name') as name,
  o.product_name,
  facts.items, case when o.status='paid' then coalesce(o.amount_paid,facts.subtotal) end as amount_paid,
  case when o.status='reserved' then 'pending' when o.status='expired' then 'failed'
    when refunds.amount >= coalesce(o.amount_paid,facts.subtotal) then 'refunded'
    when refunds.amount > 0 then 'partially_refunded' else 'paid' end as payment_status,
  case when o.fulfillment='fulfilled' then 'delivered' else o.fulfillment end as shipping_status
from public.store_orders o
cross join lateral (select
  coalesce(sum((i->>'quantity')::int),o.quantity) as items,
  coalesce(sum((i->>'quantity')::int * (i->>'unit_amount')::int),o.quantity * o.unit_amount) as subtotal
  from jsonb_array_elements(o.bag_items) i) facts
cross join lateral (select coalesce(sum(r.amount),0) as amount
  from public.store_refunds r where r.order_id=o.id and r.status='succeeded') refunds;
revoke all on public.store_order_summary from public,anon,authenticated,service_role;

create or replace function public.store_manage_order(p_action text,p_id uuid,p_data jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  caller_role text := public.store_admin_access()->>'role';
  original public.store_orders;
  needle text := lower(left(trim(coalesce(p_data->>'search','')),200));
  target text := p_data->>'fulfillment';
  carrier_name text := nullif(trim(p_data->>'carrier'),'');
  tracking_code text := nullif(trim(p_data->>'tracking'),'');
  tracking_link text := nullif(trim(p_data->>'tracking_url'),'');
  customer_reason text := nullif(trim(p_data->>'reason'),'');
  page_offset int := greatest(0,least(100000,coalesce((p_data->>'offset')::int,0)));
begin
  if caller_role is null then raise exception using errcode='42501', message='administrator required'; end if;
  if p_action = 'metrics' then
    return (select jsonb_build_object(
      'total',count(*),'awaiting',count(*) filter(where payment_status='paid' and fulfillment='unfulfilled'),
      'processing',count(*) filter(where fulfillment='processing'),
      'ready_to_ship',count(*) filter(where fulfillment='ready_to_ship'),
      'shipped',count(*) filter(where fulfillment='shipped'),
      'delivered',count(*) filter(where shipping_status='delivered'),
      'canceled',count(*) filter(where fulfillment='canceled'),
      'refunded',count(*) filter(where payment_status='refunded'),
      'partially_refunded',count(*) filter(where payment_status='partially_refunded')
    ) from public.store_order_summary);
  end if;
  if p_action in ('list','export') then
    return (select coalesce(jsonb_agg(to_jsonb(q)),'[]') from (
      select s.* from public.store_order_summary s join public.store_orders o using(id)
      where (nullif(p_data->>'payment','') is null or s.payment_status=p_data->>'payment')
        and (nullif(p_data->>'status','') is null or s.shipping_status=p_data->>'status')
        and (nullif(p_data->>'from','') is null or (s.created_at at time zone 'America/New_York')::date >= (p_data->>'from')::date)
        and (nullif(p_data->>'to','') is null or (s.created_at at time zone 'America/New_York')::date <= (p_data->>'to')::date)
        and (nullif(p_data->>'product','') is null or o.sku=p_data->>'product'
          or o.bag_items @> jsonb_build_array(jsonb_build_object('sku',p_data->>'product')))
        and (needle='' or strpos(lower(concat_ws(' ',s.id,s.email,s.name,s.product_name)),needle)>0)
      order by case when p_data->>'sort'='oldest' then s.created_at end asc,s.created_at desc,s.id
      limit case when p_action='export' then 1001 else 51 end
      offset case when p_action='export' then 0 else page_offset end
    ) q);
  end if;
  select * into strict original from public.store_orders where id=p_id for update;
  if p_action='cancel' then
    if p_data->>'confirmed' is distinct from 'true' or original.status not in ('paid','expired')
      or original.fulfillment not in ('unfulfilled','processing','ready_to_ship','canceled')
      or length(coalesce(customer_reason,''))>500 or length(coalesce(p_data->>'notes',''))>5000 then
      raise exception using errcode='22023', message='order cannot be canceled';
    end if;
    if original.fulfillment <> 'canceled' then
      update public.store_orders set fulfillment='canceled',canceled_at=now(),cancellation_reason=customer_reason,
        admin_notes=coalesce(p_data->>'notes',admin_notes) where id=p_id;
    end if;
  elsif p_action='update' then
    if original.status <> 'paid' or target is null or original.fulfillment='canceled'
      or not (target=original.fulfillment
        or (original.fulfillment='unfulfilled' and target='processing')
        or (original.fulfillment='processing' and target='ready_to_ship')
        or (original.fulfillment='ready_to_ship' and target='shipped')
        or (original.fulfillment='shipped' and target='delivered')
        or (original.fulfillment='fulfilled' and target='delivered'))
      or length(coalesce(carrier_name,''))>100 or length(coalesce(tracking_code,''))>200
      or length(coalesce(p_data->>'notes',''))>5000 or length(coalesce(tracking_link,''))>500
      or (tracking_link is not null and tracking_link !~ '^https://[A-Za-z0-9][A-Za-z0-9.-]*([/?#][^[:space:]]*)?$')
      or (target='shipped' and (carrier_name is null or tracking_code is null)) then
      raise exception using errcode='22023', message='invalid fulfillment transition';
    end if;
    if target='shipped' and original.fulfillment<>target
      and exists(select 1 from public.store_order_summary s where s.id=p_id and s.payment_status='refunded') then
      raise exception using errcode='22023', message='refunded order cannot ship';
    end if;
    update public.store_orders set fulfillment=target,carrier=carrier_name,tracking=tracking_code,
      tracking_url=tracking_link,admin_notes=p_data->>'notes',
      shipped_at=case when target='shipped' and original.fulfillment<>target then now() else shipped_at end,
      delivered_at=case when target='delivered' and original.fulfillment<>target then now() else delivered_at end
    where id=p_id;
  elsif p_action is distinct from 'get' then
    raise exception using errcode='22023', message='invalid order action';
  end if;
  select * into strict original from public.store_orders where id=p_id;
  return (case when caller_role='owner' then to_jsonb(original)
    else to_jsonb(original)-'stripe_session'-'payment_intent' end) || jsonb_build_object(
    'refunds',(select coalesce(jsonb_agg(to_jsonb(r) order by r.event_created desc),'[]') from public.store_refunds r where r.order_id=p_id),
    'history',(select coalesce(jsonb_agg(to_jsonb(h) order by h.occurred_at,h.event),'[]') from (
      select occurred_at,event,actor from public.store_order_history where order_id=p_id
      union all select original.created_at,'Order created',null::uuid
        where not exists(select 1 from public.store_order_history where order_id=p_id and event='Order created')
      union all select to_timestamp(event_created),'Refund '||status,null::uuid from public.store_refunds where order_id=p_id
      union all select sent_at,'Email accepted: '||coalesce(email_type,'legacy'),null::uuid
        from public.store_order_mail where order_id=p_id and sent_at is not null
    ) h)
  );
end;
$$;

alter table public.store_order_mail add column provider_request jsonb;

create or replace function public.store_claim_order_mail()
returns jsonb language sql security definer set search_path = ''
as $$
  with due as (
    select id from public.store_order_mail where sent_at is null
      and payload->>'template_version'='2'
      and next_attempt_at<=now() and queued_at>now()-interval '20 hours'
    order by next_attempt_at for update skip locked limit 5
  ), claimed as (
    update public.store_order_mail m set attempts=m.attempts+1,
      next_attempt_at=now()+interval '15 minutes',last_failure=null
    from due where m.id=due.id returning m.id,m.payload,m.attempts,m.provider_request
  )
  select coalesce(jsonb_agg(to_jsonb(claimed)),'[]') from claimed
$$;

create function public.store_prepare_mail(p_id text,p_attempt int,p_request jsonb)
returns jsonb language sql security definer set search_path = ''
as $$
  update public.store_order_mail set provider_request=coalesce(provider_request,p_request),
    template_reference=coalesce(template_reference,p_request->'template'->>'id')
  where id=p_id and attempts=p_attempt and sent_at is null
  returning provider_request
$$;

create function public.store_record_mail_result(p_id text,p_attempt int,p_message_id text,p_failure text)
returns void language sql security definer set search_path = ''
as $$
  update public.store_order_mail set
    sent_at=case when p_message_id is not null then now() else sent_at end,
    resend_message_id=p_message_id,
    last_failure=left(p_failure,100),
    attempt_history=attempt_history||jsonb_build_array(jsonb_build_object(
      'at',now(),'attempt',p_attempt,'accepted',p_message_id is not null,'failure',left(p_failure,100))),
    payload=case when p_message_id is not null then '{}'::jsonb else payload end,
    provider_request=case when p_message_id is not null then null else provider_request end
  where id=p_id and attempts=p_attempt and sent_at is null
$$;
revoke execute on function public.store_prepare_mail(text,int,jsonb),public.store_record_mail_result(text,int,text,text)
from public,anon,authenticated,service_role;
grant execute on function public.store_prepare_mail(text,int,jsonb),public.store_record_mail_result(text,int,text,text)
to service_role;

create function public.store_manage_order_mail(p_action text,p_id text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  if public.store_admin_access()->>'role' is distinct from 'owner' then
    raise exception using errcode='42501',message='owner required';
  end if;
  if p_action='retry' then
    update public.store_order_mail set next_attempt_at=now()
    where id=p_id and sent_at is null and last_failure is not null
      and payload->>'template_version'='2' and queued_at>now()-interval '20 hours';
    if not found then raise exception using errcode='22023',message='retry unavailable'; end if;
    return '{"queued":true}'::jsonb;
  end if;
  if p_action is distinct from 'list' then raise exception using errcode='22023',message='invalid action'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(q)),'[]') from (
    select id,order_id,email_type,recipient,template_reference,resend_message_id,sent_at,last_failure,
      queued_at,attempt_history,(sent_at is null and last_failure is not null and payload->>'template_version'='2'
      and queued_at>now()-interval '20 hours') as retryable
    from public.store_order_mail order by queued_at desc,id limit 50
  ) q);
end;
$$;
revoke execute on function public.store_manage_order_mail(text,text) from public,anon,authenticated,service_role;
grant execute on function public.store_manage_order_mail(text,text) to authenticated;

create or replace function public.store_retire_photo(p_key text)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if public.store_admin_access()->>'role' is null then
    raise exception using errcode='42501',message='administrator required';
  end if;
  if p_key is null or p_key !~ '^[0-9a-f-]{36}\.(webp|jpg|png)$' then
    raise exception using errcode='22023',message='invalid product photo key';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('store-photo:' || p_key,0));
  if exists(select 1 from public.store_products p where p.images @> jsonb_build_array(jsonb_build_object('key',p_key)))
    or exists(select 1 from public.store_orders o where o.bag_items @> jsonb_build_array(jsonb_build_object('image',p_key))) then
    return false;
  end if;
  insert into public.store_retired_photos(key) values(p_key) on conflict do nothing;
  return true;
end;
$$;

commit;
