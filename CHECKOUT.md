# Production checkout handoff

Keep `CHECKOUT_ENABLED` unset or `false` until launch approval. The functions also require the currently published Netlify production deploy. Hosted Checkout does not require a Stripe publishable key.

## Deploy and verify

1. Apply [the storefront migration](supabase/migrations/202611300001_storefront.sql) to production Supabase. The five products start inactive with zero sellable inventory. Confirm each USD price and enter actual quantities or preorder capacity before activating each SKU. Keep the Supabase Data API enabled for the `public` schema. Verify anonymous and authenticated roles cannot access the four storefront tables or execute the three storefront RPCs.
2. In Netlify, verify the required variable names and scope using the dashboard filters. Set `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and `SITE_URL` for **Production / Functions** only, with no inherited values in preview, branch, or local contexts. The Supabase publishable key is optional for this server-only integration. Set `SITE_URL` to the canonical HTTPS storefront origin. Deploy with checkout closed, then verify the catalog function responds with `enabled: false` and that a direct checkout POST returns 503.
3. In live Stripe Workbench, create a **Your account / Snapshot** webhook destination with API version `2026-11-18.endive`. Its URL is the confirmed Netlify production origin followed by `/.netlify/functions/stripe-webhook`. The custom-domain URL is `https://www.cedillejewelry.com/.netlify/functions/stripe-webhook` after that domain serves the Netlify deployment. Until then, use the confirmed production Netlify site URL with the same path. The www domain served Wix when checked on November 30, 2026.

   Subscribe to `checkout.session.completed`, `checkout.session.expired`, `refund.created`, `refund.updated`, and `refund.failed`.
4. Add the destination signing secret as `STRIPE_WEBHOOK_SECRET`, then redeploy with checkout still closed. Confirm an unsigned POST returns 400 on the deployed endpoint. Check Workbench delivery diagnostics and the signing configuration before approving launch. Automated verification uses simulated signed events and must never point at production data or Stripe.
5. Confirm the shipping and pricing policy before launch. The current implementation accepts cards and US shipping addresses, uses the Supabase price as the entire charged amount, and adds no separate shipping or tax line. Canada, Mexico, expedited shipping, and destination-based tax or shipping charges need a confirmed configuration before offering them through this checkout. Enable Stripe customer receipts if desired and verify the order fulfillment workflow using the paid orders and shipping details in Supabase. Stripe Dashboard is where staff issue refunds. Refund events update the refund ledger without restocking merchandise.
6. After launch approval, set `CHECKOUT_ENABLED=true` in Production / Functions and redeploy. To close checkout again, set it to `false` and redeploy. Webhook processing stays active for sessions already created.

## Reservation recovery

Expired Stripe Checkout sessions release inventory through the webhook. Review any orders still `reserved` past the 31-minute session lifetime plus delivery time. Match the order UUID to the Checkout Session client reference or metadata in Stripe. If the session is paid or expired, resend the matching event from Workbench. If Stripe never created a session, confirm that using Stripe request logs and the order UUID, which is also the Stripe idempotency key. For a confirmed missing session, an administrator can release the hold in one transaction:

```sql
with released as (
  update public.store_orders set status = 'expired'
  where id = '<confirmed-order-uuid>'::uuid
    and status = 'reserved'
    and stripe_session is null
    and created_at < now() - interval '1 hour'
  returning sku, quantity
)
update public.store_products as product
set available = product.available + released.quantity
from released where product.sku = released.sku;
```

If Stripe's result is uncertain, leave the reservation in place until reconciled.

## Isolated verification

Run `node --test tests/store.test.mjs` with a local PGlite installation, or point `PGLITE_MODULE` at its module entry point. The test uses an in-memory PostgreSQL instance and replaces outbound requests to Stripe and Supabase with fixtures. PGlite is only a test tool and is absent from the production deployment.
