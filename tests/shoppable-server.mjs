// Both build arms read one frozen public catalogue. Card rows and the single
// guest estimate were captured from the isolated Express/Mongo reference API.
import { brandKey } from "../src/utils/brandIdentity.js";
import { matchingOffer, searchCatalogue } from '../src/utils/smartSearch.js';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { readFile, stat } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const fixture = JSON.parse(await readFile(new URL('./fixtures/shoppable/catalogue.json', import.meta.url)));
const catalogue = { success: fixture.success, count: fixture.count, products: fixture.products };
const contentTypes = {
  '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.avif': 'image/avif', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.txt': 'text/plain',
};
const allowedParams = new Set(['view', 'limit', 'after', 'category', 'gender', 'brand', 'placement']);
const allowedGenders = new Set(['men', 'women', 'unisex']);

function cardRank(card) {
  return (card.stock > 0 && card.stockStatus !== 'out-of-stock' ? 2 : 0) + (card.isFeatured ? 1 : 0);
}

function cardResponse(params) {
  const placement = params.get('placement');
  const fixed = placement && Object.hasOwn(fixture.placements, placement) ? fixture.placements[placement] : null;
  const rawLimit = params.get('limit') ?? (placement === 'categories' ? '12' : '8');
  const limit = Number(rawLimit);
  const literalCategory = params.get('category');
  const category = literalCategory?.trim().toLowerCase();
  const gender = params.get('gender')?.toLowerCase();
  const brand = params.get('brand');
  const after = params.get('after');
  const cursor = after && /^([0-3])\.([0-9a-f]{24})$/i.exec(after);
  const invalid = [...params.keys()].some(key => !allowedParams.has(key) || params.getAll(key).length !== 1)
    || !/^[1-9]\d?$/.test(rawLimit) || limit > 24
    || (literalCategory !== null && (!category || literalCategory.length > 100 || /[,\x00-\x1f\x7f]/.test(literalCategory)))
    || (gender !== undefined && !allowedGenders.has(gender))
    || (after !== null && !cursor)
    || (brand !== null && (!brand.trim() || brand.length > 100 || /[\x00-\x1f\x7f]/.test(brand)))
    || (placement !== null && (!fixed || category !== undefined || gender !== undefined || after !== null || brand !== null
      || limit > (placement === 'home' ? 8 : 12)));
  if (invalid) return [400, {success: false, message: 'Invalid catalogue card filters or cursor.'}];

  if (fixed) {
    // The API owns curation. Replay its captured IDs in the original order.
    const products = fixed.ids.slice(0, limit).map(id => fixture.cards.find(card => card.id === id));
    return [200, {success: true, view: 'cards', placement, count: products.length, total: fixed.total, products, nextCursor: null}];
  }

  const scoped = fixture.cards.filter(card =>
    (!brand || brandKey(card.brand) === brandKey(brand)) &&
    (!category || card.category.toLowerCase() === category) && (!gender || card.gender.toLowerCase() === gender));
  const remaining = cursor ? scoped.filter(card => {
    const rank = cardRank(card);
    return rank < Number(cursor[1]) || (rank === Number(cursor[1]) && card.id > cursor[2].toLowerCase());
  }) : scoped;
  const products = remaining.slice(0, limit);
  const last = products.at(-1);
  const nextCursor = remaining.length > limit ? cardRank(last) + '.' + last.id : null;
  return [200, {success: true, view: 'cards', count: products.length, total: scoped.length, products, nextCursor}];
}

async function checkoutPreview(req) {
  // This fixture accepts only the recorded public ₹699 cart. It exposes no
  // purchase, payment, account or order writes to either performance build.
  let raw = '';
  for await (const part of req) {
    raw += part;
    if (raw.length > 8192) return [413, {success: false}];
  }
  let request;
  try { request = JSON.parse(raw); } catch { return [400, {success: false}]; }
  if (!isDeepStrictEqual(request, fixture.cartEstimate.request)) {
    return [422, {success: false, message: 'Only the recorded guest cart is available.'}];
  }
  const response = structuredClone(fixture.cartEstimate.response);
  response.quote.deliveryReview.validUntil = new Date(Date.now() + 600000).toISOString();
  return [200, response];
}

function waitForCatalogue() {
  return new Promise(done => setTimeout(done, Number(process.env.SHOPPABLE_API_MS ?? 120)));
}

async function apiResponse(req, url) {
  const route = url.pathname.slice(4);
  if (req.method === 'POST' && route === '/products/search-suggestions') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const { term } = JSON.parse(body);
    return [200, {success: true, result: searchCatalogue(catalogue.products, term, {limit: 4})}];
  }
  if (req.method === 'POST' && route === '/payments/checkout/quote') return checkoutPreview(req);
  if (!['GET', 'HEAD'].includes(req.method)) return [405, {success: false, message: 'Read-only test service.'}];
  if (route === '/brands') {
    const brands = new Map();
    for (const product of catalogue.products) {
      const offer = matchingOffer(product);
      const key = brandKey(product.brand);
      if (!key || product.isActive === false || !offer?.available || !(offer.price > 0)) continue;
      brands.set(key, { key, name:product.brand, logoPath:key === 'gymdrobe' ? '/brands/gymdrobe/logo/000000000000000000000001' : '' });
    }
    return [200, {success:true, brands:[...brands.values()]}];
  }
  if (route === '/products') {
    await waitForCatalogue();
    return url.searchParams.get('view') === 'cards' ? cardResponse(url.searchParams) : [200, catalogue];
  }
  const detail = /^\/products\/([^/]+)(\/reviews)?$/.exec(route);
  if (detail) {
    let key;
    try { key = decodeURIComponent(detail[1]); } catch { return [400, {success: false}]; }
    const product = catalogue.products.find(row => row.id === key || row.slug === key
      || (row.legacyId != null && String(row.legacyId) === key));
    if (!product) return [404, {success: false, message: 'Product not found.'}];
    if (detail[2]) return [200, {success: true, reviews: product.reviews}];
    if (url.searchParams.get('view') === 'detail') {
      await waitForCatalogue();
      // The live snapshot predates the optional public search aliases array.
      const {reviews, ...fields} = product;
      return [200, {success: true, view: 'detail', product: {searchAliases: [], ...fields}}];
    }
    return [200, {success: true, product}];
  }
  if (route === '/shipping-settings') return [200, {success: true, settings: {enabled: false, freeShipping: {enabled: false}}}];
  if (route.startsWith('/payments/')) return [403, {success: false, message: 'No payments in this timing fixture.'}];
  return [200, {success: true, settings: {enabled: false}, products: [], orders: [], addresses: [], notifications: [], config: {enabled: false}}];
}

async function answer(req, res, root) {
  const url = new URL(req.url, 'http://127.0.0.1');
  const headers = {'Access-Control-Allow-Origin': '*', 'Timing-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization', 'Access-Control-Allow-Methods': 'GET,HEAD,POST,OPTIONS'};
  if (req.method === 'OPTIONS') {
    res.writeHead(204, headers);
    return res.end();
  }

  function send(status, mime, payload, cache) {
    const compressed = /(html|javascript|css|json|svg)/.test(mime) && /gzip/.test(req.headers['accept-encoding'] || '');
    let bytes = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
    if (compressed) bytes = gzipSync(bytes);
    res.writeHead(status, {...headers, 'Content-Type': mime, 'Content-Length': bytes.length, 'Cache-Control': cache,
      ...(compressed && {'Content-Encoding': 'gzip', Vary: 'Accept-Encoding'})});
    res.end(req.method === 'HEAD' ? undefined : bytes);
  }

  if (url.pathname === '/api/brands/gymdrobe/logo/000000000000000000000001') {
    const logo = await readFile(new URL('../public/brand/gymdrobe-wordmark-green.webp', import.meta.url));
    return send(200, 'image/webp', logo, 'public,max-age=3600');
  }
  if (url.pathname.startsWith('/api/')) {
    const [status, body] = await apiResponse(req, url);
    return send(status, 'application/json', JSON.stringify(body), 'no-store');
  }
  if (!root) return send(404, 'text/plain', 'API only', 'no-store');
  const decoded = decodeURIComponent(url.pathname);
  let filename = path.resolve(root, '.' + decoded);
  if (filename !== root && !filename.startsWith(root + path.sep)) return send(404, 'text/plain', 'Not found', 'no-store');
  if (!path.extname(filename)) {
    try {
      if ((await stat(filename)).isDirectory()) filename = path.join(filename, 'index.html');
    } catch {
      filename = path.join(root, 'index.html');
    }
  }
  try {
    const bytes = await readFile(filename);
    if (url.pathname === '/' && url.searchParams.has('stream-head')) {
      const html = bytes.toString();
      const split = html.indexOf('</head>');
      if (split < 0) throw new Error('Missing HTML head');
      res.writeHead(200, {...headers, 'Content-Type': 'text/html', 'Cache-Control': 'no-store'});
      res.write(html.slice(0, split));
      await new Promise(resolve => setTimeout(resolve, 700));
      return res.end(html.slice(split));
    }
    // The static build emits HTML documents at extensionless /shop and /product/:id paths.
    const ext = path.extname(filename) || '.html';
    return send(200, contentTypes[ext] || 'application/octet-stream', bytes, ext === '.html' ? 'no-cache' : 'public,max-age=3600');
  } catch {
    return send(404, 'text/plain', 'Not found', 'no-store');
  }
}

export async function serve(port, dir) {
  const root = dir ? path.resolve(dir) : null;
  const handler = (req, res) => answer(req, res, root).catch(error => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
    console.error(error.message);
  });
  const server = process.env.SHOPPABLE_TLS_KEY
    ? https.createServer({key: await readFile(process.env.SHOPPABLE_TLS_KEY), cert: await readFile(process.env.SHOPPABLE_TLS_CERT)}, handler)
    : http.createServer(handler);
  await new Promise((resolve, reject) => server.once('error', reject).listen(Number(port), '127.0.0.1', resolve));
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await serve(process.argv[2], process.argv[3]);
  console.log('Serving shoppable fixture on loopback port', process.argv[2]);
}
