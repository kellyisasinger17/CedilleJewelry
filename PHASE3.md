# Phase 3 checkout rollout

Keep `CHECKOUT_ENABLED=false` and `ORDER_EMAIL_ENABLED=false` in the published Netlify production Functions environment until verified and approved. Applying SQL files does not deploy Netlify code, and deploying Netlify code does not apply SQL.

## Audit and deployment order

The production Owner login is confirmed by the site owner. The Phase 3B public audit found the live shop, zero products returned by the public catalog, and a checkout POST reporting “Checkout is closed.” The bag page and Netlify Orders endpoint returned 404. The production Supabase Data API returned `404 PGRST202` for the read-only order-list RPC, so query the database directly before deciding whether to apply the migration or investigate the API schema cache. The webhook returned 405 to GET and 503 to an unsigned POST. The preceding repository schema supports published catalog records, private image storage, inventory adjustments, single-item holds, signed webhook events and refund records. The isolated Peridot fixture exercises publication, server-rendered shop synchronization, images, inventory and administrator permissions. A signed-in production inventory or publishing test and Stripe restricted-key connectivity were not performed.

1. In the SQL Editor for the production Supabase project used by Netlify, verify the preceding storefront, administrator, catalog, import, and password-only migrations are present. Check the Phase 2 catalog using a confirmed existing public SKU before enabling the dynamic storefront. Keep actual inventory and publication unchanged until its values are approved.
2. Run the complete [bag and Orders SQL](supabase/migrations/202612010002_bag_orders.sql) in its own query, including the transaction delimiters. It extends existing orders, preserves legacy snapshots and updates the checkout event and inventory RPCs. Run the complete [transactional mail SQL](supabase/migrations/202612010003_order_mail.sql) in a second query. It adds a private mail outbox and triggers for future events. Stop on the first error and check the resulting schema before retrying. These files were applied to isolated test fixtures only.
3. Run these read-only checks:

   ```sql
   select to_regprocedure('public.store_reserve_bag(uuid,jsonb)') as reserve,
          to_regprocedure('public.store_release_unattached(uuid)') as release,
          to_regprocedure('public.store_manage_order(text,uuid,jsonb)') as manage_orders,
          to_regprocedure('public.store_claim_order_mail()') as claim_mail,
          to_regclass('public.store_order_mail') as mail_outbox;

   select table_name, column_name
   from information_schema.columns
   where table_schema = 'public' and table_name = 'store_orders'
     and column_name in ('bag_items','amount_paid','tax_amount','discount_amount',
                         'shipping_amount','fulfillment','carrier','tracking','admin_notes')
   order by column_name;

   select c.relname, c.relrowsecurity,
          has_table_privilege('anon',c.oid,'SELECT') as anon_select,
          has_table_privilege('authenticated',c.oid,'SELECT') as authenticated_select
   from pg_class c
   join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname in ('store_orders','store_order_mail','store_refunds');

   select event_object_table, trigger_name
   from information_schema.triggers
   where trigger_name in ('store_order_mail_transition','store_order_mail_refund')
   order by trigger_name;
   ```

   Expect five non-null object names, nine new order columns, RLS enabled with both SELECT flags false on all three private tables, and the order and refund triggers. The refund trigger appears for both insert and update in the trigger view.
4. Deploy the updated Netlify site with both gates closed. In **Production / Functions**, use `SITE_URL=https://cedilleandco.com`, the existing `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, and live `STRIPE_SECRET_KEY`. Add `STRIPE_WEBHOOK_SECRET`, `RESEND_API_KEY`, and `ORDER_EMAIL_FROM` as described below. Redeploy after changing Functions variables. No Stripe publishable key is needed.
5. Sign in as Owner, verify Products and private photos, and open [Orders](https://cedilleandco.com/admin?section=orders). Check that anonymous order endpoint requests cannot read data, the shopping bag shows current prices for an approved in-stock product, and checkout is disabled. Verify on a narrow screen and with keyboard navigation.

## Stripe

The existing production webhook URL is **`https://cedilleandco.com/.netlify/functions/stripe-webhook`**. Register that URL in live **Stripe Workbench → Webhooks → Create event destination**. Choose **Your account → Snapshot** and API version **`2026-11-18.endive`**, then subscribe to:

- `checkout.session.completed`
- `checkout.session.expired`
- `refund.created`
- `refund.updated`
- `refund.failed`

Card payments are the only configured payment method, so delayed-payment events are not needed. The public production route returned 503 to an unsigned POST during the audit, so signing readiness remains unverified. Copy the destination's signing secret into production `STRIPE_WEBHOOK_SECRET` and redeploy with checkout closed. An unsigned POST should return 400 after the secret is configured. Confirm delivery and signature processing separately from the public route check.

For a live restricted key, allow Checkout Sessions write access for creation and read access for retry lookup, and Payment Intents read access for refund reconciliation. Use the minimum Stripe permissions that satisfy those calls. Before creating any session, validate read-only connectivity by requesting `GET /v1/checkout/sessions?limit=1` from a trusted server process using the same restricted key and inspect only the HTTP status. A successful read verifies connectivity and scopes for that read, while creation and Payment Intent permissions still need confirmation. Staff issue refunds manually in Stripe Dashboard. No refund is initiated by the portal.

The Checkout Session allows US shipping addresses and uses the displayed USD prices as the final card charge. It adds no standard shipping charge. Automatic tax is disabled, so the order shows the tax breakdown as unrecorded. Before launch, confirm approved destinations and have the business's tax adviser determine registration, sourcing, and rates by shipping destination. Choose how the tax-inclusive amount will be calculated, recorded and remitted, including any registration, filing, or service fees. Do not use the NYC rate as a federal default. If approval covers a narrower region than Stripe's US country restriction, add destination enforcement before launch. Paid Stripe Tax is not enabled.

## Transactional mail and reconciliation

The production Netlify variable is currently named `RERESEND_API_KEY` (reported by the site owner). The mail worker reads `RESEND_API_KEY`; add the correctly named variable in **Production / Functions** and redeploy before verifying delivery. Keep the credential value private.

In Resend, use a sending-only API key for the existing verified domain. Store it as `RESEND_API_KEY` and set `ORDER_EMAIL_FROM` to the approved sender on that domain. Leave the existing Supabase SMTP configuration alone. The `order-mail` scheduled function sends queued paid, shipped, and successful refund emails independently of payment processing. It uses a stable idempotency key, leases each job, and stops automatic retries after 20 hours to stay within Resend's 24-hour deduplication window. Verify the sender and actual delivery with approved recipients before enabling `ORDER_EMAIL_ENABLED`. Avoid enabling both Stripe payment receipts and Resend confirmations if you want one payment email.

```sql
select id, created_at, stripe_session
from public.store_orders
where status = 'reserved' and created_at < now() - interval '40 minutes'
order by created_at;

select id, attempts, queued_at, next_attempt_at
from public.store_order_mail
where sent_at is null
order by queued_at;
```

A cancel redirect leaves the Stripe session open. The customer can retry the same bag until expiry, and the signed expiry event releases the full reservation once. If an older hold persists, check the Checkout Session and Stripe request logs using the order UUID. Replay the canonical event for paid or expired sessions. If Stripe definitively never created a session, a project maintainer can release a single unattached bag order with `select public.store_release_unattached('<confirmed-order-uuid>'::uuid);`. If payment is uncertain, retain the hold. For mail older than 20 hours, confirm the Resend delivery record before sending anything manually. Refund events never return stock to inventory.

## Launch checklist

- [ ] Apply and verify both SQL files, then deploy with checkout and mail closed.
- [ ] Confirm live Owner access, authorized product editing logic, published catalog and private images, bag layout, and Orders privacy with approved records.
- [ ] Verify the live restricted Stripe key, destination subscriptions, signature handling and scheduled mail configuration.
- [ ] Approve a destination list and the tax calculation, registration and reporting process.
- [ ] Obtain explicit approval for any live charge, refund, or production inventory verification. Only enable public checkout after launch approval.
