import { isProduction, json } from '../lib/services.mjs';
import { deliveryStore } from '../lib/delivery-store.mjs';
import { retryPending } from '../lib/email-delivery.mjs';
import { sendTemplate } from '../lib/resend-templates.mjs';
export const config={schedule:'*/5 * * * *'};
export default async (_request,context)=>{
 if(!isProduction(context)||process.env.ORDER_EMAIL_ENABLED!=='true') return json({},503);
 try {await retryPending(deliveryStore(),sendTemplate);return json();}
 catch {console.error('Email retry worker deferred.');return json({},503);}
};
