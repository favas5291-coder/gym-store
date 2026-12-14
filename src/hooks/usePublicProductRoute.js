import { useCallback, useEffect, useReducer, useRef } from "react";
import { readProductDetail, readProductPage, startupProductData } from "../services/productApi.js";

import { firstOptions } from "../utils/cartUtils.js";
import { productImageSources } from "../utils/productImages.js";
import { productPhotoAttributes } from "../utils/responsiveProductImage.js";

function warmFirstRow(rows) {
  for (const row of rows.slice(0, 2)) {
    const source = productImageSources(row, firstOptions(row).selectedColor)[0];
    if (!source) continue;
    const {src, srcSet, sizes} = productPhotoAttributes(source);
    const photo = new Image();
    photo.decoding = "async";
    photo.fetchPriority = "high";
    if (srcSet) {
      photo.sizes = sizes;
      photo.srcset = srcSet;
    }
    photo.src = src;
  }
}

const lifetime = 30000;
const emptyRows = [];
const productKeys = product => [product.id, product._id, product.slug, product.legacyId].filter(key => key != null && key !== "").map(String);

function emptyPage() {
  return {rows: [], cursor: null, total: 0, time: Date.now(), finished: false, error: null};
}

function acceptPage(entry, data, details, normalize) {
  const cursor = entry.cursor;
  if (data.nextCursor != null && (typeof data.nextCursor !== "string" || !data.nextCursor || data.nextCursor === cursor || !data.products.length)) {
    throw new Error("The catalogue changed while paging. Please retry.");
  }
  const rows = data.products.map(row => normalize(data.view === "cards" ? {...row, cardSummary: true} : row)).filter(row => row?.isActive);
  const oldIds = new Set(entry.rows.map(row => row.id));
  entry.rows = [...entry.rows, ...rows.filter(row => !oldIds.has(row.id))];
  entry.placement = data.placement;
  entry.cursor = data.nextCursor ?? null;
  // A numbered slice is complete by itself, including on a clamped last
  // page. A previous deployment may still return a normal cursor response.
  if (Number.isSafeInteger(data.offset) && data.offset >= 0) entry.offset = data.offset;
  entry.finished = details || entry.offset !== undefined || !entry.cursor;
  entry.total = Number.isSafeInteger(data.total) ? data.total : entry.rows.length;
  entry.time = Date.now();
  return rows;
}

export function usePublicProductRoute(path, page, normalize, haveFullCatalog) {
  const cache = useRef(new Map());
  const records = useRef(new Map());
  const [revision, update] = useReducer(n => n + 1, 0);
  const live = useRef(false);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const invalidate = useCallback(() => {
    cache.current.clear();
    records.current.clear();
    if (live.current) update();
  }, []);

  const remember = useCallback((rows, detailed) => {
    for (const row of rows) {
      for (const key of productKeys(row)) {
        const previous = records.current.get(key);
        if (detailed || !previous?.detailed || Date.now() - previous.time >= lifetime) {
          records.current.set(key, {row, detailed, time: Date.now()});
        }
      }
    }
  }, []);

  // If the HTML request finished during module loading, render its validated page
  // on the initial commit. A pending or invalid response still uses the normal API path.
  const initialized = useRef(false);
  if (!initialized.current) {
    initialized.current = true;
    const data = startupProductData(path);
    const details = data?.view === "detail" && data.product && (data.product.id || data.product._id || data.product.slug);
    if (details || (data?.view === "cards" && Array.isArray(data.products))) {
      const first = emptyPage();
      try {
        const rows = acceptPage(first, details ? {products: [{...data.product, reviewSummary: true}]} : data, Boolean(details), normalize);
        remember(rows, Boolean(details));
        cache.current.set(path, first);
      } catch {
        // The normal request handler exposes invalid pagination through the retry UI.
      }
    }
  }

  const load = useCallback(async (key, required = 1, fresh = false, background = false) => {
    if (!key || key === "/products") return;
    let entry = cache.current.get(key);
    const previous = background && entry?.rows.length ? entry : null;
    if (!entry || (!entry.pending && (fresh || Date.now() - entry.time >= lifetime))) {
      entry = emptyPage();
      cache.current.set(key, entry);
    }
    if (entry.error && !fresh) return;
    const details = key.startsWith("/products/");
    while (!entry.finished && entry.rows.length < required) {
      if (!entry.pending) {
        const cursor = entry.cursor;
        const legacyPath = key.replace(/&page=\d+$/, "");
        const fetch = details
          ? readProductDetail(key, {fresh}).then(product => ({products: [product]}))
          : readProductPage(cursor ? legacyPath + "&after=" + encodeURIComponent(cursor) : key, {fresh})
            .catch(error => {
              if (!cursor && error.status === 400 && legacyPath !== key) return readProductPage(legacyPath, {fresh});
              throw error;
            });
        entry.pending = fetch.then(data => {
          if (cache.current.get(key) !== entry) return;
          const rows = acceptPage(entry, data, details, normalize);
          remember(rows, details || data.view !== "cards");
          // Client-side collection taps do not receive a new document with parser hints.
          if (!cursor && !details && !data.placement && key.includes("limit=12") && !key.includes("placement=")) warmFirstRow(rows);
        }).catch(error => {
          // A failed background check must not replace a viewed product with
          // a network error. Price/offer timers still expire independently.
          if (previous && cache.current.get(key) === entry &&
              (!error.status || error.status === 429 || error.status >= 500)) {
            cache.current.set(key, previous);
            if (live.current) update();
            return;
          }
          entry.error = error;
          entry.finished = true;
        }).finally(() => {
          entry.pending = null;
          if (live.current && cache.current.get(key) === entry) update();
        });
      }
      await entry.pending;
      if (cache.current.get(key) !== entry) return;
    }
  }, [normalize, remember]);

  const cardPage = path?.startsWith("/products?");
  const direct = path?.startsWith("/products/");
  const needs = cardPage ? Math.max(1, page) * (new URLSearchParams(path.split("?")[1]).get("limit") || 12) : 1;
  useEffect(() => { if (!cardPage || !haveFullCatalog) load(path, needs); }, [path, needs, load, cardPage, haveFullCatalog]);
  const scope = cache.current.get(path);
  const detail = direct && scope?.rows[0];
  const monitorStock = Boolean(detail?.catalogueOnly || detail?.availabilityOptions?.length || detail?.variantPrices?.length);
  const expiry = Math.min(...[
    detail?.previewStatus?.expires, detail?.previewStatus?.retailUntil, detail?.offerUntil,
  ].filter(until => Number.isFinite(until) && until > 0));
  useEffect(() => {
    if (!monitorStock && !Number.isFinite(expiry)) return;
    // Only recheck an open detail page. Never poll each card or variant.
    let timer, active = true, checking = false, last = Date.now();
    const check = async () => {
      clearTimeout(timer);
      if (!active || checking || document.visibilityState === "hidden") return;
      checking = true;
      last = Date.now();
      try {
        await load(path, 1, true, true);
      } finally {
        checking = false;
        if (active) timer = setTimeout(check, 60000);
      }
    };
    const refreshBy = monitorStock ? 300000 : 2147483647;
    const resume = () => {
      if (checking) return;
      clearTimeout(timer);
      if (document.visibilityState === "hidden") return;
      const now = Date.now();
      const due = Math.min(last + 60000, expiry - 30000);
      timer = setTimeout(check, Math.max(0, due - now, last + 5000 - now));
    };
    timer = setTimeout(check, Math.max(5000, Math.min(refreshBy, expiry - Date.now() - 30000)));
    document.addEventListener("visibilitychange", resume);
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [expiry, path, load, monitorStock]);
  const ready = Boolean(scope && (scope.finished || scope.rows.length >= needs));
  const lookup = useCallback(id => records.current.get(String(id)), []);
  const getPage = useCallback(key => cache.current.get(key), []);
  const readError = useCallback(key => cache.current.get(key)?.error, []);
  const allKnown = useCallback((freshOnly = false) => {
    const rows = new Set();
    for (const record of records.current.values()) {
      if (!freshOnly || Date.now() - record.time < lifetime) rows.add(record.row);
    }
    return [...rows];
  }, []);
  const refresh = useCallback(() => load(path, needs, true), [load, path, needs]);
  return {revision, load, remember, lookup, readError, allKnown, invalidate, refresh, getPage, placement: scope?.placement,
    active: Boolean(cardPage || direct), cardPage, direct, ready, rows: scope?.rows || emptyRows, total: scope?.total || 0,
    offset: scope?.offset, error: scope?.error, hasMore: Boolean(scope?.cursor)};
}
