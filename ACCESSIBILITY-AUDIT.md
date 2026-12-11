# Accessibility audit — Cédille & Co. Jewelry

Audit date: December 11, 2026 (America/New_York).
Target: WCAG 2.2 Level AA. Status: initial static audit and limited remediation; **not a compliance certification**.

## Scope and method

Reviewed all 13 root HTML documents: index.html, collections.html, romantic.html, historical.html, artistic.html, snapdragon.html, olea.html, wisteria.html, jeanne.html, contact.html, thankyou.html, faqs.html, legal.html. Reviewed the entire shared css/style.css and js/main.js, js/product-gallery.js, js/contact-form.js; hosting rules in netlify.toml; image references and available video files.

Used source inspection, Python HTML parsing, local reference and fragment checks, contrast calculations using relative luminance, and Node JavaScript syntax checks. No browsers, rendered previews, accessibility-tree inspection, live submissions, checkout visits, transactions, deployments, or dependency installation. Four videos were located but their content/audio was not inspected: no captions or descriptions were invented. Static presence of attributes is not proof of usable screen-reader output, visible focus, responsive layout, or media equivalence.

## Findings remediated

| ID | Severity | Finding and remediation | WCAG relationship |
| --- | --- | --- | --- |
| R1 | Low | All documents used generic English. Specified en-US as requested. Existing en already identified English; this is a locale refinement, not an established AA failure. | 3.1.1 |
| R2 | Moderate | Visible Cédille references lacked French identification. Wrapped visible occurrences in lang=fr-FR spans without changing spelling or surrounding English. | 3.1.2 |
| R3 | Moderate | Footer/confirmation logo flat alt strings could not express mixed language. Used role=img wrappers labelled by hidden, language-aware text; child logo images have empty alt. Verify pronunciation and naming manually. | 1.1.1, 3.1.2, 4.1.2 |
| R4 | Moderate | Artistic page lacked H1. Added an accessible, visually hidden collection H1, preserving the approved visible coming-soon message. | 1.3.1, 2.4.6 |
| R5 | Moderate | Selecting gallery video called play(). Removed automatic playback; existing controls and pause-on-change/page-exit behavior remain. Timing/audio implications were not measured. | 1.4.2 and 2.2.2 where applicable; explicit brief requirement |
| R6 | Moderate | Hover zoom still transformed images under reduced motion. Disabled the nonessential zoom transform for reduced-motion users. Gallery transitions already respected that preference. | 2.3.3 (AAA enhancement), motion preference |
| R7 | Low | Gallery-wide arrow handler could intercept keys on previous/next buttons. Excluded native arrow and video controls; thumbnail/gallery navigation shortcuts remain. | 2.1.1, 3.2.1 |
| R8 | Moderate | Antique Gold functional borders had little contrast margin over transparent surfaces. Used darker gold #8A6D3F only for form controls and outlined muse buttons. Decorative gold remains unchanged. | 1.4.11 |
| R9 | Low | All Purchase names were simply Purchase. Added product-specific accessible names including the visible word, preserving all four Stripe URLs. | 2.4.4, 2.5.3 |
| R10 | Low | Focused targets had no shared scroll offset. Added scroll-margin-top based on the existing fixed-header variable. This helps scrolling but does not prove focus is unobscured at all zoom levels. | 2.4.11 |

Ten remediation items are listed above. These are improvements and code findings, not ten independently established WCAG failures.

## Contrast findings

Calculated against #FBF9F7: Deep Chestnut #59280A = **11.54:1**; Antique Gold #A58754 = **3.23:1**; control gold #8A6D3F = **4.61:1**. Antique Gold is unsuitable for normal-sized text, but remains suitable for decorative dividers (exempt) and, on opaque Ivory, meets the 3:1 non-text threshold. No site-authored body text was found using Antique Gold. The new border provides more margin on the 96%-opaque contact surface. Default placeholder colors were made explicit Chestnut.

For Chestnut over an 80%-opaque Ivory surface, even a black underlying pixel yields approximately 7.20:1; higher used opacities improve this bound. The existing homepage link text and current 90%-opaque muse section are covered by that conservative calculation. This does not measure anti-aliasing, native select UI, actual browser styles, third-party embeds, or unsupported rendering behavior. Those remain manual checks.

## Remaining findings and approvals

Seven outstanding groups: Critical 0; High 2; Moderate 3; Low 2. These combine confirmed limitations and explicitly labelled potential issues.

| ID | Severity | Status, criteria, and next action |
| --- | --- | --- |
| O1 | High | **Confirmed evidence gap / potential media barrier:** four product videos have native controls and labels but no authored caption tracks, transcripts, or detailed visual alternatives. Inspect Majora in box.mov, Olea in box.MOV, Wisteria in box.MOV, and Jeanne product video.MOV, determine whether speech/audio or meaningful visual-only information exists, then provide captions (1.2.2), visual alternatives for silent video (1.2.1), and audio description (1.2.5) as applicable. No claim is made that every track requires all three. Content additions need review; actual media semantics are untested. |
| O2 | High | **Potential:** fixed header height, navigation scroll area, viewport-sized galleries, and grid typography require rendered checks at 320 CSS px, 200% text resize, 400% zoom and WCAG text-spacing overrides. Check 1.4.4, 1.4.10, 1.4.12, 2.4.11. In particular the CSS header-height variable may underestimate a wrapped/zoomed navbar. No rendered passes are claimed. |
| O3 | Moderate | **Confirmed wording issue requiring approval:** Accessibility Statement says the site was designed/developed “in accordance with” WCAG 2.2 AA and promises to “maintain compliance.” Static review cannot substantiate this. Suggested replacement for approval: “We are working toward WCAG 2.2 Level AA. We have implemented accessibility improvements and continue to evaluate our website. Manual assistive-technology testing and review of third-party services and product video alternatives remain ongoing.” Preserve the commitment and contact invitation. Existing legal wording was not rewritten. |
| O4 | Moderate | **Untested:** screen readers and keyboard-only interaction across mobile menu, nested native disclosures, dynamically revealed gallery, policy deep links, and form errors (2.1.1, 2.1.2, 2.4.3, 4.1.2, 4.1.3). Validate the new mixed-language logo names and French pronunciation with installed voices; lang markup cannot guarantee /se.dij/ in every voice. |
| O5 | Moderate | **Third-party limitation:** Instagram embed, Stripe checkout, Formspree success/error responses and no-JS hosted fallback, hosted fonts, and browser-native controls are outside direct control or untested. Assess 1.1.1, 1.4.3, 2.1.1, 2.4.7, 4.1.2, 4.1.3 as relevant. No service was contacted for testing and no Formspree account configuration changed. |
| O6 | Low | **Confirmed redundant stops:** each muse card has an image link and a button linking to the same destination. Both remain keyboard accessible and meaningfully named. This is not itself an AA failure. Consider a single-link card design with approval if reducing repeated tab stops is desired. |
| O7 | Low | **Potential:** verify actual pointer target geometry, inline-link spacing exceptions, image-alt accuracy, enlarged text, native validation announcements, and focus visibility/contrast in every state (1.1.1, 2.4.7, 2.5.8, 3.3.1, 3.3.2). CSS shows 44px-or-larger primary controls and thumbnails at least 52px, but actual rendered measurements were not taken. |

## Static evidence and preserved behavior

- All 13 documents have unique descriptive titles, en-US, exactly one H1, main landmarks, skip links, unique IDs, resolved local assets/anchors and ARIA ID references, and no positive tabindex.
- All 55 image elements have alt attributes. Decorative/gallery thumbnails retain empty alt; gallery thumbnails have button labels. Product photos and muse illustrations have descriptive text; their factual accuracy still needs visual review. The homepage emblem is decorative beside the visible brand heading.
- Four galleries use semantic buttons, aria-pressed selection, a polite position status, native video controls, hidden inactive media and keyboard alternatives to swipe. User-controlled playback now replaces auto-play. No focus moves merely because next/previous media changes; thumbnail arrow shortcuts deliberately retain thumbnail navigation focus.
- FAQ/Legal details remain independent, initially collapsed, and natively toggleable. Decorative signs are aria-hidden. Existing deep links still open the relevant disclosure and focus its summary. No boxed styling reintroduced.
- Form labels, required markers, type=email validation, autocomplete=name/email, inquiry placeholder/options and optional order number are intact. Native validity identifies invalid fields; native UA error associations/announcements require manual testing. Submission status has a live region. Failed Fetch submissions retain input, restore the button, and do not redirect. Success redirects only after response.ok. Hidden honeypot, endpoint and POST fallback unchanged.
- Existing visible descriptions, prices, payment URLs, navigation destinations, form configuration, media files, hero/layout geometry, and confirmation copy are preserved. Purchase accessible names include product identities. No disabled Purchase state currently exists.
- thankyou.html retains robots noindex/nofollow and its specific HTTP headers. No sitemap currently exists; no public page links to this report.
- Product preview image frames, Other Adornments grids, background assignments, form appearance, navbar/footer and responsive breakpoints remain in place; only low-impact accessibility CSS was added.

## Files modified / report exclusion

All 13 HTML pages received language/accessibility markup. Other changes: css/style.css, js/product-gallery.js, netlify.toml. Added ACCESSIBILITY-AUDIT.md and build-site.py. js/main.js and js/contact-form.js were inspected and left unchanged.

Netlify previously published the project root. Its build now runs `python3 build-site.py` and publishes `dist/` (already gitignored). The script copies only HTML pages, css/, js/, images/, and optional robots.txt, sitemap.xml, _redirects, _headers, favicon.ico. ACCESSIBILITY-AUDIT.md and build tooling are excluded from that public output. Site-wide/per-page HTTP headers remain in netlify.toml. Any future deployment must use this configured output; manually publishing the repository root would expose the report. Netlify Python availability/build execution still requires validation in that environment; no deployment performed.

## Required manual testing before a compliance claim

1. Keyboard-only desktop/mobile navigation, Escape, disclosure focus/reading order, skip links, gallery shortcuts/native video controls, Purchase and policy anchors, and all form error/retry paths.
2. VoiceOver/Safari and NVDA/Firefox or Chrome: headings/landmarks, image/link names, French language switches, live regions, validation and disclosure state. Browser use was prohibited in this audit, so none of these combinations were tested.
3. Reflow and text spacing at 320px, 200% text scaling, 400% zoom, portrait/landscape, and forced colors; confirm focus remains visible and unobscured.
4. Inspect all four videos and create only accurate, applicable alternatives; verify reduced motion and no unexpected playback.
5. On authorized future testing, evaluate Formspree response/accessibility and third-party embeds/checkout without assuming third-party conformance. Never infer full compliance from the checks documented here.

## Subsequent requested behavior change — product videos

The owner subsequently requested restoration of automatic playback when selecting a product video. The shared gallery now attempts muted inline playback on selection and retains native controls when the browser rejects playback. Switching media, hiding the document, and leaving the page still pause playback. This supersedes R5 and the report's user-controlled-only playback description above. No background or initial hidden video playback was added. Playback and any applicable motion/media criteria require manual browser verification; the static audit is not a current compliance certification.
