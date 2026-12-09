begin;

create table public.store_order_mail (
  id text primary key,
  payload jsonb not null,
  queued_at timestamptz not null default now(),
  next_attempt_at timestamptz not null default now(),
  attempts integer not null default 0,
  sent_at timestamptz
);
alter table public.store_order_mail enable row level security;
revoke all on public.store_order_mail from public, anon, authenticated, service_role;
create index store_order_mail_due on public.store_order_mail(next_attempt_at) where sent_at is null;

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
      'email',order_row.delivery->>'email','subject',subject,
      'text',message || case when amount is null then '' else E'\n\nAmount: USD ' || to_char(amount::numeric / 100,'FM999999990.00') end
        || E'\n\nOrder ' || order_ref || E'\nCédille & Co. Jewelry'
    )
  ) on conflict do nothing;
  return new;
end;
$$;
revoke execute on function public.store_queue_order_mail() from public, anon, authenticated, service_role;

create trigger store_order_mail_transition after update on public.store_orders
for each row execute function public.store_queue_order_mail();
create trigger store_order_mail_refund after insert or update on public.store_refunds
for each row execute function public.store_queue_order_mail();

create function public.store_claim_order_mail()
returns jsonb language sql security definer set search_path = ''
as $$
  with due as (
    select id from public.store_order_mail where sent_at is null
      and next_attempt_at <= now() and queued_at > now() - interval '20 hours'
    order by next_attempt_at for update skip locked limit 5
  ), claimed as (
    update public.store_order_mail m set attempts = attempts + 1,
      next_attempt_at = now() + interval '15 minutes'
    from due where m.id = due.id returning m.id, m.payload, m.attempts
  )
  select coalesce(jsonb_agg(to_jsonb(claimed)),'[]') from claimed
$$;

create function public.store_mark_order_mail(p_id text, p_attempt integer)
returns void language sql security definer set search_path = ''
as $$
  update public.store_order_mail set sent_at = now(), payload = '{}'::jsonb
    where id = p_id and attempts = p_attempt and sent_at is null
$$;
revoke execute on function public.store_claim_order_mail(), public.store_mark_order_mail(text,integer)
from public, anon, authenticated;
grant execute on function public.store_claim_order_mail(), public.store_mark_order_mail(text,integer) to service_role;
commit;
