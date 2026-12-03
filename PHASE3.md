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
4. Deploy the updated Netlify site with both gates closed. In **Production / Functions**, use `SITE_URL=https://cedilleandco.com`, the existing `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, live `STRIPE_SECRET_KEY`, and `STRIPE_WEBHOOK_SECRET`. Keep the intentional `RERESEND_API_KEY` name and add `ORDER_EMAIL_FROM` as described below. Redeploy after changing Functions variables. No Stripe publishable key is needed.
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

The Phase 3C worker reads `RERESEND_API_KEY` in **Production / Functions**. Use a sending-only API key for the existing verified domain and set `ORDER_EMAIL_FROM` to the approved sender on that domain. Leave Supabase SMTP unchanged. Apply [the branded mail migration](supabase/migrations/202612010004_branded_order_mail.sql) after the bag/Orders and mail migrations, in its own SQL Editor query. It updates existing functions in place and does not change grants or create new tables. Review the [four email previews](previews/order-email.html) before enabling delivery.

The `order-mail` scheduled function sends paid, shipped, successful refund and expired-checkout emails independently of payment processing. An expired checkout produces cancellation mail only if Stripe captured an email address. Returning to the bag while the Checkout Session is still open does not send a cancellation. Old queued emails keep their original request format. The worker uses a stable idempotency key with a 20-hour retry window. Use Resend's `delivered@resend.dev` simulator or an explicitly approved internal recipient to verify sending, with customer delivery still disabled. Decide whether Stripe receipts or the branded confirmation will serve as the payment email.

After applying the branded mail SQL, run this read-only check. All three values should be true:

```sql
select
  strpos(coalesce(pg_get_functiondef(to_regprocedure(
    'public.store_record_event(text,uuid,text,jsonb,bigint)'
  )), ''), 'customer_email') > 0 as expiry_email_captured,
  strpos(coalesce(pg_get_functiondef(to_regprocedure(
    'public.store_queue_order_mail()'
  )), ''), 'Checkout canceled') > 0 as cancellation_queued,
  strpos(coalesce(pg_get_functiondef(to_regprocedure(
    'public.store_queue_order_mail()'
  )), ''), 'template_version') > 0 as branded_templates_versioned;
```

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

For direct purchase buttons, apply [the checkout catalog migration](supabase/migrations/202612030002_checkout_catalog.sql) after the Phase 3D order operations migration and before deploying the new catalog function. Run this read-only SQL to verify it:

```sql
select to_regprocedure('public.store_checkout_catalog()') as checkout_catalog,
       has_function_privilege('service_role','public.store_checkout_catalog()','EXECUTE') as server_can_execute,
       has_function_privilege('anon','public.store_checkout_catalog()','EXECUTE') as anon_can_execute;
```

Expect a function name, `true`, and `false`. Keep public checkout closed until the live webhook, Stripe key, approved shipping regions, and tax-inclusive treatment are verified.

For an explicitly approved controlled purchase, leave `CHECKOUT_ENABLED=false`. In Netlify **Production / Functions**, set `OWNER_CHECKOUT_ENABLED=true`, `OWNER_CHECKOUT_SKU` to one published test SKU, `OWNER_CHECKOUT_PRICE_CENTS` to its approved exact price, and `OWNER_CHECKOUT_ATTEMPT` to a fresh UUID v4 (generate locally with `node -p 'crypto.randomUUID()'`). Redeploy and sign in as Owner. Open the approved product in the admin editor and choose **Open controlled Stripe checkout**. This reserves one real unit and opens one reusable live session for that approval. Disable `OWNER_CHECKOUT_ENABLED` and redeploy when finished. Disabling the route does not expire a Stripe session already opened; expire an unused session in Stripe and let the signed webhook release the hold.

For public launch, after verification and final approval, set `CHECKOUT_ENABLED=true` in Production / Functions and redeploy. Use `DYNAMIC_STOREFRONT=true` to make newly published products appear automatically. Verify an in-stock product page, a sold-out item, and a reserved item before announcing launch. Leave order email disabled until approved separately.

### Phase 3D order operations and published templates

The default references are `order-confirmation` (paid), `shipping` (shipped), `refund` (successful refund), and `order-cancellation-confirmation` (explicit cancellation). The four template ID variables are optional overrides if Resend requires a resolved ID. The Owner preview calls Resend's template API, shows variables and defaults, and renders an inert sample. If the sending-only `RERESEND_API_KEY` cannot read templates, use the Resend dashboard to inspect the schema, or configure the optional server-side `RESEND_TEMPLATE_READ_API_KEY` for the Owner preview. Do not broaden the sending key or paste any key into the portal.

Keep `CHECKOUT_ENABLED=false` and `ORDER_EMAIL_ENABLED=false`. After verifying migrations 002, 003, and 004, run the complete [Phase 3D migration](supabase/migrations/202612030001_order_operations.sql) in a new production SQL Editor query. Deploy the new Netlify code only after the SQL succeeds. This migration extends the existing private orders and mail tables and retires old unsent expiry notices. Previously queued non-template messages remain private and require reconciliation in Resend before any manual send.

```sql
select to_regclass('public.store_order_history') as history,
       to_regprocedure('public.store_manage_order_mail(text,text)') as mail_tools,
       to_regprocedure('public.store_record_mail_result(text,integer,text,text)') as mail_results;

select c.relname, c.relrowsecurity,
       has_table_privilege('anon', c.oid, 'SELECT') as anonymous_read,
       has_table_privilege('authenticated', c.oid, 'SELECT') as authenticated_direct_read
from pg_class c
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in ('store_orders','store_order_mail','store_order_history');
```

Expect three present objects, RLS enabled on all three tables, and no direct anonymous or authenticated table reads. Use an Owner session to open Orders and Email templates after deploying.

Use the four Resend template IDs or aliases in `RESEND_ORDER_TEMPLATE_ID`, `RESEND_SHIPPING_TEMPLATE_ID`, `RESEND_REFUND_TEMPLATE_ID`, and `RESEND_CANCELLATION_TEMPLATE_ID`. Set `ORDER_EMAIL_TEMPLATE_MAP` to JSON mapping each published variable name to its matching field. Its outer keys are `paid`, `shipped`, `refund`, and `canceled`. For example, `{"paid":{"ACTUAL_REFERENCE_NAME":"order_number"}}` is a syntax example and the placeholder must be replaced. Use an empty object for a template verified to require no variables. Keep `RERESEND_API_KEY` and `ORDER_EMAIL_FROM` in Production / Functions, and set `ORDER_EMAIL_TEST_TO` to one approved internal address or `delivered@resend.dev`. Test sends are explicitly initiated by an Owner and labeled TEST.

The available mapping fields are listed in [the adapter](netlify/lib/resend-templates.mjs). Confirm required fields and defaults in Resend before enabling sends. The Orders portal links to the published Resend preview and shows sample data. The legacy local HTML samples above are not the approved Resend designs. The template API accepts strings and numbers. Multi-item orders use one plain-text item summary, and one optional image URL is available if that image is publicly accessible. Let approved templates supply optional defaults or separate layouts for their conditional sections. The portal stores Resend acceptance, not inbox delivery. Use the Resend dashboard for delivered, bounced, or delayed status.

Cancellation requires confirmation and is available for an already expired unpaid reservation or an unshipped paid order. To cancel an open unpaid reservation, first expire its Stripe Checkout Session in Stripe and wait for the signed expiry event to release stock. Expiry itself sends no cancellation email. Canceling a paid order neither issues a refund nor changes sellable inventory. Review remaining net payment in Stripe. Confirm shipment only after the package is in the carrier's hands. Labels are purchased manually.

- [ ] Apply and verify both SQL files, then deploy with checkout and mail closed.
- [ ] Confirm live Owner access, authorized product editing logic, published catalog and private images, bag layout, and Orders privacy with approved records.
- [ ] Verify the live restricted Stripe key, destination subscriptions, signature handling and scheduled mail configuration.
- [ ] Approve a destination list and the tax calculation, registration and reporting process.
- [ ] Obtain explicit approval for any live charge, refund, or production inventory verification. Only enable public checkout after launch approval.
