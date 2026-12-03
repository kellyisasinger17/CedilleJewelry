import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { photoSource } from "../lib/product-images.mjs";
import { checkoutOrigin, database, isProduction } from "../lib/store.mjs";

const legacy = ["majora", "wisteria", "olea", "fortuna", "peridotstuds"];
const collections = { atelier: "The Atelier", botanicals: "Botanicals", heirloom: "Heirloom" };
const staticRoutes = ["shop", "atelier", "botanicals", "collections", ...legacy];
export const config = {
  path: ["/products/:slug", "/collections/heirloom", "/sitemap.xml",
    "/shop", "/shop.html", "/atelier", "/atelier.html", "/botanicals", "/botanicals.html",
    "/collections", "/collections.html", "/majora", "/majora.html", "/wisteria", "/wisteria.html",
    "/olea", "/olea.html", "/fortuna", "/fortuna.html", "/peridotstuds", "/peridotstuds.html"],
};

const originals = new Map();
async function template(name) {
  if (!staticRoutes.includes(name)) throw new Error("Invalid template");
  if (!originals.has(name)) {
    const filename = name + ".html";
    const html = await readFile(resolve(filename), "utf8")
      .catch(() => readFile(new URL("../../" + filename, import.meta.url), "utf8"));
    originals.set(name, html.replace(/\b(href|src)="((?!https?:|#|\/|mailto:)[^"]+)"/g, '$1="/$2"'));
  }
  return originals.get(name);
}

const escape = (value) => String(value ?? "").replace(/[&<>"']/g,
  (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
const money = (cents) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
const publicPath = (product) => legacy.includes(product.sku) && product.slug === product.sku
  ? "/" + product.slug + ".html" : "/products/" + encodeURIComponent(product.slug);
const collectionPath = (collection) => collection === "heirloom" ? "/collections/heirloom" : "/" + collection + ".html";

function page(body, status = 200, type = "text/html") {
  return new Response(body, { status, headers: {
    "content-type": type + "; charset=utf-8", "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  } });
}

function metadata(html, title, description, canonical) {
  return html.replace(/<title>.*?<\/title>/s, () => "<title>" + escape(title) + "</title>")
    .replace(/<meta name="description"[^>]*>/, () => '<meta name="description" content="' + escape(description) + '">')
    .replace("</head>", () => (canonical ? '<link rel="canonical" href="' + escape(canonical) + '">\n' : "") + "</head>");
}

function productMarkup(html, product, origin) {
  const images = (product.images ?? []).map((image) => ({ ...image, src: photoSource(image.key) })).filter((image) => image.src);
  const canonical = origin + publicPath(product);
  const purchaseLabel = html.match(/<button class="product-preorder"[^>]*>(Purchase|Pre-Order)<\/button>/)?.[1] ?? "Purchase";
  const photoMarkup = images.map((image, index) =>
    '<img src="' + escape(image.src) + '" alt="' + escape(image.alt) + '"' + (index ? ' hidden loading="lazy"' : '') + '>').join("");
  const details = product.specifications.split("\n").filter(Boolean).map((line) => "<li>" + escape(line) + "</li>").join("");
  const description = product.description.split(/\n\s*\n/).map((p) => "<p>" + escape(p) + "</p>").join("");
  const label = collections[product.collection];
  const collection = label ? '<a href="' + collectionPath(product.collection) + '">' + escape(label) + '</a>' : "";
  const section = `<main class="product-main" id="product-content" tabindex="-1">
    <div class="product-gallery" role="group" aria-label="Product photos">
      <div class="eyebrow product-gallery-links"><a href="/shop.html">All Collections</a>${collection}</div>
      <p class="product-gallery-status visually-hidden" role="status"></p>
      <div class="product-photos">${photoMarkup}</div>
      <button type="button" aria-label="Previous photo"${images.length < 2 ? " hidden" : ""}>←</button>
      <button type="button" aria-label="Next photo"${images.length < 2 ? " hidden" : ""}>→</button>
    </div>
    <div class="product-copy">
      <h1>${escape(product.name)}</h1>
      <p class="product-price">${money(product.unit_amount)}</p>
      <p data-store-availability>${product.in_stock ? "In stock" : ""}</p>
      <button class="product-preorder" type="button" data-store-sku="${escape(product.sku)}"
        disabled>${purchaseLabel}</button>
      <p class="store-checkout-status" role="status"></p>
      ${description}
      ${details ? "<h2>Details</h2><ul>" + details + "</ul>" : ""}
      ${[...html.matchAll(/<details class="product-policy">.*?<\/details>/gs)].map((policy) => policy[0]).join("")}
    </div>
  </main>`;
  const seo = product.seo_description || product.description.replace(/\s+/g, " ").slice(0, 180);
  const structured = {
    "@context": "https://schema.org", "@type": "Product", name: product.name, sku: product.sku,
    description: seo, image: images.map((image) => origin + image.src),
    offers: { "@type": "Offer", url: canonical, priceCurrency: "USD", price: (product.unit_amount / 100).toFixed(2),
      availability: "https://schema.org/" + (product.in_stock ? "InStock" : "OutOfStock") },
  };
  return metadata(html, product.seo_title || product.name + " | Cédille & Co.", seo, canonical)
    .replace(/<main\b.*?<\/main>/s, () => section)
    .replace("</head>", () => '<script type="application/ld+json">' + JSON.stringify(structured).replace(/</g, "\\u003c") + "</script></head>");
}

function listMarkup(html, products) {
  const cards = products.map((product) => {
    const source = photoSource(product.images?.[0]?.key ?? "");
    return `<article class="shop-card"><a href="${publicPath(product)}">
      ${source ? '<img src="' + escape(source) + '" alt="" loading="lazy" decoding="async">' : ""}
      <h2>${escape(product.name)}</h2><p>${money(product.unit_amount)}</p>
      ${product.in_stock ? "" : "<p>Sold out</p>"}</a></article>`;
  }).join("");
  return html.replace(/<p class="shop-count">.*?<\/p>/s, () => '<p class="shop-count">' + products.length + (products.length === 1 ? " product" : " products") + "</p>")
    .replace(/<div class="shop-grid">.*?<\/div>/s, () => '<div class="shop-grid">' + cards + "</div>");
}

export default async (request, context) => {
  if (request.method !== "GET" && request.method !== "HEAD") return page(null, 405);
  const path = new URL(request.url).pathname.replace(/\/$/, "");
  const route = path.slice(1).replace(/\.html$/, "");
  const enabled = isProduction(context) && process.env.DYNAMIC_STOREFRONT === "true";
  try {
    if (!enabled) return staticRoutes.includes(route) ? page(await template(route)) : page("Page not found.", 404);
    const origin = checkoutOrigin();
    if (!origin) return page("The storefront is temporarily unavailable.", 503);
    const products = await database("rpc/store_public_products", {});
    if (route === "sitemap.xml") {
      const paths = ["/", "/shop.html", "/collections.html", "/about.html", "/contact.html", "/faqs.html",
        "/legal.html", ...Object.keys(collections).map(collectionPath), ...products.map(publicPath)];
      return page('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
        + paths.map((url) => "<url><loc>" + escape(origin + url) + "</loc></url>").join("") + "</urlset>", 200, "application/xml");
    }
    if (route === "collections") {
      const links = Object.entries(collections).map(([slug, name]) => '<p><a href="' + collectionPath(slug) + '">' + escape(name) + '</a></p>').join("");
      return page((await template(route)).replace(/(<h1>All Collections<\/h1>).*?(<\/header>)/s, (_, heading, end) => heading + links + end));
    }
    const collection = route === "collections/heirloom" ? "heirloom" : route;
    if (route === "shop" || Object.hasOwn(collections, collection)) {
      let html = await template(collection === "heirloom" ? "botanicals" : route);
      if (collection === "heirloom") {
        html = html.replace(/<span aria-current="page">Botanicals<\/span>/, '<span aria-current="page">Heirloom</span>')
          .replace(/(<h1 class="visually-hidden">)Botanicals/, "$1Heirloom")
          .replace('href="/botanicals.html" aria-current="page"', 'href="/botanicals.html"');
      }
      return page(metadata(listMarkup(html, route === "shop" ? products : products.filter((p) => p.collection === collection)),
        (collections[collection] || "Shop All") + " | Cédille & Co.", "Explore Cédille & Co. jewelry.", origin + (route === "shop" ? "/shop.html" : collectionPath(collection))));
    }
    const product = products.find((entry) => path === publicPath(entry) || (legacy.includes(route) && entry.sku === route));
    if (!product) return page("Product not found.", 404);
    return page(productMarkup(await template(legacy.includes(product.sku) ? product.sku : "peridotstuds"), product, origin));
  } catch {
    return page("The storefront is temporarily unavailable.", 503);
  }
};
