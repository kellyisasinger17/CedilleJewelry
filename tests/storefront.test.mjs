import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir,access} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {purchasable,validateCatalog,validPaymentLink} from '../scripts/catalog.mjs';
const products=JSON.parse(await readFile('data/products.json','utf8'));
execFileSync(process.execPath,['scripts/build.mjs']);
const read=p=>readFile(p,'utf8');
test('all public HTML, local assets and navigation targets resolve',async()=>{
 for(const file of (await readdir('dist')).filter(x=>x.endsWith('.html'))) {
  const html=await read('dist/'+file);
  assert.ok(html.includes('<main'));
  assert.doesNotMatch(html,/shopping-bag|data-store-sku|\.netlify\/functions\/(?:store|admin)|localStorage|sessionStorage|supabase/i);
  for(const [,url] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
   if(/^(https?:|mailto:|#)/.test(url))continue;
   const local=decodeURIComponent(url.split('#')[0].split('?')[0]);
   await access('dist/'+local.replace(/^\//,''));
  }
 }
});
test('catalog preserves approved products and keeps JEANNE pending, local photos, original prices and no invented links',()=>{
 validateCatalog(products);
 assert.deepEqual(products.map(p=>p.priceCents),[28500,32000,32000,25000,79500,null]);
 assert.equal(products.length,6);
 assert.ok(products.every(p=>p.paymentLink===null&&!purchasable(p)));
 assert.ok(products.filter(p=>p.collection==='botanicals').every(p=>p.salesModel==='made_to_order'));
});
test('purchase gate rejects unsafe/test URLs, paused, sold-out and unverified limited products',()=>{
 const base={...products[0],productionLeadTime:'Approved timeframe',paymentLink:'https://buy.stripe.com/abc123',paymentLinkApproved:true};
 assert.equal(purchasable(base),true);
 for(const patch of [{purchasingPaused:true},{availability:'sold_out'},{availability:'temporarily_unavailable'},{availability:'coming_soon'},{paymentLinkApproved:false},{productionLeadTime:null},{paymentLink:'https://buy.stripe.com/test_fake'},{salesModel:'one_of_a_kind',inventoryLimitVerified:false}])assert.equal(purchasable({...base,...patch}),false);
 for(const url of ['http://buy.stripe.com/abc','https://buy.stripe.com.evil.test/abc','https://evil@buy.stripe.com/abc','javascript:alert(1)','https://buy.stripe.com/test_fake'])assert.equal(validPaymentLink(url),false);
 assert.equal(purchasable({...base,salesModel:'one_of_a_kind',inventoryLimitVerified:true}),true);
});
test('generated product pages have accurate metadata and disabled purchases',async()=>{
 for(const p of products) {
  const html=await read('dist/'+p.slug+'.html');
  assert.match(html,/<button class="product-preorder"[^>]*disabled/);
  assert.ok(html.includes('https://cedilleandco.com/'+p.slug+'.html'));
  assert.match(html,/property="og:image"/);
  const schema=JSON.parse(html.match(/application\/ld\+json">(.*?)<\/script>/s)[1]);
  assert.equal(schema.sku,p.sku);assert.equal(schema.offers,undefined);
  if(p.salesModel==='made_to_order')assert.ok(html.includes('production-notice')&&html.includes(p.productionLeadTime || 'Production timeframe will be shared'));
 }
});
test('collections include products once, empty heirloom remains accessible',async()=>{
 for(const [collection,count] of [['shop',6],['botanicals',4],['atelier',1],['heirloom',0]]) {
  const html=await read('dist/'+collection+'.html');
  assert.equal([...html.matchAll(/<article class="shop-card">/g)].length,count);
 }
});
test('publish output excludes private source and retired interfaces; sitemap has no retired URLs',async()=>{
 const files=await readdir('dist');
 for(const name of ['admin-shell.html','bag.html','data','scripts','docs','netlify','supabase','.env.example'])assert.ok(!files.includes(name));
 const xml=await read('dist/sitemap.xml');assert.doesNotMatch(xml,/admin|bag|thanks/);
 for(const p of products)assert.ok(xml.includes('/'+p.slug+'.html'));
 const config=await read('netlify.toml');assert.match(config,/from = "\/admin\/\*"[\s\S]*?status = 404/);assert.match(config,/from = "\/bag.html"[\s\S]*?status = 301/);
});
test('all pages share a fixed viewport background with a mobile artwork variant',async()=>{
 const css=await read('dist/css/style.css');
 assert.match(css,/body::before, \.home-page::before[\s\S]*?position:fixed;[\s\S]*?inset:0;[\s\S]*?pointer-events:none/);
 assert.match(css,/background:url\("\.\.\/assets\/Cedille and Co Web Banner Art Nouveau \(1\).png"\) center\/cover no-repeat/);
});
test('requested products have matching photo, film, on-ear sequence and deferred videos',async()=>{
 for(const slug of ['majora','wisteria','jeanne','olea']) {
  const p=products.find(p=>p.slug===slug), html=await read('dist/'+slug+'.html');
  assert.equal(p.paymentLinkPlaceholder,slug.toUpperCase()+'_STRIPE_PAYMENT_LINK');
  assert.equal((html.match(/data-thumbnail=/g)||[]).length,3);
  assert.match(html,/<video[^>]*data-src=[^>]*controls playsinline preload="none" hidden/);
  assert.doesNotMatch(html,/<video[^>]*\s(?:src|autoplay)=/);
  assert.ok(html.indexOf('id="media-0"')<html.indexOf('id="media-1"'));
  assert.ok(html.indexOf('id="media-1"')<html.indexOf('id="media-2"'));
  await access('dist'+decodeURIComponent(p.video.src));
 }
 const jeanne=products.find(p=>p.slug==='jeanne');
 assert.equal(jeanne.collection,null);assert.equal(jeanne.salesModel,null);assert.equal(jeanne.priceCents,null);
});
test('build emits a direct approved link without client JavaScript and preserves sold-out pages',async()=>{
 const {mkdtemp,mkdir,symlink,writeFile,cp,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');const {resolve,join}=await import('node:path');
 const temp=await mkdtemp(join(tmpdir(),'cedille-build-test-'));
 try {
  for(const dir of ['assets','css','js','templates'])await symlink(resolve(dir),join(temp,dir),'dir');
  for(const page of ['index','about','collections','contact','faqs','legal','thanks'])await cp(page+'.html',join(temp,page+'.html'));
  await mkdir(join(temp,'data'));
  const sample=structuredClone(products);
  Object.assign(sample[0],{paymentLink:'https://buy.stripe.com/approvedFixture',paymentLinkApproved:true,productionLeadTime:'Approved timeframe'});
  sample[1].availability='sold_out';
  await writeFile(join(temp,'data/products.json'),JSON.stringify(sample));
  execFileSync(process.execPath,[resolve('scripts/build.mjs')],{cwd:temp});
  const html=await read(join(temp,'dist',sample[0].slug+'.html'));
  assert.match(html,/<a class="product-preorder" href="https:\/\/buy.stripe.com\/approvedFixture"/);
  assert.match(html,/"availability":"https:\/\/schema.org\/PreOrder"/);
  const sold=await read(join(temp,'dist',sample[1].slug+'.html'));
  assert.ok(sold.includes('Sold out'));assert.match(sold,/<button class="product-preorder"[^>]*disabled/);
 } finally {await rm(temp,{recursive:true,force:true});}
});
