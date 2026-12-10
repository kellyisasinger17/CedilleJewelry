# Cédille & Co. storefront

A static Netlify storefront with live Stripe Payment Links. Public pages have no database, customer accounts, cart, or Notion connection. Two server functions handle branded payment confirmation emails only.

```sh
npm ci
npm run build
npm test
npm run preview
```

Open http://127.0.0.1:4173. The generated public website is in `dist/`; never hand-edit generated pages. Netlify uses the same build command. Node 22 or newer is required.

Public product information lives in `data/products.json`. Existing product URLs remain `/<slug>.html`. Product/collection layouts live in `templates/`; other public pages remain HTML in the repository root. `assets/`, `css/`, and `js/` are copied unchanged, including the secondary ivory background and homepage scrolling treatment.

Read [the migration review and operating instructions](docs/MIGRATION-REVIEW.md), [Supabase preservation and retirement](docs/SUPABASE-PRESERVATION.md), and [policy proposals awaiting approval](docs/POLICY-PROPOSALS.md) before launch. No replacement deployment or live Supabase deletion has been performed.
