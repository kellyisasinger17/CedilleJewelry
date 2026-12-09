import {readFile} from 'node:fs/promises';
import {buildTemplateRequest,getPublishedTemplate,sendTemplate,templateSettings} from '../netlify/lib/resend-templates.mjs';
import {stripe} from '../netlify/lib/services.mjs';
// Local operator tool only. There is no HTTP endpoint and no refund/create-payment code.
const [type,file,...flags]=process.argv.slice(2);
try {
 if(!Object.hasOwn(templateSettings,type)) throw Error('Use paid, shipped, refund, or canceled and a private JSON filename.');
 const template=await getPublishedTemplate(type);
 if(!file) {console.log(JSON.stringify({id:template.id,variables:template.variables},null,2));process.exit(0);}
 const {to,fields,reference}=JSON.parse(await readFile(file,'utf8'));
 if(!/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(to??'')) throw Error('Invalid recipient');
 if(!/^[A-Za-z0-9_-]{5,100}$/.test(reference??'')) throw Error('Use a stable unique Stripe-related reference');
 const body=buildTemplateRequest(type,fields,to);
 for(const v of template.variables) if(typeof body.template.variables[v.key]!==v.type && v.fallback_value==null) throw Error('Published template mapping incomplete');
 if(type==='refund') {
  if(!/^re_[A-Za-z0-9]+$/.test(reference)) throw Error('Refund reference must identify an existing Stripe refund');
  const refund=await stripe('refunds/'+reference);
  if(refund.status!=='succeeded'||refund.amount!==fields.refund_cents||refund.currency.toUpperCase()!==fields.currency) throw Error('Stripe refund is not successful or details differ');
 }
 if(!flags.includes('--send')) {console.log('Validated published template. Dry run only; no email sent.');process.exit(0);}
 // The file is private; duplicate prevention for manual work uses a local durable ledger.
 const {mkdir,open,writeFile}=await import('node:fs/promises');
 const {homedir}=await import('node:os'); const {join}=await import('node:path');
 const folder=process.env.CEDILLE_EMAIL_LEDGER_DIR||join(homedir(),'.cedille-email-ledger');
 await mkdir(folder,{recursive:true,mode:0o700});
 const key='manual-'+type+'-'+reference, ledger=join(folder,key+'.json');
 const handle=await open(ledger,'wx',0o600).catch(()=>{throw Error('Reference already attempted. Reconcile ledger and Resend history before any retry.');});
 await handle.writeFile(JSON.stringify({state:'attempted',at:new Date().toISOString()}));await handle.close();
 const id=await sendTemplate(body,key);
 await writeFile(ledger,JSON.stringify({state:'accepted',id}),{mode:0o600});
 console.log('Email accepted. Delivery status is available in Resend.');
} catch {console.error('Email not sent or delivery unconfirmed. Check configuration, published variables, Stripe reference and local ledger.');process.exitCode=1;}
