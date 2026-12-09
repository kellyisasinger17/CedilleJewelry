begin;

-- Block membership writes while taking the initial count and installing the triggers.
lock table public.store_administrators in share row exclusive mode;

create table public.store_owner_guard (
  singleton boolean primary key default true check (singleton),
  active_owners bigint not null check (active_owners >= 0)
);
alter table public.store_owner_guard enable row level security;
revoke all on public.store_owner_guard from public, anon, authenticated, service_role;

insert into public.store_owner_guard(active_owners)
select count(*) from public.store_administrators where role = 'owner' and revoked_at is null;

create function public.store_protect_final_owner()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  was_owner boolean := false;
  is_owner boolean := false;
begin
  if tg_op = 'TRUNCATE' then
    raise exception using errcode='23514', message='Administrator allowlist cannot be truncated';
  end if;
  if tg_op <> 'INSERT' then
    was_owner := old.role = 'owner' and old.revoked_at is null;
  end if;
  if tg_op <> 'DELETE' then
    is_owner := new.role = 'owner' and new.revoked_at is null;
  end if;
  if was_owner and not is_owner then
    -- Concurrent removals serialize on this row. At higher isolation levels
    -- PostgreSQL may require a transaction retry instead of allowing a stale update.
    update public.store_owner_guard set active_owners = active_owners - 1
    where singleton and active_owners > 1;
    if not found then
      raise exception using errcode='23514', message='At least one active Owner must remain';
    end if;
  elsif is_owner and not was_owner then
    update public.store_owner_guard set active_owners = active_owners + 1 where singleton;
    if not found then
      raise exception using errcode='23514', message='Owner guard is unavailable';
    end if;
  end if;
  return null;
end;
$$;
revoke all on function public.store_protect_final_owner() from public, anon, authenticated, service_role;

create trigger store_protect_final_owner
after insert or update or delete on public.store_administrators
for each row execute function public.store_protect_final_owner();

create trigger store_protect_owner_truncate
before truncate on public.store_administrators
for each statement execute function public.store_protect_final_owner();

commit;
