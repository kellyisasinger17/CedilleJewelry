begin;

-- Capture only the email needed for a verified expired-session notice.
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
    update public.store_orders set status = 'expired', stripe_session = p_data->>'id',
      delivery = case
        when nullif(p_data->'customer_details'->>'email','') is not null
          then coalesce(delivery,'{}'::jsonb) || jsonb_build_object('email',p_data->'customer_details'->>'email')
        when nullif(p_data->>'customer_email','') is not null
          then coalesce(delivery,'{}'::jsonb) || jsonb_build_object('email',p_data->>'customer_email')
        else delivery end
      where id = p_id;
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

-- Version new messages so previously attempted Resend payloads stay stable.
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
    elsif old.status = 'reserved' and new.status = 'expired' and new.stripe_session is not null then
      event_key := 'canceled';
      subject := 'Checkout canceled';
      message := 'Your checkout expired before payment was completed. No payment was collected for this order.';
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
  insert into public.store_order_mail(id, payload) values (
    event_key || '-' || order_ref, jsonb_build_object(
      'email',order_row.delivery->>'email','subject',subject,'template_version',1,
      'text',message || case when amount is null then '' else E'\n\nAmount: USD ' || to_char(amount::numeric / 100,'FM999999990.00') end
        || E'\n\nOrder ' || order_ref || E'\nCédille & Co. Jewelry'
    )
  ) on conflict do nothing;
  return new;
end;
$$;

commit;
