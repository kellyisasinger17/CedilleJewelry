# Phase 2 catalog setup

## Deploy and verify

1. Review the live schema and Auth configuration against [Phase 1](ADMIN.md). Apply [the catalog migration](supabase/migrations/202611300003_catalog.sql), followed by [the legacy import](supabase/migrations/202611300004_import_legacy_catalog.sql). The import populates missing catalog details and preserves existing prices, quantities and publication state. The five products seeded by Phase 1 remain drafts with zero available units. If any were already active, review them before cutover.
2. In Supabase Storage, confirm `store-product-images` is private, has a 2 MB limit, and accepts JPEG, PNG, and WebP. The migration sets these options and restricts direct access for anonymous and authenticated callers. The Netlify photo function serves an uploaded image publicly only while a published product references it. The storefront and admin photo responses use `no-store`.
3. Deploy to the confirmed production Netlify site with the [Phase 1 variables](ADMIN.md) in **Production / Functions** and `SITE_URL` set to its canonical HTTPS origin. Keep `CHECKOUT_ENABLED=false` and leave `DYNAMIC_STOREFRONT=false` initially. The existing static pages remain visible while you review the imported drafts. The admin workflow can operate in this period. Phase 2 requires no Stripe changes.
4. Sign in as the approved Owner with email and password. Open the Peridot draft and verify the existing description, jewelry details, photos, and USD price. Verify an Administrator can edit products and has no production-cost field. Confirm the actual sellable quantities or production capacity and which imported items should be published before adjusting inventory or publishing them.
5. After reviewing and approving the catalog, publish the approved listings and set `DYNAMIC_STOREFRONT=true` in **Production / Functions**, then redeploy once. Records still in draft or archived are excluded from the dynamic catalog. Verify the live Shop All and collection pages, product URLs, `/sitemap.xml`, a published product photo, and a private draft photo. Confirm checkout still rejects session creation. Routine edits after this cutover require no redeploy.

## Create and publish a product

1. Sign in at `/admin`. Under **Create a draft or duplicate the selected product**, enter a name, unique internal SKU, unique URL slug, and retail price. **Duplicate selected** copies public details and photos into a draft and starts it at zero stock. It leaves private costs with the original record. SKUs and URLs are stable after creation.
2. Open the product and assign a collection, update its copy, jewelry specifications, price, and SEO fields. The Owner may enter a private per-unit cost in USD and cost notes.
3. Add photos and write meaningful alternative text. Use **Make primary** or the move buttons to control order. Replace or remove photos as needed. The editor resizes new uploads to a maximum of 1,600 pixels on the longest side. For imported photos, **Copy existing photos to private storage** uploads optimized copies while keeping the original alt text and sequence. Existing asset URLs were publicly distributed with the static site and may remain accessible separately.
4. Select **Save changes** and **Preview draft**. Inventory has its own form. Enter a positive or negative quantity with a reason. The editor shows available and reserved stock and the 50 latest adjustments. A one-of-a-kind product permits at most one unit across available and reserved stock. A zero-stock published product remains visible as sold out.
5. Select **Publish** and confirm. Published items appear in Shop All, their assigned collection, a shareable product page, and the sitemap when dynamic mode is enabled. **Unpublish** returns an item to drafts. **Archive** removes it from the storefront and preserves its history. Archive is final in the current interface.

Removing or replacing an upload deletes it from private Storage after saving if no product references it. Shared photos are retained. Closing the editor after uploading without saving can leave an unattached private upload.

## Imported listings

| Legacy URL | Listing | Listed USD | Collection | Gallery photos |
| --- | --- | ---: | --- | ---: |
| `/majora.html` | MAJORA Snapdragon Drop Earrings | $285 | Botanicals | 2 |
| `/wisteria.html` | WISTERIA Vine Stud Earrings | $320 | Botanicals | 2 |
| `/olea.html` | OLEA Olive Branch Stud Earrings | $320 | Botanicals | 2 |
| `/fortuna.html` | FORTUNA Four-Leaf Clover Earrings | $250 | Botanicals | 3 |
| `/peridotstuds.html` | Natural Peridot Stud Earrings in 10K Yellow Gold | $795 | The Atelier | 2 |

The import carries forward the existing descriptions, jewelry details, gallery photo references and alt text, and SEO title and description. The Peridot listing is already described as one of a kind. Current stock, preorder capacity, and production costs require confirmation. Heirloom is available as a collection; the existing pages place FORTUNA in Botanicals.

## Verification

Run `node --test tests/*.test.mjs` with PGlite available or with `PGLITE_MODULE` pointing to its entry point. Set `HAPPY_DOM_MODULE` to the Happy DOM module entry point to run the editor and preview fixture. Both tools can be installed in temporary directories. The tests substitute Supabase, Storage and payment fixtures and do not contact production services. Live sign-in, password-reset mail, Netlify route precedence and headers, real Storage access, and visual browser checks still require verification on the deployed site.
