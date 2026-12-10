# File change inventory

Relative to archive `1828ae8`; generated `dist/` is ignored and rebuilt locally. Original product/collection HTML source files listed as removed are replaced by catalog-generated pages at the same public URLs.

## Removed from active source

- `ADMIN.md`
- `CATALOG.md`
- `CHECKOUT.md`
- `PHASE3.md`
- `PHASE6A.md`
- `admin-shell.html`
- `atelier.html`
- `bag.html`
- `botanicals.html`
- `css/admin.css`
- `fortuna.html`
- `js/admin-finance.js`
- `js/admin-inventory-valuation.js`
- `js/admin-order-mail.js`
- `js/admin-orders.js`
- `js/admin-production.js`
- `js/admin-products.js`
- `js/admin-profitability.js`
- `js/admin.js`
- `js/shopping-bag.js`
- `majora.html`
- `netlify/functions/admin-access.mjs`
- `netlify/functions/admin-finance.mjs`
- `netlify/functions/admin-inventory-valuation.mjs`
- `netlify/functions/admin-order-mail.mjs`
- `netlify/functions/admin-orders.mjs`
- `netlify/functions/admin-production.mjs`
- `netlify/functions/admin-products.mjs`
- `netlify/functions/owner-checkout.mjs`
- `netlify/functions/store-catalog.mjs`
- `netlify/functions/store-checkout.mjs`
- `netlify/functions/store-photo.mjs`
- `netlify/functions/storefront.mjs`
- `netlify/lib/admin.mjs`
- `netlify/lib/order-email-template.mjs`
- `netlify/lib/product-images.mjs`
- `netlify/lib/store.mjs`
- `olea.html`
- `peridotstuds.html`
- `shop.html`
- `supabase/migrations/202611300001_storefront.sql`
- `supabase/migrations/202611300002_admin_foundation.sql`
- `supabase/migrations/202611300003_catalog.sql`
- `supabase/migrations/202611300004_import_legacy_catalog.sql`
- `supabase/migrations/202612010001_admin_password_only.sql`
- `supabase/migrations/202612010002_bag_orders.sql`
- `supabase/migrations/202612010003_order_mail.sql`
- `supabase/migrations/202612010004_branded_order_mail.sql`
- `supabase/migrations/202612030001_order_operations.sql`
- `supabase/migrations/202612030002_checkout_catalog.sql`
- `supabase/migrations/202612030003_inventory_valuation.sql`
- `supabase/migrations/202612030004_paid_order_cost_snapshots.sql`
- `supabase/migrations/202612040001_financial_reports.sql`
- `supabase/migrations/202612040002_production_operations.sql`
- `supabase/migrations/202612040003_protect_final_owner.sql`
- `tests/admin-orders.test.mjs`
- `tests/admin-recovery.test.mjs`
- `tests/admin.test.mjs`
- `tests/catalog-ui.test.mjs`
- `tests/catalog.test.mjs`
- `tests/resend-templates.test.mjs`
- `tests/shopping-bag.test.mjs`
- `tests/store.test.mjs`
- `wisteria.html`

## Modified

- `.env.example`
- `.gitignore`
- `collections.html`
- `css/style.css`
- `js/main.js`
- `netlify.toml`
- `netlify/functions/order-mail.mjs`
- `netlify/functions/stripe-webhook.mjs`
- `netlify/lib/resend-templates.mjs`
- `package-lock.json`
- `package.json`

## Added

- `README.md`
- `assets/products/wisteria-1.webp`
- `assets/products/wisteria-2.webp`
- `data/products.json`
- `docs/LEGACY-SCHEMA-REFERENCE.md`
- `docs/MIGRATION-REVIEW.md`
- `docs/POLICY-PROPOSALS.md`
- `docs/SUPABASE-PRESERVATION.md`
- `netlify/lib/delivery-store.mjs`
- `netlify/lib/email-delivery.mjs`
- `netlify/lib/payment-confirmation.mjs`
- `netlify/lib/services.mjs`
- `scripts/build.mjs`
- `scripts/catalog.mjs`
- `scripts/preview.mjs`
- `scripts/transactional-email.mjs`
- `templates/atelier.html`
- `templates/botanicals.html`
- `templates/product-policies.html`
- `templates/product.html`
- `templates/shop.html`
- `tests/email.test.mjs`
- `tests/storefront.test.mjs`

## Dependency and Function summary

Removed direct dependency: `@supabase/supabase-js` and its unused dependency tree. Added direct dependency: `@netlify/blobs` (11.1.12), approved for durable email records. No Stripe or Resend SDK is needed; server-side requests use Node fetch.

Retained and rewritten Functions: `stripe-webhook.mjs`, `order-mail.mjs` (five-minute scheduled retry worker).

Removed Functions: `admin-access`, `admin-finance`, `admin-inventory-valuation`, `admin-order-mail`, `admin-orders`, `admin-production`, `admin-products`, `owner-checkout`, `store-catalog`, `store-checkout`, `store-photo`, `storefront`.
