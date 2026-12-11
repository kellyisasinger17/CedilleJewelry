import { readFile, writeFile, mkdir, rm, cp, readdir, access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { collections, escape as e, money, purchasable, availabilityLabel, validateCatalog } from './catalog.mjs';
const read = path => readFile(path,'utf8');
const products=JSON.parse(await read('data/products.json'));
validateCatalog(products);
for (const p of products) for (const media of [...p.photographs, ...(p.video ? [p.video] : [])]) await access('.'+decodeURIComponent(media.src));
const origin = process.env.SITE_URL || 'https://cedilleandco.com';
const site=new URL(origin);
if (site.protocol !== 'https:' || site.pathname !== '/' || site.search || site.hash || site.username || site.password) throw Error('SITE_URL must be an HTTPS origin');
const dist=resolve('dist');
await rm(dist,{recursive:true,force:true}); await mkdir(dist);
// Explicit public allowlist: private source, docs and scripts never enter the publish directory.
const publicPages=['index','about','collections','contact','faqs','legal','thanks'];
for (const name of publicPages) await cp(name+'.html',dist+'/'+name+'.html');
for (const dir of ['assets','css','js']) await cp(dir,dist+'/'+dir,{recursive:true});
const absolute = html => html.replace(/\b(href|src)="((?!https?:|#|\/|mailto:)[^"]+)"/g,'$1="/$2"');
function metadata(html,title,description,path,image) {
 const url=site.origin+path;
 return html.replace(/<title>.*?<\/title>/s,()=>'<title>'+e(title)+'</title>')
 .replace(/<meta name="description"[^>]*>/,()=>'<meta name="description" content="'+e(description)+'">')
 .replace('</head>',()=>`<link rel="canonical" href="${e(url)}">\n<meta property="og:title" content="${e(title)}"><meta property="og:description" content="${e(description)}"><meta property="og:url" content="${e(url)}"><meta property="og:type" content="${image?'product':'website'}">${image?`<meta property="og:image" content="${e(site.origin+image)}">`:''}</head>`);
}
const policies=await read('templates/product-policies.html');
const productTemplate=absolute(await read('templates/product.html'));
for (const p of products) {
 const enabled=purchasable(p), label=availabilityLabel(p);
 const notice=p.salesModel==='made_to_order'?`<div class="production-notice" id="production-notice"><p>Made especially for you. Each piece is thoughtfully crafted to order.</p><p>${p.productionLeadTime?'Ships within '+e(p.productionLeadTime)+'.':'Production timeframe will be shared before ordering opens.'}</p></div>`:'';
 const purchase=enabled?`<a class="product-preorder" href="${e(p.paymentLink)}"${notice?' aria-describedby="production-notice"':''}>Purchase</a>`:`<button class="product-preorder" type="button" disabled aria-describedby="purchase-status">${p.availability==='sold_out'?'Sold out':'Coming Soon'}</button>`;
 const media=p.video ? [p.photographs[0], {...p.video,type:'video'}, ...p.photographs.slice(1)] : p.photographs;
 const images=media.map((im,i)=>im.type==='video'
   ? `<video id="media-${i}" data-media data-src="${e(im.src)}" poster="${e(im.poster)}" aria-label="${e(im.label)}" controls playsinline preload="none" hidden><p>Your browser cannot play this film. <a href="${e(im.src)}">Download the product film</a>.</p></video>`
   : `<img id="media-${i}" data-media src="${e(im.src)}" alt="${e(im.alt)}" decoding="async" sizes="(max-width: 767px) calc(100vw - 2rem), 600px"${im.width?` width="${e(im.width)}" height="${e(im.height)}"`:''}${i?' hidden loading="lazy"':' fetchpriority="high"'}>`).join('\n');
 const thumbnails=media.map((im,i)=>`<button type="button" data-thumbnail="${i}" aria-label="Show ${e(im.label || im.alt)}" aria-controls="media-${i}" aria-pressed="${i===0}"><img src="${e(im.poster || im.src)}" alt="" loading="lazy" decoding="async">${im.type==='video'?'<span class="video-play" aria-hidden="true">▶</span>':''}</button>`).join('');
 const shipping=p.salesModel==='made_to_order'?(p.productionLeadTime?'Each piece is made to order and ships within '+e(p.productionLeadTime)+'.':'Production timeframe will be confirmed before ordering opens.'):'See the full shipping policy for processing times and available destinations.';
 const care=p.careInstructions || 'Remove your jewelry before swimming, showering, exercising, or sleeping. Avoid perfumes, lotions, cleaning products, and harsh chemicals. Store jewelry separately in a cool, dry place.';
 const main=`<main class="product-main" id="product-content" tabindex="-1"><div class="product-gallery" data-gallery role="region" aria-label="${e(p.name)} media gallery" tabindex="0"><div class="eyebrow product-gallery-links"><a href="/shop.html">All Collections</a>${p.collection?`<a href="/${p.collection}.html">${collections[p.collection]}</a>`:''}</div><p class="product-gallery-status visually-hidden" role="status" aria-live="polite" aria-atomic="true">Media 1 of ${media.length}: ${e(media[0].alt)}</p><div class="product-photos">${images}</div><div class="gallery-controls"><button type="button" data-previous aria-label="Previous media"${media.length<2?' hidden':''}>←</button><div class="gallery-thumbnails" aria-label="Choose product media">${thumbnails}</div><button type="button" data-next aria-label="Next media"${media.length<2?' hidden':''}>→</button></div></div><div class="product-copy"><p class="eyebrow">${p.collection?e(collections[p.collection]):'Collection details coming soon'}</p><h1>${e(p.name)}</h1><p class="product-price">${money(p)}</p>${p.descriptionHtml}<h2>Details</h2>${p.details.length || p.metal?`<ul>${[...(p.metal?['Metal: '+p.metal]:[]),...(p.gemstones?['Gemstones: '+p.gemstones]:[]),...(p.dimensions?['Length: '+p.dimensions]:[]),...p.details].map(x=>'<li>'+e(x)+'</li>').join('')}</ul>`:'<p>Materials and specifications will be shared soon.</p>'}${notice}${purchase}<p id="purchase-status" role="status">${!enabled && label==='Temporarily unavailable'?'Coming soon':label}</p><h2>Jewelry care</h2><p>${e(care)}</p>${policies.replace('{{SHIPPING_EXPECTATION}}',shipping)}</div></main>`;
 let html=metadata(productTemplate.replace('{{PRODUCT_MAIN}}',()=>main),p.seoTitle,p.seoDescription,'/'+p.slug+'.html',p.photographs[0].src);
 const structured={'@context':'https://schema.org','@type':'Product',name:p.name,sku:p.sku,description:p.seoDescription,image:p.photographs.map(x=>site.origin+x.src)};
 // No offer is advertised when the product cannot actually be purchased.
 if(enabled) structured.offers={'@type':'Offer',url:site.origin+'/'+p.slug+'.html',priceCurrency:p.currency,price:(p.priceCents/100).toFixed(2),availability:'https://schema.org/'+(p.salesModel==='made_to_order'?'PreOrder':'InStock')};
 html=html.replace('</head>',()=>'<script type="application/ld+json">'+JSON.stringify(structured).replace(/</g,'\\u003c')+'</script></head>');
 await writeFile(dist+'/'+p.slug+'.html',html);
}
for(const collection of ['shop',...Object.keys(collections)]) {
 let html=absolute(await read('templates/'+(collection==='heirloom'?'botanicals':collection)+'.html'));
 const name=collections[collection]||'Shop All';
 if(collection==='heirloom') html=html.replaceAll('Botanicals','Heirloom').replace('href="/botanicals.html" aria-current="page"','href="/heirloom.html" aria-current="page"');
 const subset=products.filter(p=>collection==='shop'||p.collection===collection);
 const cards=subset.map(p=>`<article class="shop-card"><a href="/${p.slug}.html"><img src="${e(p.photographs[0].src)}" alt="${e(p.photographs[0].alt)}" loading="lazy"><h2>${e(p.name)}</h2><p>${money(p)}</p><p>${availabilityLabel(p)}</p></a></article>`).join('');
 html=html.replace(/<p class="shop-count">.*?<\/p>/s,()=>`<p class="shop-count">${subset.length} ${subset.length===1?'product':'products'}</p>`).replace(/<div class="shop-grid">.*?<\/div>/s,()=>'<div class="shop-grid">'+cards+'</div>');
 await writeFile(dist+'/'+collection+'.html',metadata(html,name+' | Cédille & Co.','Explore '+name+' jewelry from Cédille & Co.','/'+collection+'.html'));
}
const paths=['/',...publicPages.filter(x=>x!=='index'&&x!=='thanks').map(x=>'/'+x+'.html'),'/shop.html',...Object.keys(collections).map(x=>'/'+x+'.html'),...products.map(p=>'/'+p.slug+'.html')];
await writeFile(dist+'/sitemap.xml','<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+paths.map(p=>'<url><loc>'+e(site.origin+p)+'</loc></url>').join('')+'</urlset>');
await writeFile(dist+'/robots.txt','User-agent: *\nAllow: /\nDisallow: /.netlify/\nSitemap: '+site.origin+'/sitemap.xml\n');
// Minimal retired-route error page uses existing typography and background.
await writeFile(dist+'/404.html',`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Page not found | Cédille &amp; Co.</title><link rel="stylesheet" href="/css/style.css"></head><body><main class="shop-main"><h1>Page not found</h1><p><a href="/shop.html">Explore the jewelry collection</a></p></main></body></html>`);
console.log('Built '+products.length+' static product pages; '+products.filter(purchasable).length+' approved purchase links.');
