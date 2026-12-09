export const isProduction = context => context?.deploy?.context === 'production' && context.deploy.published === true;
export const json = (body={},status=200) => Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
export function checkoutOrigin() {
  try { const u=new URL(process.env.SITE_URL); if(u.protocol==='https:'&&!u.username&&!u.password) return u.origin; } catch {} return null;
}
export async function stripe(path) {
  const key=process.env.STRIPE_SECRET_KEY;
  if (!/^[sr]k_live_/.test(key??'')) throw Error('live_stripe_key_required');
  const response=await fetch('https://api.stripe.com/v1/'+path,{headers:{authorization:'Bearer '+key,'stripe-version':'2026-11-18.endive'},redirect:'error',signal:AbortSignal.timeout(8000)});
  if(!response.ok) throw Error('stripe_read_failed');
  return response.json();
}
export const photoSource = path => /^\/assets\/[^?#]+\.(?:png|jpe?g|webp)$/i.test(path) && !path.includes('..') ? path : '';
