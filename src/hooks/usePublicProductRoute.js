import { useCallback, useEffect, useReducer, useRef } from "react";
import { readProductDetail, readProductPage } from "../services/productApi.js";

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

  const load = useCallback(async (key, required = 1, fresh = false) => {
    if (!key || key === "/products") return;
    let entry = cache.current.get(key);
    if (!entry || (!entry.pending && (fresh || Date.now() - entry.time >= lifetime))) {
      entry = {rows: [], cursor: null, total: 0, time: Date.now(), finished: false, error: null};
      cache.current.set(key, entry);
    }
    if (entry.error && !fresh) return;
    const details = key.startsWith("/products/");
    while (!entry.finished && entry.rows.length < required) {
      if (!entry.pending) {
        const cursor = entry.cursor;
        const fetch = details
          ? readProductDetail(key, {fresh}).then(product => ({products: [product]}))
          : readProductPage(cursor ? key + "&after=" + encodeURIComponent(cursor) : key, {fresh});
        entry.pending = fetch.then(data => {
          if (cache.current.get(key) !== entry) return;
          if (data.nextCursor != null && (typeof data.nextCursor !== "string" || !data.nextCursor || data.nextCursor === cursor || !data.products.length)) {
            throw new Error("The catalogue changed while paging. Please retry.");
          }
          const rows = data.products.map(row => normalize(data.view === "cards" ? {...row, cardSummary: true} : row)).filter(row => row?.isActive);
          // A client-side collection tap has no new HTML document or parser hints.
          if (!cursor && !details && !data.placement && key.includes("limit=12") && !key.includes("placement=")) warmFirstRow(rows);
          const oldIds = new Set(entry.rows.map(row => row.id));
          entry.rows = [...entry.rows, ...rows.filter(row => !oldIds.has(row.id))];
          entry.placement = data.placement;
          entry.cursor = data.nextCursor ?? null;
          entry.finished = details || !entry.cursor;
          entry.total = Number.isSafeInteger(data.total) ? data.total : entry.rows.length;
          entry.time = Date.now();
          remember(rows, details || data.view !== "cards");
        }).catch(error => {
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
  const ready = Boolean(scope && (scope.finished || scope.rows.length >= needs));
  const lookup = useCallback(id => records.current.get(String(id)), []);
  const getPage = useCallback(key => cache.current.get(key), []);
  const readError = useCallback(key => cache.current.get(key)?.error, []);
  const allKnown = useCallback(() => [...new Set([...records.current.values()].map(record => record.row))], []);
  const refresh = useCallback(() => load(path, needs, true), [load, path, needs]);
  return {revision, load, remember, lookup, readError, allKnown, invalidate, refresh, getPage, placement: scope?.placement,
    active: Boolean(cardPage || direct), cardPage, direct, ready, rows: scope?.rows || emptyRows, total: scope?.total || 0,
    error: scope?.error, hasMore: Boolean(scope?.cursor)};
}
