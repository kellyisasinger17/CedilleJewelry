begin;

create table public.store_administrators (
  user_id uuid primary key references auth.users(id) on delete restrict,
  role text not null check (role in ('owner', 'administrator')),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.store_administrators enable row level security;
revoke all on public.store_administrators from public, anon, authenticated, service_role;

-- The gateway validates the JWT. Each lookup reads the current allowlist and
-- Auth session so revocation does not depend on refreshing a token.
create function public.store_admin_access()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select pg_catalog.jsonb_build_object(
      'member', true,
      'password_session', coalesce((auth.jwt()->'amr') @> '[{"method":"password"}]'::jsonb, false),
      'role', case
        when auth.jwt()->>'aal' = 'aal2'
          and (auth.jwt()->'amr') @> '[{"method":"password"},{"method":"totp"}]'::jsonb
          and exists (
            select 1 from auth.mfa_factors f
            where f.user_id = a.user_id and f.factor_type = 'totp' and f.status = 'verified'
          )
        then a.role end
    )
    from public.store_administrators a
    join auth.sessions s on s.user_id = a.user_id and s.id::text = auth.jwt()->>'session_id'
    where a.user_id = auth.uid() and a.revoked_at is null
      and (s.not_after is null or s.not_after > now())
      and s.created_at > now() - interval '12 hours'
  ), '{"member":false,"password_session":false,"role":null}'::jsonb)
$$;

revoke execute on function public.store_admin_access() from public, anon, authenticated, service_role;
grant execute on function public.store_admin_access() to authenticated;
commit;
