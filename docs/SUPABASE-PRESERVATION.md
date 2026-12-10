# Supabase preservation and retirement

Do not delete, pause, disable authentication, drop tables, empty buckets, run migration resets, or revoke credentials on the live project as part of this local implementation. Nothing in this task has modified the live project. The code archive protects implementation, not business data. Live backups and a restore check are still required.

## Existing architecture identified in source

The complete migrations remain on `archive/pre-simplification-2026-12-09`. [Historical table declarations](LEGACY-SCHEMA-REFERENCE.md) document the initial table fields; consult the full archived ALTER statements for the final source-defined schema. The actual live schema could include subsequent changes that are not in Git.

| Tables / area | Purpose and relationships |
| --- | --- |
| `store_products`, `store_collections` | SKU/slug, names, USD cents, active/archived status, stock, one-of-a-kind flag, descriptions/specifications, SEO and JSON photo keys. Collections reference Botanicals, Heirloom and Atelier. |
| `store_orders` (including `bag_items` JSON snapshots) | Reservations, purchased items and price snapshots, Stripe Session/payment intent identifiers, paid/expired states, customer delivery data; later migrations add fulfillment, cancellation, discounts, tax/shipping and related financial details. |
| `store_events`, `store_refunds` | Stripe event deduplication and refund state keyed to orders. |
| `store_administrators`, `store_owner_guard`, `auth.users` | Administrator role/access and protected final-owner logic. Authentication and public records are distinct. |
| `store_product_costs`, `store_inventory_changes`, `store_order_cost_snapshots` | Product costs, actor-linked stock history and immutable cost history for paid orders. |
| `store_order_history`, `store_order_mail` | Order state audit history and claimed/pending/sent email requests, attempts/provider results. Preserve undelivered work. |
| `store_expenses` | Financial reports' operating expenses and categories. |
| `store_vendors`, `store_production_orders`, `store_production_items` | Vendor/manufacturing jobs and product/component requirements. |
| `store_production_receipts`, `store_production_history` | Receiving/QC/progress and manufacturing audit history. |
| `store_retired_photos` | Retired photo object keys and cleanup state. |
| `storage.buckets`, `storage.objects` | Private `store-product-images` bucket and its object metadata. Source-defined upload limit 2 MiB; JPEG, WebP and PNG. Database metadata is not the file contents. |

Tables use row-level security and server-side RPCs. The old Netlify server credential called privileged RPCs; the browser administrator used Supabase authentication and server checks. Old storefront rendering queried `store_public_products`, and uploaded photo references were served through `store-photo` from the private bucket. Financial, inventory, owner-guard, production and mail RPCs are in the archived migrations; none are called by the replacement.

No private CAD/document bucket is defined in these migrations. This does **not** establish that none exists live. Inventory all live buckets and private documents. None belong in the public repository or assets directory.

## Public information dependency audit

The five repository products and their existing photographs are local already. The new catalog preserves them and requires no Supabase connection. The old dynamic catalog could override these details or add products: source alone cannot tell which entries were used live. Compare every live `store_products` row and photo reference with `data/products.json`. Also compare original slugs, active/archived flags, retail prices, production timeframes and availability to avoid relaunching an unavailable item.

`images[].key` values matching UUID image filenames refer to private bucket uploads. `/assets/...` keys already reference the repository. Identify all database-hosted public photo keys, obtain authorization for public use, download those objects privately, and copy only approved jewelry photographs into `assets/` after removing identifying metadata and optimizing appropriate web-sized derivatives. Keep private originals encrypted. Update the catalog with local URLs and alt text. Never copy an entire bucket into public assets. Existing Fleur photos do not establish its product specifications/price; obtain its real catalog data if needed.

Record reconciliation counts and signed-off differences privately, without including customer data in Git. Do not approve deployment until every necessary live product and public photo has been accounted for. This task could not perform that live reconciliation because no connected Supabase data/credentials were available.

## Secure backup procedure

Use the current [Supabase CLI backup/restore guide](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore) for role, schema and data exports, and its restore steps in a separate private destination. Review exclusions for managed schemas and required auth/storage metadata. A database backup does not contain Storage object files; those require a separate download. [Supabase backup limitations](https://supabase.com/docs/guides/platform/backups).

1. Create an encrypted backup location outside this repository, with access restricted to the owner. Use a password manager for the database connection and API credentials; do not place them in commands, shell history, Git, logs, or screenshots. Use a CLI linked session or secure environment/PGPASSFILE consistent with the current CLI documentation. Do not store plaintext exports in shared/cloud-public folders.
2. Export the live schema, roles/permissions and all business table data. Include authentication records and provider configuration as permitted, storage metadata, and private business artifacts. Check current CLI managed-schema exclusions rather than assuming a default export includes all auth identities. Preserve environment/configuration references and migration history privately.
3. Download **all** Storage file contents through authenticated Supabase tools, including private buckets, into the encrypted backup. Preserve bucket/path structure and metadata. Database rows referencing storage do not back up the actual bytes. Do not delete a source object after downloading it.
4. Record per-table row counts and per-bucket object counts, sizes and checksums privately. Encrypt backups, keep a second access-controlled off-device copy, and test decryption. Include historical orders/refunds, expenses, cost snapshots, stock changes, manufacturing/QC, vendor and mail audit records.
5. Test restore into an isolated private database/storage environment. Compare counts, foreign keys, representative records and downloaded file checksums. Verify both business data and auth metadata as applicable. Do not overwrite the live project to test a backup.
6. Reconcile live public products/photos with this catalog, old outstanding Checkout Sessions with Stripe, and pending/uncertain old email jobs with Resend before cutover. Do not blindly copy old mail jobs into the new ledger or resend them. Keep all historical data private even after Notion records are created manually.
7. Obtain explicit migration/deployment approval. Leave Supabase and its Netlify variables intact while the old site or rollback still uses them. After a verified approved replacement, remove only obsolete runtime variables. Project/table/storage/auth deletion still needs separate explicit approval after backup verification and retention decisions.

Backups must not enter Git, including the archive branch. `.gitignore` provides extra guards for common backup locations/formats, but it is not a privacy boundary: inspect filenames and staged diffs before committing any data. The code archive contains no new database export or credentials.

## Rollback

Keep the archive and old environment settings privately recoverable. An approved rollback can rebuild the archive implementation only while its live database/schema/storage and credentials remain available. Changing the public website back does not undo payments or emails. Reconcile Stripe and email delivery records before any cutover in either direction. Preserve the new Blobs sent tombstones across deploys to prevent duplicate confirmations on event replays.
