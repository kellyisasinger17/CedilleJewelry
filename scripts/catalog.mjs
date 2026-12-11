export const collections = { botanicals: 'Botanicals', heirloom: 'Heirloom', atelier: 'The Atelier' };
export const states = ['available', 'made_to_order', 'coming_soon', 'temporarily_unavailable', 'sold_out'];
export const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const money = p => p.priceCents === null ? 'Price to be confirmed' : new Intl.NumberFormat('en-US', {style:'currency',currency:p.currency}).format(p.priceCents/100);
export function validPaymentLink(value) {
  try { const u = new URL(value); return u.protocol === 'https:' && u.hostname === 'buy.stripe.com' && /^\/[A-Za-z0-9]+$/.test(u.pathname) && !u.pathname.startsWith('/test_') && !u.search && !u.hash && !u.username && !u.password; } catch { return false; }
}
export function purchasable(p) {
  return validPaymentLink(p.paymentLink) && p.paymentLinkApproved === true && !p.purchasingPaused
    && ['available','made_to_order'].includes(p.availability)
    && (p.salesModel !== 'made_to_order' || Boolean(p.productionLeadTime))
    && (p.salesModel === 'made_to_order' || p.inventoryLimitVerified === true);
}
export function availabilityLabel(p) {
  if (p.purchasingPaused) return 'Temporarily unavailable';
  if (p.availability === 'sold_out') return 'Sold out';
  if (p.availability === 'coming_soon') return 'Coming soon';
  if (!purchasable(p)) return 'Temporarily unavailable';
  return p.salesModel === 'made_to_order' ? 'Made to order' : 'Available';
}
export function validateCatalog(products) {
  const slugs=new Set(), skus=new Set();
  const reserved=new Set(['index','shop','botanicals','atelier','heirloom','collections','about','contact','faqs','legal','thanks','bag','admin','404']);
  for (const p of products) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(p.slug) || reserved.has(p.slug) || slugs.has(p.slug) || skus.has(p.sku)) throw Error('Duplicate or invalid product identifier');
    slugs.add(p.slug); skus.add(p.sku);
    const pending = p.availability === 'coming_soon' && p.paymentLink === null;
    if ((!collections[p.collection] && !(pending && p.collection === null)) || !states.includes(p.availability) || (!['made_to_order','ready_to_ship','one_of_a_kind'].includes(p.salesModel) && !(pending && p.salesModel === null))) throw Error('Invalid product state');
    if ((!(pending && p.priceCents === null) && (!Number.isSafeInteger(p.priceCents) || p.priceCents <= 0)) || p.currency !== 'USD') throw Error('Invalid price');
    if (!p.name || !p.seoTitle || !p.seoDescription || !p.descriptionHtml || !p.photographs?.length) throw Error('Missing product content');
    if (p.paymentLink && !validPaymentLink(p.paymentLink)) throw Error('Only live Stripe Payment Link URLs are accepted');
    if (p.collection === 'botanicals' && p.salesModel !== 'made_to_order') throw Error('Botanicals must be made to order');
    if (p.video && (!/^\/assets\/[^?#]+\.(?:mov|mp4|webm)$/i.test(p.video.src) || p.video.src.includes('..') || !p.video.label || p.video.poster !== p.photographs[0].src)) throw Error('Invalid product video');
    for (const image of p.photographs) if (!/^\/assets\/[^?#]+\.(?:png|jpe?g|webp)$/i.test(image.src) || image.src.includes('..') || !image.alt) throw Error('Product photos must be local assets with alt text');
  }
}
