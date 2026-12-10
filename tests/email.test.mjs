import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {deliveryKey,prepareDelivery,deliver,retryPending} from '../netlify/lib/email-delivery.mjs';
import {makeHandler,verified} from '../netlify/functions/stripe-webhook.mjs';
import {confirmationBody} from '../netlify/lib/payment-confirmation.mjs';
import {buildTemplateRequest,sendTemplate} from '../netlify/lib/resend-templates.mjs';
class Store {
 data=new Map(); version=0;
 async setJSON(key,data,conditions={}) {
  const old=this.data.get(key);
  if(conditions.onlyIfNew&&old || conditions.onlyIfMatch&&conditions.onlyIfMatch!==old?.etag)return {modified:false};
  const etag=String(++this.version);this.data.set(key,{data:structuredClone(data),etag});return {modified:true,etag};
 }
 async getWithMetadata(key){return structuredClone(this.data.get(key)??null);}
 async *list(){yield {blobs:[...this.data.keys()].map(key=>({key}))};}
}
process.env.ORDER_EMAIL_FROM='Orders <orders@example.com>';
process.env.ORDER_EMAIL_TEMPLATE_MAP=JSON.stringify({paid:{ORDER_ID:'order_number',ITEMS:'items',TOTAL:'total_paid_cents',LEAD:'production_lead_time'},shipped:{TRACKING:'tracking_number'},refund:{AMOUNT:'refund_cents'},canceled:{REASON:'cancellation_reason'}});
process.env.SITE_URL='https://cedilleandco.com';
process.env.STRIPE_WEBHOOK_SECRET='fixture-signing-secret';process.env.ORDER_EMAIL_ENABLED='true';
const context={deploy:{context:'production',published:true}};
const product={stripePaymentLinkId:'plink_fixture',salesModel:'made_to_order',photographs:[{src:'/assets/test.jpg'}]};
const session={id:'cs_live_fixture',created:1796810000,livemode:true,mode:'payment',status:'complete',payment_status:'paid',payment_link:'plink_fixture',amount_total:28500,currency:'usd',customer_details:{email:'fixture@example.com',name:'Fixture'},metadata:{production_lead_time:'10–14 business days'}};
const lines={has_more:false,data:[{description:'MAJORA',quantity:1}]};
function request(event,signature=true) {
 const raw=JSON.stringify(event),t=String(Math.floor(Date.now()/1000)),v=createHmac('sha256',process.env.STRIPE_WEBHOOK_SECRET).update(t+'.'+raw).digest('hex');
 return new Request('https://example.com/.netlify/functions/stripe-webhook',{method:'POST',headers:{'stripe-signature':signature?`t=${t},v1=${v}`:'invalid'},body:raw});
}
const event={id:'evt_fixture',livemode:true,type:'checkout.session.completed',data:{object:{id:session.id}}};
test('signature verification uses exact original bytes, timestamp tolerance and rotating signatures',()=>{
 const raw=Buffer.from('{ "x": 1 }'),t=String(Math.floor(Date.now()/1000)),v=createHmac('sha256','secret').update(t+'.').update(raw).digest('hex');
 assert.ok(verified(raw,`t=${t},v1=invalid,v1=${v}`,'secret'));
 assert.equal(verified(Buffer.from('{"x":1}'),`t=${t},v1=${v}`,'secret'),false);
 assert.equal(verified(raw,`t=${t},v1=${v}`,'secret',Date.now()+301000),false);
});
test('confirmation uses Stripe amount and purchased description, existing alias and lead snapshot',async()=>{
 const body=await confirmationBody(session,lines,[product]);
 assert.equal(body.template.id,'order-confirmation');assert.equal(body.template.variables.TOTAL,28500);
 assert.ok(body.template.variables.ITEMS.includes('MAJORA')&&body.template.variables.ITEMS.includes('10–14 business days'));
 assert.equal(body.template.variables.LEAD,'10–14 business days');
 await assert.rejects(()=>confirmationBody({...session,payment_status:'unpaid'},lines,[product]));
 await assert.rejects(()=>confirmationBody({...session,metadata:{}},lines,[product]));
 await assert.rejects(()=>confirmationBody(session,{...lines,has_more:true},[product]));
});
test('concurrent attempts send once and records suppress retries beyond 24 hours',async()=>{
 const store=new Store(),key=deliveryKey(session.id);let sends=0;
 await prepareDelivery(store,key,{template:'fixture'},1000);
 await Promise.all(Array.from({length:10},()=>deliver(store,key,async()=>{sends++;return 'email_1';},1000)));
 assert.equal(sends,1);assert.equal(await deliver(store,key,()=>{throw Error('duplicate');},1000+10*86400000),true);
 assert.equal((await store.getWithMetadata(key)).data.body,undefined);
});
test('failed sends retry the exact persisted payload and same idempotency key',async()=>{
 const store=new Store(),key=deliveryKey('retry');const calls=[];await prepareDelivery(store,key,{fixed:'payload'},1000);
 assert.equal(await deliver(store,key,async(body,id)=>{calls.push([body,id]);throw Error('timeout');},1000),false);
 await prepareDelivery(store,key,{changed:'not allowed'},2000);
 assert.equal(await deliver(store,key,async(body,id)=>{calls.push([body,id]);return 'email_2';},2000),true);
 assert.deepEqual(calls[0],calls[1]);
});
test('ambiguous sends beyond safe retry window require reconciliation and never resend',async()=>{
 const store=new Store(),key=deliveryKey('ambiguous');await prepareDelivery(store,key,{},1000);
 await deliver(store,key,async()=>{throw Error('uncertain');},1000);
 assert.equal(await deliver(store,key,()=>{throw Error('must not call');},1000+21*3600000),false);
 assert.equal((await store.getWithMetadata(key)).data.state,'manual_review');
});
test('crash after provider acceptance recovers through the same key',async()=>{
 const store=new Store(),key=deliveryKey('crash');await prepareDelivery(store,key,{fixed:true},1000);
 const original=store.setJSON.bind(store);let fail=true,accepted=0;const provider=new Map();
 store.setJSON=async(k,data,c)=>{if(data.state==='sent'&&fail){fail=false;throw Error('storage down');}return original(k,data,c);};
 const send=async(body,id)=>{if(!provider.has(id)){provider.set(id,body);accepted++;}return 'email_crash';};
 await assert.rejects(()=>deliver(store,key,send,1000));
 assert.equal(await deliver(store,key,send,62000),true);assert.equal(accepted,1);
});
test('verified webhook and retry worker share a durable session-key record',async()=>{
 const store=new Store();let sends=0;const handler=makeHandler({getStore:()=>store,catalog:[product],getStripe:async path=>path.includes('line_items')?lines:session,send:async()=>{sends++;if(sends===1)throw Error('retry');return 'email_ok';}});
 assert.equal((await handler(request(event),context)).status,503);
 await retryPending(store,async()=>{sends++;return 'email_ok';});
 assert.equal((await handler(request({...event,id:'evt_second',type:'checkout.session.async_payment_succeeded'}),context)).status,200);
 assert.equal(sends,2);
});
test('webhook rejects invalid signature, nonproduction and test events; skips unpaid/refund events',async()=>{
 let sends=0;const handler=makeHandler({getStore:()=>new Store(),getStripe:async()=>({...session,payment_status:'unpaid'}),send:async()=>{sends++;return 'id';}});
 assert.equal((await handler(request(event,false),context)).status,400);
 assert.equal((await handler(request(event),{})).status,503);
 assert.equal((await handler(request({...event,livemode:false}),context)).status,400);
 assert.equal((await handler(request(event),context)).status,200);
 assert.equal((await handler(request({...event,type:'refund.created'}),context)).status,200);assert.equal(sends,0);
});
test('Resend integration sends only existing published aliases with intentional API key spelling',async()=>{
 const before=globalThis.fetch;process.env.RERESEND_API_KEY='fixture-key';let captured;
 globalThis.fetch=async(url,init)=>{captured={url,init};return Response.json({id:'email_mock'});};
 try {
  const body=buildTemplateRequest('shipped',{tracking_number:'fixture'},'fixture@example.com');
  assert.equal(body.template.id,'shipping');await sendTemplate(body,'fixed-key');
  assert.equal(captured.url,'https://api.resend.com/emails');assert.equal(captured.init.headers.authorization,'Bearer fixture-key');assert.equal(captured.init.headers['idempotency-key'],'fixed-key');
 } finally {globalThis.fetch=before;delete process.env.RERESEND_API_KEY;}
});
test('delivery fails closed if storage does not provide a conditional-write ETag',async()=>{
 const store=new Store();await prepareDelivery(store,'paid-fixture',{},1000);
 store.getWithMetadata=async()=>({data:{state:'pending'},etag:undefined});
 await assert.rejects(()=>deliver(store,'paid-fixture',()=>{throw Error('must not send');},1000),/conditional_write_etag_missing/);
});
