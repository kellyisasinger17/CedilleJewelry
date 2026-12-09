# Migration review — December 9, 2026

Local review implementation only. Do not deploy until the preservation checklist, approved Payment Links, production disclosure, templates, policies, and migration are approved. The live Supabase project, live Netlify environment, Stripe configuration, and published Resend templates have not been changed.

## Preserved implementation

Archive: `archive/pre-simplification-2026-12-09`, commit `1828ae8`. This includes all 15 migrations, prior admin/store/cart code, prior tests/docs, and the ivory background changes. Working migration branch: `simplify/stripe-payment-links`. The archival branch is local; push it to the existing private remote or make an encrypted Git backup before relying on it as an off-device backup. Do not push customer exports.

All five original repository products, their existing prices, descriptions, specifications, URLs and photos are retained. Lossless WebP derivatives are used only when smaller, with decoded pixels verified identical; original photo files remain intact. The small existing product-photo set changed from 728,555 to 725,683 bytes (0.4%); these photographs were already compact. Prices are $285 MAJORA, $320 WISTERIA, $320 OLEA, $250 FORTUNA, $795 Peridot. The Botanicals timeframe is the pre-existing published “10–14 business days”; reconfirm it before launch. No new lead time, price, stock quantity or Payment Link was invented. Unknown care instructions/specifications remain null.

**Preservation gate still open:** the live database and private storage were not accessed. Products or photos added through the old portal may differ from the original repository. Complete the reconciliation in SUPABASE-PRESERVATION.md before approving deployment. Existing unused public Fleur photographs are retained as assets; there is insufficient information here to invent a Fleur product listing.

The exact [file and Function change inventory](FILE-CHANGES.md) lists removed, modified and added files, and dependency changes.

## Resulting architecture

`npm run build` generates static HTML from `data/products.json` and the existing layouts, plus sitemap and robots files. There is no browser catalog request and no runtime Supabase dependency. Public files are explicitly allowlisted into `dist`; docs, private email inputs, server source and the catalog source do not get published. No framework or CMS was added.

Heirloom is supported with an empty collection page, since no existing Heirloom products were supplied. New products need photographs and a catalog entry, not a new hand-written page. Existing `/products/<slug>` URLs redirect to the generated HTML URL. Additional live slugs must be reconciled against Supabase before launch.

The intentional `RERESEND_API_KEY` name is preserved. Templates are referenced by their existing aliases and never created or modified. Shipping/refund/cancellation messages are manual, with a local API tool; there is no public manual-mail endpoint. Notion remains entirely independent.

## Catalog editing

Each entry includes `name`, `sku`, `slug`, `collection`, `descriptionHtml`, `priceCents`, `currency`, `photographs` (local URL, descriptive alt, optional dimensions), `metal`, `gemstones`, `dimensions`, `careInstructions`, `details`, `salesModel`, `productionLeadTime`, `availability`, `purchasingPaused`, `paymentLink`, `paymentLinkApproved`, `stripePaymentLinkId`, `inventoryLimitVerified`, `seoTitle`, `seoDescription`.

Use collections `botanicals`, `heirloom`, or `atelier`; sales models `made_to_order`, `ready_to_ship`, or `one_of_a_kind`; availability `available`, `made_to_order`, `coming_soon`, `temporarily_unavailable`, or `sold_out`. Botanicals must be made to order. Descriptions are trusted repository HTML; never paste unreviewed customer input. Keep private files out of `assets/`, since everything there is public.

- **Add a product:** copy an entry, choose unique SKU and slug, add optimized approved public photos under `assets/`, enter real specifications and SEO text, use null for unknown optional fields, run build and tests, inspect the generated page. No inventory count is required for made-to-order pieces.
- **Update price:** create/update the correct live Stripe price and its Payment Link; verify currency, tax and shipping configuration. Update `priceCents` to the displayed retail amount in cents. Confirm the displayed total agrees with the approved business pricing policy and Stripe. Rebuild/review before deployment. The webhook uses Stripe's actual paid amount, never the catalog display amount.
- **Add a link:** paste an approved live `https://buy.stripe.com/...` link; set `paymentLinkApproved: true` and its actual `stripePaymentLinkId` (`plink_...`). Confirm its Stripe product/price matches the entry. For made-to-order, configure Payment Link metadata `production_lead_time` with the approved timeframe; it is copied into Checkout Sessions and supplies an immutable purchase-time email disclosure. Keep the website and new-checkout metadata synchronized when the timeframe changes.
- **Pause:** deactivate the Payment Link in Stripe first, review any already-open Sessions, then set `purchasingPaused: true` or availability `temporarily_unavailable`. Rebuild. Hiding a website link does not deactivate a shared Stripe link or guarantee termination of previously opened Sessions.
- **Sold out:** deactivate the Stripe link and review open Sessions, then set availability `sold_out`. Keep the product entry, page and photos for SEO/portfolio use.

A valid URL alone does not establish approval or that a link is live/active in Stripe. No approved links were supplied; all five Purchase buttons are disabled. Automated tests use isolated example URLs only.

## Stripe configuration still required

Configure live Payment Links yourself before enabling them. Collect email, billing and shipping addresses, set allowed shipping destinations/rates, tax treatment consistent with the approved pricing policy, receipts, and a return redirect to `https://cedilleandco.com/thanks.html?checkout=returned`. That page intentionally makes no payment-status claim. Set quantities deliberately and disable customer quantity adjustment when appropriate. Avoid delayed payment methods for scarce pieces unless the inventory behavior is verified.

Stripe documents Payment Link completed-session limits and automatic deactivation: [Stripe purchase limits](https://docs.stripe.com/payment-links/customize). For the one-of-a-kind Peridot piece, quantity must be one and the completed-session limit must be one. This documentation alone does not establish a guarantee about simultaneous already-open checkouts or delayed settlement. No concurrent live checkout test or actual charge was performed. All ready-to-ship/one-of-a-kind products remain gated behind `inventoryLimitVerified: false`. Keep them disabled until Stripe confirms the required behavior for your configuration. If the limit is insufficient, the minimal alternative is a manually issued individual Stripe invoice/payment request after confirming availability; obtain approval before enabling that sales workflow. Never rely on editing a sold-out label after payment to prevent overselling.

Create a live webhook endpoint at `/.netlify/functions/stripe-webhook`, subscribed to `checkout.session.completed` and `checkout.session.async_payment_succeeded`. Use the corresponding signing secret. The function verifies the original body and timestamp, retrieves the Session and actual line item from Stripe, and sends only after confirmed payment. Existing custom-checkout metadata is not required. A restricted live Stripe key needs read access to Checkout Sessions and line items; the local refund email tool also needs refund read access. No code creates charges, refunds or Checkout Sessions.

## Branded email configuration and operation

Required Functions variables: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `RERESEND_API_KEY`, `SITE_URL`, `ORDER_EMAIL_FROM`, `ORDER_EMAIL_TEMPLATE_MAP`, `ORDER_EMAIL_ENABLED`. Set the enable flag only after review. SITE_URL is also used during the build. Sender and exact published-template variable mapping are necessary in addition to provider keys. Optional template-ID overrides and a separate template read key are listed in `.env.example`. Netlify provides Blobs credentials within deployed Functions; do not add a Netlify access token to frontend files.

The existing template aliases remain `order-confirmation`, `shipping`, `refund`, and `order-cancellation-confirmation`. Existing published template contents/schemas have not been retrieved: no Resend credentials are available locally. Keep automatic email disabled until mapping is verified. The supported `paid` source fields include `order_number`, `order_date`, `customer_name`, `customer_email`, `items`, `total_paid_cents`, `currency`, `first_product_image`, `production_lead_time`, `stripe_session_id`, and `payment_intent`. `items` also includes the production timeframe, so it reaches the existing template without requiring a new template design. Verify that the published order template displays the mapped items field. Preserve the variable's exact spelling/type. Monetary source fields ending in `_cents` are integers; confirm the published template expects those units.

For example, if and only if the published template really defines `ORDER_ID` and `ITEMS`, its mapping would include `{"paid":{"ORDER_ID":"order_number","ITEMS":"items"}}`. This is an illustration, not a proposed actual schema. Use the read-only command below to inspect each real schema first.

```sh
node --env-file=/secure/path/email.env scripts/transactional-email.mjs paid
node --env-file=/secure/path/email.env scripts/transactional-email.mjs shipped /secure/path/shipment.json
# The preceding command validates only. --send explicitly sends the real message:
node --env-file=/secure/path/email.env scripts/transactional-email.mjs shipped /secure/path/shipment.json --send
```

The private JSON contains `to`, stable `reference`, and `fields`. For shipping, fields normally include customer/order information plus carrier, tracking number and tracking URL, according to the published mapping. Refund uses an actual successful Stripe `re_...` reference and matching refund amount/currency; the tool reads that refund before sending. Canceled uses an order-related stable reference and approved cancellation reason. Process financial actions in Stripe beforehand. These commands only read Stripe and send email. Store inputs outside the repository. Never paste credentials into commands, commits or screenshots.

Manual sends use a private local ledger (`~/.cedille-email-ledger`, or `CEDILLE_EMAIL_LEDGER_DIR`) and a stable Resend key. A second attempt with the same reference is refused even after 24 hours. After a failed/uncertain attempt, inspect the ledger and Resend delivery history before any explicit recovery. Do not casually delete a ledger file. Back up this ledger privately. Actual customer emailing was not performed during development.

The Resend documentation establishes API/CLI sending with populated published-template variables, but does not establish the requested dashboard-only send flow: [Using Templates](https://resend.com/docs/dashboard/templates/introduction). The local tool is the supported fallback here. It can inspect templates and send them without altering branding or template content.

## Delivery safety and limitations

Netlify Blobs was explicitly approved in this conversation for email records. The site-wide `order-email-delivery` store persists across deploys. Conditional writes acquire an exclusive short lease. Stored requests provide stable payloads on retries; the idempotency key is derived from the Checkout Session, so multiple webhook event IDs for the same purchase share a record. Successful acceptance retains a small permanent tombstone and removes customer name/email/body. Pending records contain the minimal email request and should be treated as private customer data. No addresses, CAD or financial documents are stored there. Keep access limited to authorized site operators and do not export records into Git.

Resend keys expire after 24 hours: [Resend idempotency](https://resend.com/docs/dashboard/emails/idempotency-keys). The worker retries at five-minute intervals and refuses automatic attempts more than 20 hours after the first attempt. Such ambiguous records become `manual_review`; reconcile them against Resend and Stripe before taking action. Never delete sent tombstones: doing so permits a late replay to email again. Stripe metadata alone does not provide an atomic delivery lock. Blobs provides conditional writes: [Netlify Blobs](https://docs.netlify.com/build/data-and-storage/netlify-blobs/).

A successful Resend API acceptance is not proof of inbox delivery. Check Resend for bounces, suppression and delivery failures; correct recipient issues only after reconciliation. Automatic resend of a permanent bounce would be inappropriate. Watch worker failures and `manual_review` records. Stripe retries missing/failed webhook processing; the worker covers records already prepared if event retries stop. Records that could not be prepared still require Stripe replay after configuration is corrected. Extremely delayed failures can require manual action. Review pending records daily and after outages; the simple worker scans delivery keys, so revisit its runtime/scale as volume grows.

## Netlify retirement and deployment sequence

1. Back up/reconcile Supabase, including database-added products, storage, historical orders, and undelivered old email jobs. Old reserved Checkout Sessions and jobs must be reconciled before disabling their functions; do not lose existing customer confirmations.
2. Review policies, catalog, prices, production times, Payment Links, scarce-item safeguards and existing template mappings. Verify Blobs access and costs in the existing Netlify account.
3. Run `npm ci`, `npm run build`, and `npm test`. Review `dist` locally at desktop/tablet/mobile sizes. Use mocks for payment/email tests. No real payment, refund or customer email is required.
4. Obtain explicit migration/deployment approval. No deployment has been performed by this task.
5. Only after the replacement deploy is approved and verified, remove obsolete Netlify variables: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `CHECKOUT_ENABLED`, all `OWNER_CHECKOUT_*`, `DYNAMIC_STOREFRONT`, `ORDER_EMAIL_TEST_TO`, and obsolete administrator settings if present. Keep variables needed by the retained email implementation. Do not remove anything still needed by the current deployment or a planned rollback.
6. Preserve an encrypted backup and a deliberate rollback plan. Later Supabase project/table/bucket/auth deletion requires separate explicit approval, even after replacement approval. No destructive database operations are included here.

## Validation status and maintenance

Automated Node tests cover local public targets/photos, catalog state/price preservation, disabled and allowed Payment Link cases, collections, metadata, sitemap exclusions, no retired public source, original mobile background rules, webhook signatures, production/live checks, delayed success, Stripe-derived content, concurrent attempts, late duplicate events, failed sends, post-send storage failure and recovery, Resend alias/API key behavior. All payment/email integrations are mocks. Final automated run: 18 tests passed, 0 failed. The production static build succeeded. Read-only HTTP checks verified all 17 generated HTML pages, retired admin/function 404 behavior, and the Bag redirect to Shop. `git diff --check` passed. The final dependency audit reported 0 vulnerabilities.

Local browser automation was unavailable (no enabled browser; native Chrome access failed), so visual verification at desktop/tablet/mobile widths and keyboard operation are still required before launch. Netlify hosted Functions/Blobs and actual published-template compatibility also remain manual integration gates. Existing Bootstrap responsive navigation and gallery script are retained, with no Bag injection. No database migration is part of the build.

Estimated maintenance at low volume: roughly 15–30 minutes weekly to review email/hosting alerts and pending records, plus catalog/photo/price changes as needed and a monthly dependency/security check. Fulfillment and business records remain manual in Stripe/Notion. Exact costs and workload depend on sales volume and Netlify plan; none were assumed.
