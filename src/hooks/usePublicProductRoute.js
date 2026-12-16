import { useCallback, useEffect, useReducer, useRef } from "react";
import { readProductDetail, readProductPage, startupProductData } from "../services/productApi.js";

import { continuationPath } from "../utils/publicProductRoute.js";
import { acceptPage, emptyPage } from "../utils/productPages.js";
import { monitorProduct } from "../utils/productRefresh.js";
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
    for (const entry of cache.current.values()) entry.controller?.abort();
    cache.current.clear();
    records.current.clear();
    if (live.current) update();
  }, []);

  const remember = useCallback((rows, detailed) => {
    for (const row of rows) {
      for (const key of productKeys(row)) {
        const previous = records.current.get(key);
        if (detailed || !previous?.detailed || Date.now() - previous.time >= lifetime) {
          records.current.delete(key);
          records.current.set(key, {row, detailed, time: Date.now()});
          if (records.current.size > 2400) records.current.delete(records.current.keys().next().value);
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

  const load = useCallback(async (key, required = 1, fresh = false, background = false, append = false) => {
    if (!key || key === "/products") return;
    let entry = cache.current.get(key);
    if (append && (!entry || entry.pending || entry.finished)) return;
    const previous = background && entry?.rows.length ? entry : null;
    if (!entry || (!append && !entry.pending && (fresh || (!entry.expanded && Date.now() - entry.time >= lifetime)))) {
      entry = emptyPage();
      if (previous) entry.previous = previous;
      cache.current.set(key, entry);
    }
    if (entry.error && !fresh) return;
    const details = key.startsWith("/products/");
    while (!entry.finished && (append || (entry.offset === undefined && entry.consumed < required))) {
      if (!entry.pending) {
        const continuation = entry.consumed > 0;
        const legacyPath = key.replace(/&page=\d+$/, "");
        const controller = new AbortController();
        entry.controller = controller;
        const options = {fresh: fresh || !!entry.moreError, pageSignal: controller.signal};
        entry.moreError = null;
        const fetch = details
          ? readProductDetail(key, {fresh}).then(product => ({products: [product]}))
          : readProductPage(continuationPath(key, entry), options)
            .catch(error => {
              if (!continuation && error.status === 400 && legacyPath !== key) return readProductPage(legacyPath, options);
              throw error;
            });
        entry.pending = fetch.then(data => {
          if (controller.signal.aborted || cache.current.get(key) !== entry) return;
          const rows = acceptPage(entry, data, details, normalize);
          if (append) entry.expanded = true;
          // Bound secondary list caches. The active catalogue stays available for Back.
          cache.current.delete(key);
          cache.current.set(key, entry);
          let retained = 0, lists = 0;
          for (const [oldKey, old] of [...cache.current].reverse()) {
            if (oldKey === key || old.pending) continue;
            retained += old.rows.length;
            if (retained > 12000 || ++lists >= 32) cache.current.delete(oldKey);
          }
          remember(rows, details || data.view !== "cards");
          // Client-side collection taps do not receive a new document with parser hints.
          if (!continuation && !details && !data.placement && key.includes("limit=12") && !key.includes("placement=")) warmFirstRow(rows);
        }).catch(error => {
          if (controller.signal.aborted) return;
          if (append) {
            entry.moreError = error;
            return;
          }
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
          delete entry.controller;
          delete entry.previous;
          if (live.current && cache.current.get(key) === entry) update();
        });
      }
      const controller = entry.controller;
      await entry.pending;
      if (append || controller.signal.aborted || cache.current.get(key) !== entry) return;
    }
  }, [normalize, remember]);

  const cardPage = path?.startsWith("/products?");
  const direct = path?.startsWith("/products/");
  // Offset links land directly on a slice. An older cursor-only service
  // needs to walk to the bookmarked slice, never beyond it.
  const needs = cardPage && page > 1 ? page * (new URLSearchParams(path.split("?")[1]).get("limit") || 12) : 1;
  const activeList = useRef(null);
  useEffect(() => {
    const oldKey = activeList.current;
    if (oldKey && oldKey !== path) {
      const old = cache.current.get(oldKey);
      old?.controller?.abort();
      if (!old?.rows.length) cache.current.delete(oldKey);
    }
    activeList.current = cardPage ? path : null;
    if (!cardPage || !haveFullCatalog) load(path, needs);
  }, [path, needs, load, cardPage, haveFullCatalog]);
  const current = cache.current.get(path);
  const scope = current?.previous || current;
  const detail = direct && scope?.rows[0];
  const monitorStock = Boolean(detail?.catalogueOnly || detail?.availabilityOptions?.length || detail?.variantPrices?.length);
  const expiry = Math.min(...[
    detail?.previewStatus?.expires, detail?.previewStatus?.retailUntil, detail?.offerUntil,
  ].filter(until => Number.isFinite(until) && until > 0));
  const monitoring = monitorStock || Number.isFinite(expiry);
  useEffect(() => {
    if (monitoring) return monitorProduct(expiry, () => load(path, 1, true, true));
  }, [expiry, path, load, monitoring]);
  const ready = Boolean(scope && (scope.finished || scope.offset !== undefined || scope.consumed >= needs));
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
  const loadMore = useCallback(() => load(path, 1, false, false, true), [load, path]);
  return {revision, loadMore, load, remember, lookup, readError, allKnown, invalidate, refresh, getPage, placement: scope?.placement,
    monitoring, active: Boolean(cardPage || direct), cardPage, direct, ready, rows: scope?.rows || emptyRows, total: scope?.total || 0,
    offset: scope?.offset, error: scope?.error, hasMore: !!scope?.paged && !scope.finished,
    expanded: !!(scope?.expanded || scope?.moreError), paged: !!scope?.paged, moreError: scope?.moreError};
}
