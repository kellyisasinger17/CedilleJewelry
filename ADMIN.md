# Administrative portal setup

Phase 1 adds the administration shell, password sign-in, Microsoft Authenticator-compatible TOTP, password recovery, and a server-side role check. The Owner and Administrator roles are assigned to Supabase Auth user IDs. The portal requires a current password-and-TOTP AAL2 session and an active allowlist row. Access expires after 12 hours and subsequent requests check revocation again. The server-side access check uses the signed-in user's token and the publishable key.

See the [Phase 2 catalog guide](CATALOG.md) for the product editor, inventory adjustments, photo storage, and storefront cutover. Order fulfillment and administrator management screens are later phases.

## Supabase and Netlify

1. Review the live Supabase schema before applying [the admin migration](supabase/migrations/202611300002_admin_foundation.sql). If the preceding [storefront migration](supabase/migrations/202611300001_storefront.sql) is pending, apply it first. Keep the `public` schema exposed through the Data API. The admin migration enables RLS on `store_administrators`, grants no application role table access, and exposes a self-only access check to `authenticated`.
2. In Supabase Auth, enable email/password and TOTP enrollment and verification. Disable public signup, anonymous sign-in, phone/SMS, and social providers. Provision admins manually. Use a minimum password length of at least 12 characters and review Supabase Auth rate limits. If a custom access-token hook is configured, preserve `session_id`, `aal`, and `amr`.
3. Keep the production Supabase Site URL and redirect allowlist. After deploying the recovery handler, set the **Reset Password** email template link to `<a href="https://cedilleandco.com/admin/reset-password#type=recovery&amp;token_hash={{ .TokenHash }}">Reset your password</a>`. This sends both dashboard and portal resets directly to the recovery route. The browser removes the fragment and verifies the token when the user selects **Continue with password reset**. Disable email link tracking for this template if it rewrites the destination. Older PKCE links require the browser profile that requested them.
4. In Netlify, set `SITE_URL=https://cedilleandco.com`, the usual hosted Supabase project URL, and its `sb_publishable_` key in **Production / Functions**. The admin runtime accepts the standard HTTPS `*.supabase.co` project URL. Keep existing secret keys scoped to Production / Functions. This phase requires no changes in Stripe. Deploy with `CHECKOUT_ENABLED=false`.

## Create the initial Owner and enroll MFA

1. In the Supabase Auth Users dashboard, create and confirm the Owner account with a unique password. Copy its user UUID from the dashboard.
2. As the Supabase project maintainer, run the following in the SQL Editor after replacing the placeholder with that UUID. Assign subsequent manually provisioned staff the `administrator` role using the same statement. Review the UUID and intended role before executing.

   ```sql
   insert into public.store_administrators (user_id, role)
   values ('<confirmed-auth-user-uuid>'::uuid, 'owner');
   ```

3. Visit the verified site's `/admin/login` and sign in. Select **Generate QR code**. In Microsoft Authenticator, choose **Add account**, then **Other account**, and scan the QR code. Enter the current six-digit code in the portal. Verify that Overview identifies the account as Owner.
4. Sign out and sign in again. Verify that the portal challenges for the existing factor. Confirm a provisioned Administrator receives only their own role and a user without an allowlist entry receives no access.

## Recover or revoke access

For a forgotten password with the authenticator available, use **Forgot password?**, open the newest reset link, select **Continue with password reset**, and verify the current TOTP code. After updating the password, sign in again with the new password and MFA. Recovery sessions carry no administrative role.

For a lost authenticator, an authorized Supabase project maintainer should verify the administrator's identity out of band, temporarily set their allowlist row's `revoked_at`, and invalidate prior sessions through Supabase Auth administration. Remove the lost factor through supported Supabase Auth administration. If the password is also lost or suspected compromised, securely set a fresh password before restoring the allowlist. Clear `revoked_at` only after confirming the prior access is invalidated, then have the administrator enroll a replacement factor. Preserve at least one recoverable Owner account. For routine access removal, leave `revoked_at` set.

## Verification boundary

The local static build and isolated PostgreSQL tests cover denied unauthenticated access, AAL1, recovery-session denial, missing factors and sessions, Owner and Administrator roles, expiry, revocation, and checkout regression. The tests use fixture credentials and inventory. Confirm live Auth behavior, password-reset delivery, Netlify headers and routes, keyboard navigation, and narrow-screen layout.
