# Phase 6A pre-launch audit

## Readiness

Keep public checkout disabled. The local baseline was `10d2411` on `main`, aligned with the locally recorded `origin/main`. A Git commit subject does not establish which Netlify deploy is published. The production hostname was unreachable from the audit runner. No production data, deploy, account, credentials, or settings were changed.

## Architecture inventory

- The root HTML pages contain the homepage, collections, individual product pages, shopping bag, business information, legal content, return page, and a shared admin shell. `js/main.js`, `js/product-gallery.js`, and `js/shopping-bag.js` handle storefront interactions. Admin modules cover Auth, products, orders, email, profitability, valuation, finance, and production.
- `netlify/functions` has 14 handlers. `admin-access` bootstraps Auth with the publishable key and verifies membership. `admin-products`, `admin-orders`, `admin-order-mail`, `admin-finance`, `admin-inventory-valuation`, and `admin-production` forward authenticated calls to scoped RPCs. `storefront`, `store-catalog`, and `store-photo` return public product data. `store-checkout` and `owner-checkout` create hosted sessions. `stripe-webhook` verifies signatures. `order-mail` processes the Resend queue.
- `supabase/migrations` contains the ordered database definition. Later migrations replace earlier function definitions intentionally. The legacy single-item checkout path and the bag path still share the same webhook. Preserve both until legacy session activity and callers are verified. Static product pages still support the storefront's fallback behavior.
- The application pins `@supabase/supabase-js` at 2.120.0. The build copies its browser UMD bundle. PGlite and Happy DOM were supplied through isolated test paths. No dependency was added.

## Findings

No critical issue was confirmed in the local checks. Production critical-risk assessment remains open.

| Severity | Finding and evidence | Correction and verification |
|---|---|---|
| High | The administrator allowlist permitted removal of the final active Owner via a direct database change. | Added `202612040003_protect_final_owner.sql`. Isolated tests reject deletion, revocation, demotion, and truncation. Revoking one Owner with another active Owner remains possible. The serialized counter updates with membership changes in the same transaction. Parallel transaction behavior was reviewed, with sequential fixture coverage. |
| High | The privileged helper in `netlify/lib/store.mjs` previously accepted arbitrary HTTPS configuration destinations. A misconfigured destination could receive the server key. | Restricted requests to hosted Supabase domains on the default HTTPS port, without URL credentials. A mock confirms unacceptable destinations are rejected before fetch. Confirm the production URL uses the supported hosted domain before deploying. |
| High | The public deployment, environment scopes, Stripe endpoint delivery history, Resend delivery, and Supabase schema were unavailable for direct inspection. | Review the published Netlify Deploy details and Functions list, match the commit, verify the variable names/scopes, and run the read-only database checks below. Public checkout approval remains pending. |
| High | In `store-checkout.mjs`, ambiguous Stripe creation failures deliberately keep reservations. If no session exists and the browser never retries, no expiration webhook can release that reservation. | Keep public checkout disabled pending a reconciliation procedure. Review stale reservations against Stripe by order metadata and session ID. Release only after an authorized review confirms no payable session exists. Do not automatically release on network failure. |
| High | In `store_manage_production`, manual status changes accept any valid status label subject to terminal state and completion checks. They do not enforce a lifecycle transition matrix. | Confirm the permitted skips for reorders, holds, and cancellations before adding the transition matrix. Receiving itself still checks allowed statuses, ordered quantities, and receipt identity inside its transaction. |
| Medium | The Stripe handler uses card Checkout and handles paid completed sessions, expiration, and refund created, updated, and failed. Asynchronous payment events are ignored. Refunds that arrive before a paid order can require a retry. | Verify configured subscriptions against the deployed handler, including `refund.failed`. Keep delayed payment methods disabled unless the corresponding lifecycle is implemented and tested. Confirm API version and delivery in Stripe. |
| Medium | Giving Back, gemstone allocation, design and private document libraries, administrator invitation workflows, and batch costing were reported outstanding in earlier phases. There are no corresponding complete implementations to audit. | Keep these outside the feature freeze. Treat production receiving costs as receipt records until an inventory valuation policy and cost transfer are approved. |
| Medium | The copy-based build can retain stale files when reused with an existing `dist`. The administrator route has a restrictive CSP. Site-wide headers and third-party resource compatibility were not validated in production. | Build in a fresh output directory. Review effective headers before changing public CSP, HSTS or frame policy. Verify Instagram, fonts, image URLs, Stripe handoff, and Supabase Auth in a real browser. |
| Medium | The npm advisory endpoint was unreachable from the audit runner. | Rerun `npm audit --omit=dev` from an authorized network and review the lockfile findings before launch. Local dependency inventory completed. |
| Low | Multiple SQL generations and legacy paths increase review overhead. | Keep historical migrations immutable and keep the legacy paths until production usage is established. |

## Local verification

The isolated build copied 57 release files into a fresh staging directory. A pattern scan of tracked files and generated HTML, CSS, and JS found no matches for the checked live key patterns. Server-secret environment variable names were absent from the generated frontend files. The scan did not inspect remote logs, Git history, or the published deploy. No rotation decision can be made from those uninspected sources.

The final suite ran 12 tests with 12 passes, zero failures, and zero skips. The tests use isolated PostgreSQL and mocked services. They cover AAL1 allowlist access, expired and revoked sessions, recovery and logout, Owner-only RPCs, catalog publication and storage access, bag reservations, webhook signature and replay handling, refunds, email queue retries, valuation snapshots, financial reports, and production receiving. Actual vendor actions, customer email, and live payments were excluded.

## Production checks

1. In Netlify, record the published deploy ID and commit. Confirm the build log and deployed Functions list. Verify `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `SITE_URL`, and `RERESEND_API_KEY` by name and Functions scope. Restrict secrets to production. Keep `CHECKOUT_ENABLED` false. Review the additional checkout and mail controls in `.env.example`.
2. In Supabase, verify public registration and anonymous sign-ins are off. Inspect Owner membership and password recovery configuration without exporting password data. Use the two Owner accounts separately to verify sign-in and logout. Test recovery through the approved mailbox and an expired link. Keep the existing permissions intact.
3. Compare production schema objects with the ordered files under `supabase/migrations`. Netlify deployment does not apply these migrations. A missing CLI history table cannot tell whether scripts were run manually.
4. Confirm Stripe's restricted key permissions and webhook subscriptions in Stripe. Review signed delivery results and confirm Supabase payment and refund records with a read-only reconciliation. Verify the four published Resend aliases with an approved sample recipient only.
5. Complete the outstanding Phase 3 verification gates, including publishing an approved SKU and separately approving one controlled Owner purchase. Obtain explicit public checkout approval after review.

Run these read-only inventory queries in the production SQL Editor and compare to the repository. Review results privately.

```sql
select c.relname, c.relkind, c.relrowsecurity, c.relacl
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname like 'store_%'
  and c.relkind in ('r','v','m','p')
order by c.relname;

select p.oid::regprocedure as routine, p.prosecdef, p.proconfig, p.proacl
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname like 'store_%'
order by 1;

select conrelid::regclass as relation, conname, pg_get_constraintdef(oid)
from pg_constraint where connamespace='public'::regnamespace
  and conrelid::regclass::text like 'store_%'
order by 1,2;

select tablename, indexname, indexdef from pg_indexes
where schemaname='public' and tablename like 'store_%' order by 1,2;

select tgrelid::regclass as relation, tgname, tgenabled, pg_get_triggerdef(oid)
from pg_trigger where not tgisinternal and tgrelid::regclass::text like 'store_%'
order by 1,2;

select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_policies where schemaname='storage' or (schemaname='public' and tablename like 'store_%')
order by 1,2,3;

select id, public, file_size_limit, allowed_mime_types from storage.buckets order by id;

select count(*) as active_owners from public.store_administrators
where role='owner' and revoked_at is null;
```

## Owner migration and recovery

Use the complete `202612040003_protect_final_owner.sql` file after confirming earlier migrations, including `202612040002_production_operations.sql` if Phase 5 is being deployed. The guard itself depends on the existing allowlist only. It saves an aggregate count and adds triggers without editing membership. Ensure a current backup before applying. The file wraps changes in a transaction. If a statement fails, the change rolls back. For a deployed database issue, capture the schema and current count and prefer a reviewed forward correction. Removing the new triggers and guard objects would also remove the protection and requires separate approval.

After applying, verify that the counts match and both triggers are enabled.

```sql
select active_owners as guard_count,
  (select count(*) from public.store_administrators where role='owner' and revoked_at is null) as membership_count
from public.store_owner_guard;

select tgname, tgenabled from pg_trigger
where tgrelid='public.store_administrators'::regclass
  and tgname in ('store_protect_final_owner','store_protect_owner_truncate')
order by tgname;
```

## Backup and recovery procedures

- Check **Database → Backups** for the actual Supabase plan and earliest restore point. Export schema and data with the Supabase CLI database dump or PostgreSQL tooling from an authorized environment. Keep exports encrypted in restricted storage and rehearse recovery against an isolated project. Plan availability and recovery windows were not verified for this project. [Supabase database backups](https://supabase.com/docs/guides/platform/backups)
- Back up private Storage objects independently through the linked Supabase CLI or S3-compatible endpoint. Preserve bucket identifiers and object paths, and verify a sample restore. Database backups contain Storage metadata but do not restore the underlying files. [Supabase Storage downloads](https://supabase.com/docs/guides/storage/management/download-objects)
- For a faulty Netlify release, inspect the prior successful deploy for database compatibility and use **Publish Deploy** from its detail page after approval. Pin the known-good release if automatic publishing could replace it. A site rollback does not reverse Supabase changes. [Netlify deploy rollback](https://docs.netlify.com/deploy/manage-deploys/manage-deploys-overview/)
- For inventory mistakes, compare inventory history, physical stock, open reservations, production receipts, and Stripe payments. Post a reviewed compensating inventory adjustment with its reason. Preserve the original events. For payment discrepancies, compare order ID, PaymentIntent, amount, currency, refund IDs and statuses, then review verified webhook delivery before any authorized correction. Preserve the existing checkout gate throughout recovery.
