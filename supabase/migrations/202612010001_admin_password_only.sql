begin;

-- Preserve the existing allowlist, grants and callers. Recovery sessions
-- can confirm membership but cannot assume an administrative role.
create or replace function public.store_admin_access()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select pg_catalog.jsonb_build_object(
      'member', true,
      'password_session', methods.password_session,
      'role', case when methods.password_session then a.role end
    )
    from public.store_administrators a
    join auth.sessions s on s.user_id = a.user_id and s.id::text = auth.jwt()->>'session_id'
    cross join lateral (
      select coalesce((auth.jwt()->'amr') @> '[{"method":"password"}]'::jsonb, false)
        and not coalesce((auth.jwt()->'amr') @> '[{"method":"recovery"}]'::jsonb, false) as password_session
    ) methods
    where a.user_id = auth.uid() and a.revoked_at is null
      and (s.not_after is null or s.not_after > now())
      and s.created_at > now() - interval '12 hours'
  ), '{"member":false,"password_session":false,"role":null}'::jsonb)
$$;

revoke execute on function public.store_admin_access() from public, anon, authenticated, service_role;
grant execute on function public.store_admin_access() to authenticated;
commit;
