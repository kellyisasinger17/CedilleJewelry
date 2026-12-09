import { createHash } from 'node:crypto';
// Sent records are retained across deployments. Never delete one to "retry" a send.
export const deliveryKey = session => 'paid-'+createHash('sha256').update(session).digest('hex');
const SAFE_RETRY_MS=20*60*60*1000;
export async function prepareDelivery(store,key,body,now=Date.now()) {
  await store.setJSON(key,{state:'pending',body,createdAt:now,firstAttemptAt:null,leaseUntil:0},{onlyIfNew:true});
}
export async function deliver(store,key,send,now=Date.now()) {
  const entry=await store.getWithMetadata(key,{type:'json',consistency:'strong'});
  if(!entry) throw Error('delivery_record_missing');
  const {data,etag}=entry;
  if(typeof etag!=='string'||!etag) throw Error('conditional_write_etag_missing');
  if(data.state==='sent') return true;
  if(data.state==='manual_review') return false;
  if(data.firstAttemptAt!==null && now-data.firstAttemptAt >= SAFE_RETRY_MS) {
    await store.setJSON(key,{...data,state:'manual_review',leaseUntil:0},{onlyIfMatch:etag});
    return false;
  }
  if(data.leaseUntil>now) return false;
  const claim={...data,state:'sending',firstAttemptAt:data.firstAttemptAt??now,leaseUntil:now+60000};
  const lock=await store.setJSON(key,claim,{onlyIfMatch:etag});
  if(!lock.modified) return false;
  let id;
  try { id=await send(claim.body,key); }
  catch {
    // Ambiguous network errors must reuse the exact request and idempotency key.
    await store.setJSON(key,{...claim,state:'pending',leaseUntil:0},{onlyIfMatch:lock.etag});
    return false;
  }
  if(typeof id!=='string'||!id) throw Error('delivery_unconfirmed');
  const saved=await store.setJSON(key,{state:'sent',messageId:id,sentAt:now,createdAt:data.createdAt},{onlyIfMatch:lock.etag});
  return saved.modified;
}
export async function retryPending(store,send) {
  // Pagination from the SDK avoids losing records beyond the first page.
  for await (const page of store.list({paginate:true})) {
    for(const {key} of page.blobs) {
      if(!key.startsWith('paid-')) continue;
      await deliver(store,key,send);
    }
  }
}
