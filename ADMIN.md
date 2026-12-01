# Administrative portal setup

Administrators sign in with an email address and password. The Owner and Administrator roles are assigned to Supabase Auth user IDs. The portal requires a current password-authenticated session and an active allowlist row. Access expires after 12 hours, and subsequent requests check revocation again. Recovery sessions carry no administrator role. Supabase Auth audit logging and the existing inventory adjustment history are unaffected.

See the [Phase 2 catalog guide](CATALOG.md) for the product editor, inventory adjustments, photo storage, and storefront cutover. Order fulfillment and administrator management screens are later phases.

## Supabase and Netlify

1. Review the live Supabase schema before applying [the admin migration](supabase/migrations/202611300002_admin_foundation.sql). Apply [the password-only migration](supabase/migrations/202612010001_admin_password_only.sql) after the foundation migration, before deploying the updated portal. If the preceding [storefront migration](supabase/migrations/202611300001_storefront.sql) is pending, apply it first. Keep the `public` schema exposed through the Data API. The admin migration enables RLS on `store_administrators`, grants no application role table access, and exposes a self-only access check to `authenticated`.
2. In Supabase Auth, enable email/password. Keep public signup, anonymous sign-in, phone/SMS, and social providers disabled. Disable new TOTP enrollment for this project. Provision admins manually. Use a minimum password length of at least 12 characters and review Supabase Auth rate limits. If a custom access-token hook is configured, preserve `session_id` and `amr`.
3. Keep the production Supabase Site URL and redirect allowlist. After deploying the recovery handler, set the **Reset Password** email template link to `<a href="https://cedilleandco.com/admin/reset-password#type=recovery&amp;token_hash={{ .TokenHash }}">Reset your password</a>`. This sends both dashboard and portal resets directly to the recovery route. The browser removes the fragment and verifies the token when the user selects **Continue with password reset**. Disable email link tracking for this template if it rewrites the destination. Older PKCE links require the browser profile that requested them.
4. In Netlify, set `SITE_URL=https://cedilleandco.com`, the usual hosted Supabase project URL, and its `sb_publishable_` key in **Production / Functions**. The admin runtime accepts the standard HTTPS `*.supabase.co` project URL. Keep existing secret keys scoped to Production / Functions. This phase requires no changes in Stripe. Deploy with `CHECKOUT_ENABLED=false`.

## Provision an Owner

1. In the Supabase Auth Users dashboard, create and confirm the Owner account with a unique password. Copy its user UUID from the dashboard.
2. As the Supabase project maintainer, run the following in the SQL Editor after replacing the placeholder with that UUID. Assign subsequent manually provisioned staff the `administrator` role using the same statement. Review the UUID and intended role before executing.

   ```sql
   insert into public.store_administrators (user_id, role)
   values ('<confirmed-auth-user-uuid>'::uuid, 'owner');
   ```

3. Visit the production site's `/admin/login` and sign in with email and password. Verify Products identifies the account as Owner. Both existing Owners should test from separate browser sessions. Test sign-out and confirm that an account outside the allowlist cannot enter.

## Recover or revoke access

Use **Forgot password?**, open the newest reset link, and select **Continue with password reset**. After updating the password, sign in again. Keep Resend configured as Supabase's custom SMTP provider.

To inventory existing factors, run this read-only query as a Supabase project maintainer:

```sql
select u.email, u.id as user_id, a.role, a.revoked_at,
       f.id as factor_id, f.factor_type, f.status
from auth.users u
left join public.store_administrators a on a.user_id = u.id
left join auth.mfa_factors f on f.user_id = u.id
where lower(u.email) in ('cedille.co@gmail.com', 'kellysingerlancon@gmail.com')
order by u.email, f.created_at;
```

A null factor ID means no enrollment. For each remaining app factor, use the project's Auth user factor management if available, or the server-only Supabase Auth Admin call `supabase.auth.admin.mfa.deleteFactor({ userId, id: factorId })` from a trusted operator process. Verify the exact user and factor IDs before removing one. Removing a verified factor signs that user out of existing sessions. Supabase can require AAL2 for a password update while a verified factor is still enrolled, even though the portal accepts password-only sign-in. Retain the users and their Owner rows. Keep the Supabase Dashboard account's own security settings separate.

For routine portal access removal, set `revoked_at` on the relevant allowlist row.

## Verification boundary

The local static build and isolated PostgreSQL tests cover denied unauthenticated access, password-only AAL1, recovery-session denial, missing sessions, Owner and Administrator roles, expiry, revocation, and checkout regression. The tests use fixture credentials and inventory. Confirm live Auth behavior, password-reset delivery, Netlify headers and routes, keyboard navigation, and narrow-screen layout.
