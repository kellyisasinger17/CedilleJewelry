# Cédille & Co. SEO audit

Audit date: December 22, 2026. Repository findings only unless stated. Changes are on `seo-audit-optimization`; no deployment performed.

## Executive Summary

The static architecture is suitable for organic discovery. Thirteen existing HTML pages include four products, three muse collections, shop-all, home, FAQ, policies, and contact/confirmation. No separate About page exists. Brand visuals, storytelling, purchases, tracking, and galleries are preserved. Foundational metadata and discovery files are now added. Checkout verification and measurement remain the highest priorities.

## Baseline

Before edits: 13 HTML pages; 0 canonical tags; 4 meta descriptions; 0 JSON-LD blocks; no robots.txt, sitemap.xml, or custom 404. All pages have one H1. Existing confirmation page has noindex. Source sizes (bytes) and checks:

('artistic.html', False, False, 1, 5286)
('collections.html', False, False, 1, 7077)
('contact.html', False, False, 1, 7818)
('faqs.html', False, False, 1, 26105)
('historical.html', False, False, 1, 5789)
('index.html', False, False, 1, 17806)
('jeanne.html', False, True, 1, 11562)
('legal.html', False, False, 1, 36630)
('olea.html', False, True, 1, 11049)
('romantic.html', False, False, 1, 6669)
('snapdragon.html', False, True, 1, 10956)
('thankyou.html', False, False, 1, 6040)
('wisteria.html', False, True, 1, 10981)

Live website access: web fetch returned inaccessible; shell curl failed DNS resolution. No live HTTP status, external-link health, redirect, cache/compression, TLS, Stripe activation, or production parity claim can be made. No Search Console, analytics, Merchant Center, or Netlify account access was used.

## Technical Audit

| Issue | Files / URLs | Severity | Evidence and correction | Status / verification |
|---|---|---|---|---|
| Missing canonicals | All indexable HTML | High | No existing convention established beyond .html internal links; preserve these URLs and root home | Added absolute production canonicals; static inspection |
| Missing discovery files | /robots.txt, /sitemap.xml | High | Files absent | Added 12 canonical URLs, confirmation excluded; XML parsed |
| Missing descriptions | Nine pages | Medium | Baseline source | Added to indexable pages; confirmation intentionally excluded |
| Missing social metadata | All indexable pages | Medium | No OG tags | Added absolute images, descriptions, URLs, summary cards |
| Missing structured data | Four products, home | Medium | No JSON-LD | Product and WebSite added; JSON syntax checked |
| Unverified offers | Four product pages | High | Visible made-to-order copy says timeframe shared before ordering opens despite Purchase links | Offers withheld pending Stripe price/activation/availability verification; product-only data is not rich-result complete |
| Missing error page | /404.html | Medium | No custom page | Added noindex page; Netlify native 404 behavior requires deployment check |
| URL duplication | Hostnames, extensionless, index.html | Medium | Live behavior unavailable | Do not add speculative redirect rules; verify Netlify pretty URLs before choosing redirects |
| Preview indexing | Netlify previews | Medium | No preview restrictions in source | Owner must configure preview-only X-Robots-Tag; do not block production |
| Media weight | images/ | High | See asset inventory | Retained originals; compression variants require visual comparison |
| No dedicated About page | Home founder content | Medium | Repository inventory | Propose substantive founder page for owner review |

## Page-Level SEO Inventory

| Page URL | Title | Description | H1 | Keyword theme | Canonical | Indexability | Structured data | Improvements |
|---|---|---|---|---|---|---|---|---|---|
| https://cedilleandco.com/artistic.html | The Artistic Muses — Gemstone Jewelry | Cédille & Co. | Discover the Artistic Muses, a collection devoted to one-of-a-kind adornments and the artistry of gemstones. | The Artistic Muses | The Artistic Muses — Gemstone Jewelry  | https://cedilleandco.com/artistic.html | Indexable | None | See findings |
| https://cedilleandco.com/collections.html | Jewelry Collections | Cédille & Co. | Explore the Romantic, Historical, and Artistic Muses: botanical silver earrings, French-inspired designs, and gemstone adornments. | SHOP ALL | Jewelry Collections  | https://cedilleandco.com/collections.html | Indexable | None | See findings |
| https://cedilleandco.com/contact.html | Contact Cédille & Co. | Contact Cédille & Co. with questions about jewelry, orders, and care. Send your correspondence through our contact form. | CONTACT | Contact Cédille & Co. | https://cedilleandco.com/contact.html | Indexable | None | See findings |
| https://cedilleandco.com/faqs.html | Jewelry Care, Shipping & Returns FAQ | Cédille & Co. | Find answers about Cédille & Co. jewelry materials, care, ordering, shipping, returns, and warranty information. | Frequently Asked Questions | Jewelry Care, Shipping & Returns FAQ  | https://cedilleandco.com/faqs.html | Indexable | None | See findings |
| https://cedilleandco.com/historical.html | The Historical Muses — French-Inspired Jewelry | Cédille & Co. | Explore the Historical Muses and JEANNE sterling silver fleur-de-lis earrings, inspired by French heritage. | THE HISTORICAL MUSES | The Historical Muses — French-Inspired Jewelry  | https://cedilleandco.com/historical.html | Indexable | None | See findings |
| https://cedilleandco.com/ | French-Inspired Jewelry | Cédille & Co. | For modern muses and old souls. Discover French-inspired jewelry shaped by botanical beauty, historical romance, and artistic expression. | Cédille & Co. | French-Inspired Jewelry  | https://cedilleandco.com/ | Indexable | WebSite | See findings |
| https://cedilleandco.com/jeanne.html | JEANNE — Sterling Silver Fleur-de-Lis Earrings | Cédille & Co. | Discover JEANNE, sterling silver fleur-de-lis drop earrings inspired by Jeanne d’Arc and the timeless elegance of French heritage. From The Historical Muses collection. | JEANNE | JEANNE — Sterling Silver Fleur-de-Lis Earrings  | https://cedilleandco.com/jeanne.html | Indexable | Product; Offer withheld | See findings |
| https://cedilleandco.com/legal.html | Policies & Statements | Cédille & Co. | Read Cédille & Co. policies and statements, including terms, privacy, and information for customers. | Legal | Policies & Statements  | https://cedilleandco.com/legal.html | Indexable | None | See findings |
| https://cedilleandco.com/olea.html | OLEA — Sterling Silver Olive Branch Earrings | Cédille & Co. | Discover OLEA, sterling silver olive branch earrings inspired by the artistry of the ancient Mediterranean. A symbol of peace, wisdom, and enduring beauty from The Romantic Muses collection. | OLEA | OLEA — Sterling Silver Olive Branch Earrings  | https://cedilleandco.com/olea.html | Indexable | Product; Offer withheld | See findings |
| https://cedilleandco.com/romantic.html | The Romantic Muses — Botanical Jewelry | Cédille & Co. | Explore botanical sterling silver earrings from the Romantic Muses: MAJORA snapdragons, OLEA olive branches, and WISTERIA vines. | THE ROMANTIC MUSES | The Romantic Muses — Botanical Jewelry  | https://cedilleandco.com/romantic.html | Indexable | None | See findings |
| https://cedilleandco.com/snapdragon.html | MAJORA — Sterling Silver Snapdragon Drop Earrings | Cédille & Co. | MAJORA Snapdragon Botanical Drop Earrings in solid sterling silver. Sculpted blossoms and buds celebrate strength, grace, and resilience. | MAJORA | MAJORA — Sterling Silver Snapdragon Drop Earrings  | https://cedilleandco.com/snapdragon.html | Indexable | Product; Offer withheld | See findings |
| https://cedilleandco.com/thankyou.html | Thank You | Cédille & Co. Jewelry |  | THANK YOU, DARLING. | Confirmation | — | noindex | None | See findings |
| https://cedilleandco.com/wisteria.html | WISTERIA — Sterling Silver Floral Drop Earrings | Cédille & Co. | Discover WISTERIA, sculpted sterling silver vine drop earrings celebrating devotion, romance, and enduring love. A botanical design from The Romantic Muses collection. | WISTERIA | WISTERIA — Sterling Silver Floral Drop Earrings  | https://cedilleandco.com/wisteria.html | Indexable | Product; Offer withheld | See findings |

## Performance Results

Lighthouse performance/accessibility/SEO, LCP, CLS, INP, field p75 and before/after timing: unavailable, not measured. Source HTML byte counts above are not transferred page weight. Largest media assets are listed below. Existing image dimensions, lazy loading, high-priority primary photos, font display=swap, deferred scripts and fixed backgrounds retained. No product videos are currently referenced in HTML; MOV files are deployed but not downloaded by product galleries. Do not add VideoObject. Instagram embed and Pinterest are external performance dependencies; preserved. Font subsets and WebP/srcset variants are future measured optimizations, not implemented without visual comparison.

## Keyword and Content Strategy

Inventory themes are hypotheses, with no search-volume or ranking claims. Product intent is transactional; collections support browsing; FAQ answers care and ordering questions. Distinguish specific botanical motifs from broad collection terms to reduce cannibalization. Existing navigation and related product links expose all products. Add visible breadcrumbs and founder/About links after design review. Collection names in source still use The Muses; owner should approve alignment to The Atelier, Heirloom, Botanicals before changing visible storytelling.

### Editorial roadmap

| Priority / proposed title | Keyword / intent | Collection and links | Founder input required |
|---|---|---|---|
| 1. Snapdragon symbolism behind MAJORA | Snapdragon symbolism; informational | Romantic; snapdragon.html | Original sketches and design reasoning; research historical claims |
| 2. The fleur-de-lis in JEANNE | Fleur-de-lis jewelry; informational | Historical; jeanne.html | Personal inspiration; verify historical sources |
| 3. Choosing floral earrings for a wedding | Botanical bridal earrings; commercial research | Romantic; wisteria.html, snapdragon.html | Fit, weight, styling experience |
| 4. Olive branches and OLEA | Olive branch earrings; informational | Romantic; olea.html | Motif and design decisions |
| 5. Bezel and prong settings | Gemstone settings; informational | Artistic; artistic.html | Actual examples and bench expertise |
| 6. What makes a modern heirloom? | Modern heirloom jewelry; informational | Artistic / Historical | Original process photographs and care experience |

Do not publish without founder input and research. Review sourcing, sustainability, manufacturing, gemstone, heritage and origin claims with owner; no new claims were introduced. Crawlable specifications and clear identity support search and AI discovery without guarantees. No AI crawler permissions changed; no llms.txt added. Training permissions are separate from search indexing.

## Merchant Center readiness

A static TSV/XML feed is feasible using a verified catalog with stable IDs, title, description, link, image_link, price, availability, brand and accurate identifier_exists. Do not invent GTIN/MPN or submit a feed yet. Confirm Stripe-hosted checkout eligibility with Merchant Center support and test its policy/domain requirements before submission; eligibility is unverified. Confirm prices, currency, delivery and return policies across landing pages and checkout. Do not infer stock from a link's existence.

## Implementation Summary

Created robots.txt, sitemap.xml, 404.html, this audit; modified twelve indexable HTML files. Static HTML remains authoritative, and build-site.py already stages these public files while keeping reports private. No dependency, redirect, DNS, environment, checkout, email, or deployment settings changed. Product-only markup deliberately omits offers, ratings, shipping, returns and identifiers until verified. No merchant rich-result eligibility claimed.

## Owner Action Checklist

1. Search Console: Add property → Domain → cedilleandco.com; copy the supplied DNS TXT record at registrar after approval. Verify, submit https://cedilleandco.com/sitemap.xml, inspect all four product URLs, run live tests and request indexing. Review Pages, Performance, Merchant listings and Core Web Vitals after data accrues.
2. Bing Webmaster Tools: import verified Search Console property or use its supplied verification method; submit sitemap and inspect products.
3. Stripe: open each existing Payment Link in dashboard; verify active state, exact product, USD price, made-to-order terms, shipping and return destination. Never test by placing a real order. Resolve contradictory ordering-open copy before adding Offers.
4. Netlify: review branch diff and deploy preview; verify publish directory dist, Python build, native 404 status, production hostname, HTTP→HTTPS, www→apex, .html versus clean URLs and redirect chains. Configure preview-only noindex in deployment settings. Approve deployment separately.
5. Merchant Center: verify/claim domain using supplied instructions; confirm external checkout eligibility, business contact details, shipping and return policy, identifiers and catalog; only then prepare and approve feed submission.
6. Analytics: Pinterest tag 2612488941250 exists; no GA4/GTM, Google or Bing verification tokens found. Add only owner-approved IDs after consent review. A purchase click is intent, never revenue. Verified Stripe completion/webhooks can support attribution with consent and deduplication; no PII to analytics. Existing thankyou page is contact confirmation, not proof of purchase.
7. Measure mobile/desktop Lighthouse on preview and production, then real field data over time; manually test keyboard, focus, contrast, touch targets, galleries, responsive overflow, fixed backgrounds and form validation. Do not send form submissions/customer emails. Run Rich Results Test and Schema.org Validator; Product-only Google eligibility warnings are expected until Offers verified.

References: [Google product markup](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing), [Google product snippets](https://developers.google.com/search/docs/appearance/structured-data/product-snippet). These do not guarantee rich results.

## Media inventory

- `images/Backgrounds/Cedille and Co Web Banner Art Nouveau (1).png`: 42,481,306 bytes
- `images/Product Videos/Majora in box.mov`: 21,415,673 bytes
- `images/Product Videos/Jeanne product video.MOV`: 21,414,831 bytes
- `images/Product Videos/Olea in box.MOV`: 16,813,537 bytes
- `images/Product Videos/Wisteria in box.MOV`: 16,727,381 bytes
- `images/Product Images/Jeanne Box Display.PNG`: 2,538,657 bytes
- `images/Product Images/Wisteria Box Display.PNG`: 2,464,471 bytes
- `images/Product Images/Majora Box Display.PNG`: 2,410,154 bytes
- `images/Product Images/Olea Box Display.PNG`: 2,361,929 bytes
- `images/Product Images/Olea earrings stand.PNG`: 995,639 bytes
- `images/Product Images/Jeanne earring stand.PNG`: 967,438 bytes
- `images/Product Images/Majora Earring Stand.PNG`: 940,036 bytes
- `images/Backgrounds/Art Nouveau Dreaming Woman Poster.png`: 924,557 bytes
- `images/Backgrounds/Art Nouveau Wisteria Tile Panel.png`: 916,811 bytes
- `images/Product Images/wisteria earring stand.PNG`: 906,173 bytes
- `images/Product Images/Olea on ear.PNG`: 763,206 bytes
- `images/Product Images/Jeanne on ear.PNG`: 761,141 bytes
- `images/Product Images/Wisteria on ear.PNG`: 739,498 bytes
- `images/cedille-logo-59280a.png`: 533,425 bytes
- `images/Product Images/Majora on ear.jpg`: 289,305 bytes
- `images/historical-muse.png`: 191,208 bytes
- `images/artistic-muse.png`: 179,185 bytes
- `images/romantic-muse.png`: 173,488 bytes
## Regression verification performed

PASS: Python Netlify build completed; all relative href/src file targets resolve; all five JSON-LD documents parse; sitemap XML parses; 404 staged; audit report excluded from dist. Source changes are confined to head metadata plus new discovery/error files. No browser interaction, fragment validation, external links, Lighthouse, accessibility automation, or deployed status checks completed; these remain owner/preview checks above. No transactions or messages sent.
