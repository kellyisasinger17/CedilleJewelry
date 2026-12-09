import { createHmac, timingSafeEqual } from 'node:crypto';
import products from '../../data/products.json' with { type:'json' };
import { json, isProduction, stripe } from '../lib/services.mjs';
import { deliveryStore } from '../lib/delivery-store.mjs';
import { deliveryKey, prepareDelivery, deliver } from '../lib/email-delivery.mjs';
import { confirmationBody } from '../lib/payment-confirmation.mjs';
import { sendTemplate } from '../lib/resend-templates.mjs';
export function verified(raw,header,secret,now=Date.now()) {
  const fields=(header??'').split(',').map(x=>x.trim().split('='));
  const timestamp=fields.find(([key])=>key==='t')?.[1];
  if(!/^\d+$/.test(timestamp??'')||Math.abs(now/1000-Number(timestamp))>300) return false;
  const digest=createHmac('sha256',secret).update(timestamp+'.').update(raw).digest();
  return fields.some(([key,value])=>key==='v1'&&/^[0-9a-f]{64}$/.test(value??'')&&timingSafeEqual(Buffer.from(value,'hex'),digest));
}
export function makeHandler({getStripe=stripe,getStore=deliveryStore,send=sendTemplate,catalog=products}={}) {
 return async (request,context) => {
  if(request.method!=='POST') return json({},405);
  if(!isProduction(context)||process.env.ORDER_EMAIL_ENABLED!=='true'||!process.env.STRIPE_WEBHOOK_SECRET) return json({},503);
  const raw=Buffer.from(await request.arrayBuffer());
  if(!verified(raw,request.headers.get('stripe-signature'),process.env.STRIPE_WEBHOOK_SECRET)) return json({},400);
  let event; try {event=JSON.parse(raw.toString('utf8'));} catch {return json({},400);}
  if(event.livemode!==true||!event.id) return json({},400);
  if(!['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type)) return json();
  const id=event.data?.object?.id;
  if(!/^cs_live_[a-zA-Z0-9]+$/.test(id??'')) return json({},400);
  try {
   const session=await getStripe('checkout/sessions/'+id);
   if(session.id!==id||session.livemode!==true) throw Error('session_mismatch');
   // Delayed payment methods produce completed before payment succeeds.
   if(session.payment_status!=='paid') return json();
   const store=getStore(), key=deliveryKey(id);
   const existing=await store.getWithMetadata(key,{type:'json',consistency:'strong'});
   if(!existing) {
    const lines=await getStripe('checkout/sessions/'+id+'/line_items?limit=100');
    const body=await confirmationBody(session,lines,catalog);
    await prepareDelivery(store,key,body);
   }
   return json({},await deliver(store,key,send)?200:503);
  } catch { console.error('Order confirmation deferred; review delivery records.'); return json({},503); }
 };
}
export default makeHandler();
