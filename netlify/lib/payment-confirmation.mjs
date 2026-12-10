import { buildTemplateRequest } from './resend-templates.mjs';
export async function confirmationBody(session,lines,products) {
  if(session.livemode!==true || session.mode!=='payment' || session.payment_status!=='paid' || session.status!=='complete') throw Error('payment_not_successful');
  if(!session.payment_link || lines.has_more || lines.data?.length!==1) throw Error('unsupported_payment');
  const product=products.find(p=>p.stripePaymentLinkId===session.payment_link);
  if(!product) throw Error('unknown_payment_link');
  const line=lines.data[0];
  if(!Number.isSafeInteger(line.quantity)||line.quantity<1||!Number.isSafeInteger(session.amount_total)||session.amount_total<0) throw Error('invalid_transaction');
  const email=session.customer_details?.email;
  if(!/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(email??'')) throw Error('recipient_missing');
  // Snapshot must be configured on the Payment Link, copied into its Checkout Sessions.
  const lead=product.salesModel==='made_to_order'?session.metadata?.production_lead_time:'';
  if(product.salesModel==='made_to_order' && !lead) throw Error('production_snapshot_missing');
  const items=`${line.quantity} × ${line.description}${lead?'\nMade to order. Ships within '+lead+'.':''}`;
  return buildTemplateRequest('paid',{
    order_number:session.id,stripe_session_id:session.id,payment_intent:typeof session.payment_intent==='string'?session.payment_intent:'',
    order_date:new Date(session.created*1000).toISOString().slice(0,10),
    customer_name:session.customer_details?.name||'Customer',customer_email:email,items,
    total_paid_cents:session.amount_total,currency:session.currency.toUpperCase(),production_lead_time:lead,
    first_product_image:product.photographs[0].src,
  },email);
}
