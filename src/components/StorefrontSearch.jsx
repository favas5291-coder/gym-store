import { unavailableSelection } from "../utils/availabilityWatch.js";
import BrandPrice from "./BrandPrice.jsx";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, ChevronRight, Clock3, Mic, Search, Tag, X } from "lucide-react";
import { useCatalog } from "../context/CatalogContext.jsx";
import { productDepartment, normalizeCatalogText } from "../utils/catalog.js";
import { indexForCatalogue, matchingOffer, searchCatalogue } from "../utils/smartSearch.js";
import PhotoSearchButton from "./PhotoSearchButton.jsx";
import BrandPill from "./BrandPill.jsx";
import { brandKey, brandFilterPath } from "../utils/brandIdentity.js";
import previews from "../utils/cataloguePhotoPreviews.json" with { type: "json" };
import { productImageSources } from "../utils/productImages.js";
import { discoveryNeeds } from "../utils/discovery.js";
import { brandLogoUrl, getBrandLogos, getSearchSuggestions } from "../services/productApi.js";
import { prefetchRoute } from "../utils/routePrefetch.js";
import { categoryPath, ProductImage } from "./StorefrontShared.jsx";
import "./StorefrontSearch.css";

const needPhotos = { "starting-gym": "/editorial/training-top-250.webp", "carry-gear": "/editorial/starter-bag-250.webp", "stay-hydrated": "/editorial/shaker-360.webp" };

const searchPath = query => "/shop?" + new URLSearchParams({ search: query });

function categoryLabel(value) {
  // Keep catalogue keys intact in links; legacy categories were often entered in capitals.
  return value.replace(/\b[A-Z]{2,}\b/g, word =>
    /^(BCAA|EAA|HIIT|UV|XL|XXL)$/.test(word) ? word : word[0] + word.slice(1).toLowerCase());
}

const hintLabels = new Map([["bag", "Gym bags"], ["compression t-shirt", "Compression T-shirts"]]);

function categoryPhoto(product, category) {
  const sources = productImageSources(product);
  for (const source of sources) {
    const preview = previews[source];
    if (!preview) continue;
    const [name, , , widths, extension = "webp"] = preview;
    const path = width => "/media/catalogue/" + name + "-" + width + "." + extension;
    return { src: path(widths[0]), srcSet: widths.map(w => path(w) + " " + w + "w").join(", "), sizes:"76px" };
  }
  const cover = {
    bag: "/editorial/starter-bag-250.webp",
    sneakers: "/media/catalogue/dropset-black-192.webp",
    "shaker bottles": "/editorial/shaker-180.webp",
    tumbler: "/editorial/shaker-180.webp",
  }[category.toLowerCase()];
  const mediaOrigin = new URL(brandLogoUrl("/"), window.location.origin).origin;
  const local = sources.find(source => {
    try {
      const url = new URL(source, window.location.origin);
      return url.origin === window.location.origin || (url.origin === mediaOrigin && url.pathname.startsWith("/api/"));
    } catch { return false; }
  });
  return cover || local ? { src: cover || local } : null;
}

function categorySuggestions(products) {
  const groups = new Map();
  for (const product of products) {
    const key = product?.category?.trim();
    if (!key || product.isActive === false) continue;
    const offer = matchingOffer(product);
    if (!offer?.available || !(offer.price > 0)) continue;
    const id = normalizeCatalogText(key);
    const entry = groups.get(id) || { key, department: productDepartment(product), preview: product, count: 0 };
    entry.count++;
    groups.set(id, entry);
  }
  const ranked = [...groups.values()].sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  const firstByDepartment = ["workout", "accessories", "shoes", "hydration", "supplements"]
    .map(department => ranked.find(entry => entry.department === department)).filter(Boolean);
  return [...new Set([...firstByDepartment, ...ranked])].slice(0, 6).map(({ key, preview }) => ({
    type: "category", group: "Shop by category", preview, thumbnail: categoryPhoto(preview, key),
    label: hintLabels.get(key.toLowerCase()) || categoryLabel(key),
    href: categoryPath(key),
  }));
}

function IdleHint({ categories, rotate }) {
  const [position, setPosition] = useState(0);
  useEffect(() => {
    if (!rotate || position >= categories.length - 1) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const root = document.documentElement;
    let timer;
    function schedule() {
      clearTimeout(timer);
      if (!motion.matches && !document.hidden && !root.hasAttribute("data-home-boot")) {
        timer = setTimeout(() => setPosition(position + 1), 4000);
      }
    }
    const handoff = new MutationObserver(schedule);
    if (root.hasAttribute("data-home-boot")) handoff.observe(root, { attributes: true, attributeFilter: ["data-home-boot"] });
    motion.addEventListener("change", schedule);
    document.addEventListener("visibilitychange", schedule);
    schedule();
    return () => {
      clearTimeout(timer);
      handoff.disconnect();
      motion.removeEventListener("change", schedule);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [categories, position, rotate]);

  const index = Math.min(position, categories.length - 1);
  return <span className="gs-idle-hint" aria-hidden="true">
    Search for <span className="gs-terms" key={categories[index].href}>
      {index > 0 && <span className="gs-outgoing">{categories[index - 1].label}</span>}
      <strong className={index > 0 ? "gs-incoming" : undefined}>{categories[index].label}</strong>
    </span>
  </span>;
}

function suggestions(query, result) {
  if (!result) return [];
  const products = result.matches.map(({ product, price, available, color, size }) => {
    const selection = new URLSearchParams();
    if (color) selection.set("colour", color);
    if (size) selection.set("size", size);
    const href = "/product/" + encodeURIComponent(product.id) + (selection.size ? "?" + selection : "");
    return { type: "product", label: product.name, product, price, available, color, size, href };
  });
  const sections = [
    ...result.categories.slice(0, 2).map(label => ({ type: "category", label })),
    ...result.brands.slice(0, 1).map(label => ({ type: "brand", label })),
  ].map(item => ({
    ...item, label: item.type === "category" ? categoryLabel(item.label) : item.label,
    href: "/shop?" + new URLSearchParams({ [item.type]: item.label, search: query }),
  }));
  const phrases = [...new Set([result.correctedQuery, ...(result.suggestedQueries || [])])]
    .filter(phrase => phrase && phrase.toLowerCase() !== query.toLowerCase()).slice(0, 2)
    .map(label => ({ type: "phrase", label, href: searchPath(label), query: label }));
  return [...products, ...sections, ...phrases];
}

function VoiceSearch({ onText }) {
  const speech = useRef(null);
  const [listening, setListening] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => () => {
    if (speech.current) {
      speech.current.onresult = speech.current.onerror = speech.current.onend = null;
      speech.current.abort();
    }
  }, []);
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!window.isSecureContext || !Recognition) return null;
  function listen() {
    if (listening) { speech.current?.stop(); return; }
    try {
      const recognition = new Recognition();
      recognition.lang = document.documentElement.lang || "en-IN";
      speech.current = recognition;
      recognition.onresult = event => {
        const transcript = event.results[0]?.[0]?.transcript?.trim();
        if (transcript) onText(transcript.slice(0, 120));
      };
      recognition.onerror = () => setMessage("Voice search is unavailable. Type your search.");
      recognition.onend = () => setListening(false);
      setMessage("");
      recognition.start();
      setListening(true);
    } catch {
      setMessage("Voice search is unavailable. Type your search.");
      setListening(false);
    }
  }
  return <><button type="button" onClick={listen} className="gs-alt-action" aria-pressed={listening}
    aria-label={listening ? "Stop listening" : "Search by voice"}>
    <Mic size={18} aria-hidden="true" />
  </button>{message && <span className="gs-voice-message" role="status">{message}</span>}</>;
}

export default function StorefrontSearch({
  value, onChange, onSubmit, onRemember, recent, onClearHistory, onRemoveRecent,
  onOpen, onDismiss, routeKey, placeholder, home,
}) {
  const { products, homeProducts, ensureProducts, loaded, fullCatalogError, fullCatalogLoading, refreshProducts } = useCatalog();
  const navigate = useNavigate();
  const root = useRef(null);
  const input = useRef(null);
  const trigger = useRef(null);
  const list = useRef(null);
  const entryScroll = useRef(null);
  const listId = useId();
  const previousRoute = useRef(routeKey);
  const [open, setOpen] = useState(false);
  const [compact, setCompact] = useState(() => window.matchMedia("(max-width: 1023px)").matches);
  const [active, setActive] = useState(-1);
  const query = value.trim();
  const hintProducts = products.length ? products : homeProducts;
  const hasQuery = open && Boolean(query);
  const index = useMemo(() => hasQuery ? indexForCatalogue(hintProducts) : null, [hasQuery, hintProducts]);
  const localResult = useMemo(() => query && index ? searchCatalogue(index, query, { limit: 4 }) : null, [index, query]);
  // While a shopper continues a word, retain the first few public offers for
  // that prefix. Only exact title-prefix matches without variant selections
  // can supply a temporary price. The complete query still gets its own rank.
  const prefix = hasQuery && !loaded && /^[a-z]{3,}$/i.test(query) ? query.slice(0, 3).toLowerCase() : "";
  const [seed, setSeed] = useState(null);
  const typedPrefix = useRef("");
  useEffect(() => {
    typedPrefix.current = "";
    setSeed(null);
    if (!prefix || query.length !== 3) return;
    typedPrefix.current = prefix;
    const controller = new AbortController();
    getSearchSuggestions(query, controller.signal).then(result => {
      if (!controller.signal.aborted) setSeed({ prefix, result });
    }).catch(() => {
      if (!controller.signal.aborted) setSeed({ prefix, failed: true });
    });
    return () => controller.abort();
  }, [prefix]);
  const prefixResult = prefix && seed?.prefix === prefix ? seed.result : null;
  const [remote, setRemote] = useState(null);
  const [retryAttempt, setRetryAttempt] = useState(0);
  useEffect(() => {
    if (!hasQuery || loaded) { setRemote(null); return; }
    if (typedPrefix.current === query.toLowerCase() && !seed?.failed) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await getSearchSuggestions(query, controller.signal);
        if (!controller.signal.aborted) setRemote({ query, result });
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error.status === 404 || error.status === 405) {
          // Previous API deployments still support the catalogue request.
          setRemote({ query, legacy: true });
          ensureProducts();
        } else {
          setRemote({ query, failed: true });
        }
      }
    }, 80);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [hasQuery, query, loaded, ensureProducts, retryAttempt, seed?.failed]);
  const current = hasQuery && !loaded && remote?.query === query ? remote : null;
  const prefixMatches = prefixResult?.matches.filter(match => match.available && !match.color && !match.size &&
    match.price > 0 && match.product.name.toLowerCase().startsWith(query.toLowerCase()));
  let result = localResult;
  if (current?.result) {
    result = current.result;
  } else if (prefixResult && query.toLowerCase() === prefix) {
    result = prefixResult;
  } else if (!localResult?.matches.length && prefixMatches?.length) {
    result = { ...localResult, matches: prefixMatches };
  }
  const categories = useMemo(() => categorySuggestions(hintProducts), [hintProducts]);
  const [interacted, setInteracted] = useState(false);
  const showHint = !open && !value && categories.length > 0;
  const waiting = hasQuery && !loaded && ((!current && !(prefixResult && query.toLowerCase() === prefix)) || (current?.legacy && fullCatalogLoading));
  const unavailable = (current?.failed || (current?.legacy && fullCatalogError)) && !waiting;
  const [firstPaint, setFirstPaint] = useState(false);
  useEffect(() => {
    if (!open) return;
    let second;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => { setFirstPaint(true); });
    });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); setFirstPaint(false); };
  }, [open]);
  const [brandRows, setBrandRows] = useState(null);
  useEffect(() => {
    if (!open || !firstPaint) return;
    const controller = new AbortController();
    getBrandLogos({signal:controller.signal}).then(rows => {
      if (!controller.signal.aborted) setBrandRows([...rows].sort((a,b) => Number(Boolean(b.logoPath)) - Number(Boolean(a.logoPath))));
    }).catch(() => {});
    return () => controller.abort();
  }, [open, firstPaint]);
  // Prepare the first small photograph as soon as Home has its eight cards.
  // Other thumbnails remain lazy inside the hidden panel until Search opens.
  const showPanel = open || (home && categories.length > 0 && !query);
  const discovery = useMemo(() => {
    if (!showPanel || query) return [];
    const initial = categories;
    const eligible = hintProducts.filter(product => {
      const offer = product.isActive !== false && matchingOffer(product);
      return offer?.available && offer.price > 0;
    });
    const brands = brandRows || [...new Set(eligible.map(product => product.brand).filter(Boolean))].map(name => ({ name, key: brandKey(name) }));
    const choices = (rules, type, group) => rules.flatMap(rule => {
      const preview = eligible.find(rule.matches);
      return preview ? [{ type, group, preview, photo: needPhotos[rule.id], thumbnail: categoryPhoto(preview, preview.category || ""), label: rule.label,
        href: "/shop?" + new URLSearchParams({ [type]: rule.id }) }] : [];
    });
    return [...initial, ...brands.slice(0, 6).map(({name,logoPath}) => ({ type: "brand", group: "Shop by brand", label: name,
        logo: logoPath && brandLogoUrl(logoPath), href: brandFilterPath(name) })),
      ...(firstPaint ? choices(discoveryNeeds, "need", "Shop by need") : []),
      ...recent.map(label => ({ type: "recent", group: "Recent searches", label, query: label, href: searchPath(label) }))];
  }, [showPanel, query, hintProducts, recent, categories, brandRows, firstPaint]);
  const entries = query ? suggestions(query, result) : discovery;
  if (query && !waiting && !unavailable) {
    if (!entries.length) {
      const broader = result?.broaderQuery;
      const relatedCategory = result?.related[0];
      if (broader) {
        entries.push({ type: "broaden", label: 'Search for “' + broader + '” without this filter',
          href: searchPath(broader), query: broader });
      } else if (relatedCategory) {
        entries.push({ type: "broaden", label: "Browse all " + categoryLabel(relatedCategory),
          href: categoryPath(relatedCategory) });
      } else {
        entries.push({ type: "broaden", label: "Browse all products", href: "/shop" });
      }
    }
    entries.push({ type: "all", label: 'See all results for “' + query + '”', query, href: searchPath(query) });
  }

  useLayoutEffect(() => {
    function resume(event) {
      const { query: draft = "", focused, selectionStart, selectionEnd } = event.detail || {};
      onChange(draft);
      if (focused) {
        input.current.focus({ preventScroll: true });
        if (Number.isInteger(selectionStart)) {
          requestAnimationFrame(() => input.current?.setSelectionRange(selectionStart, selectionEnd ?? selectionStart));
        }
      }
    }
    window.addEventListener("gymdrobe:resume-search", resume);
    return () => window.removeEventListener("gymdrobe:resume-search", resume);
  }, [onChange]);

  useLayoutEffect(() => {
    if (!open) return;
    const viewport = window.visualViewport;
    const measure = () => {
      root.current.style.setProperty("--gs-height", (viewport?.height ?? window.innerHeight) + "px");
      root.current.style.setProperty("--gs-top", (viewport?.offsetTop || 0) + "px");
      const bottom = viewport ? viewport.height + viewport.offsetTop : window.innerHeight;
      const small = window.matchMedia("(max-width: 1023px)").matches;
      setCompact(small);
      if (!small) {
        root.current.style.setProperty("--gs-space", Math.max(0, bottom - root.current.getBoundingClientRect().bottom) + "px");
      }
    };
    let frame;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, { passive: true });
    document.documentElement.classList.add("gs-searching");
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule);
      document.documentElement.classList.remove("gs-searching");
    };
  }, [open]);

  useEffect(() => {
    if (previousRoute.current !== routeKey) {
      previousRoute.current = routeKey;
      setOpen(false);
      setActive(-1);
      entryScroll.current = null;
    }
  }, [routeKey]);
  useEffect(() => {
    if (!open) return;
    const outside = event => {
      if (root.current?.contains(event.target)) return;
      setOpen(false);
      setActive(-1);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  function activate() {
    if (!open) {
      prefetchRoute("/shop");
      entryScroll.current = [window.scrollX, window.scrollY];
      setInteracted(true);
      onOpen();
      setActive(-1);
      setOpen(true);
    }
  }

  function dismiss() {
    flushSync(() => setOpen(false));
    setActive(-1);
    input.current.blur();
    trigger.current.focus({ preventScroll: true });
    onDismiss();
    if (entryScroll.current) {
      const [left, top] = entryScroll.current;
      if (window.scrollX !== left || window.scrollY !== top) window.scrollTo({ left, top, behavior: "instant" });
    }
  }

  function saveDraft() {
    // React Router owns the rest of the history entry, including the scroll key.
    try {
      window.history.replaceState({ ...window.history.state, gymdrobeSearchDraft: value }, "");
    } catch {
      // Some browser modes restrict history writes; navigating to the product still works.
    }
  }

  useEffect(() => {
    if (!open) return;
    const hidden = () => { if (document.hidden) saveDraft(); };
    const timer = setTimeout(saveDraft, 160);
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", saveDraft);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", saveDraft);
    };
  }, [open, value]);

  function finish() {
    saveDraft();
    input.current.blur();
    setOpen(false);
    setActive(-1);
  }

  function navigateTo(option) {
    finish();
    if (option.query) onRemember(option.query);
    navigate(option.href);
  }

  function setQuery(next) {
    onChange(next);
    setActive(-1);
    if (list.current) list.current.scrollTop = 0;
  }

  function handleKey(event) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter" && active >= 0 && open && entries[active]) {
      event.preventDefault();
      navigateTo(entries[active]);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      activate();
      if (!entries.length) return;
      const next = event.key === "ArrowDown" ? (active + 1) % entries.length :
        (active < 0 ? entries.length - 1 : (active + entries.length - 1) % entries.length);
      setActive(next);
      const row = document.getElementById(listId + "-" + next);
      if (row && list.current) {
        row.scrollIntoView({ block:"nearest", inline:"nearest", behavior:"instant" });
        const rect = row.getBoundingClientRect();
        const bounds = list.current.getBoundingClientRect();
        if (rect.top < bounds.top) list.current.scrollTop += rect.top - bounds.top;
        else if (rect.bottom > bounds.bottom) list.current.scrollTop += rect.bottom - bounds.bottom;
      }
    }
  }

  const caption = query ? "Search suggestions" : "Search discovery";
  const groups = new Map();
  entries.forEach((option, i) => {
    const key = query ? "suggestions" : option.group;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ option, i });
  });
  const noMatches = query && !waiting && !unavailable && result && !result.matches.length;
  const modal = open && compact;
  return <div ref={root} role={modal ? "dialog" : undefined} aria-modal={modal || undefined}
    aria-label={modal ? "Search GymDrobe" : undefined} className={"gn-search gs-search" + (open ? " gn-search-open" : "")}
    onBlur={event => {
      if (event.relatedTarget && !root.current.contains(event.relatedTarget)) setOpen(false);
    }}
    onKeyDown={event => {
      if (modal && event.key === "Tab" && !event.target.closest("dialog")) {
        const controls = [...root.current.querySelectorAll("button, input, a[href]")].filter(element =>
          element.tabIndex >= 0 && !element.disabled && element.getClientRects().length);
        const first = controls[0], last = controls.at(-1);
        if ((event.shiftKey && event.target === first) || (!event.shiftKey && event.target === last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }
      if (open && event.key === "Escape" && !event.target.closest("dialog")) {
        event.preventDefault();
        event.stopPropagation();
        dismiss();
      }
    }}>
    <div className="gs-input-row">
      {open && <button type="button" className="gs-cancel" aria-label="Back" onMouseDown={event => event.preventDefault()} onClick={dismiss}><ArrowLeft size={22}/></button>}
      <form className="gn-form" action="/shop" role="search"
        onClick={event => {
          if (event.target === event.currentTarget) input.current.focus({ preventScroll: true });
        }} onSubmit={event => {
        event.preventDefault();
        if (!query) { input.current.focus(); return; }
        finish();
        onSubmit(query);
      }}>
        <button type="button" ref={trigger} tabIndex={open ? -1 : 0} className="gn-icon-button gs-focus" aria-label="Focus search"
          onClick={() => { input.current.focus({ preventScroll: true }); activate(); }}>
          <Search size={20} strokeWidth={1.7} aria-hidden="true" />
        </button>
        <input ref={input} data-storefront-search="" name="search" type="search" role="combobox"
          aria-label="Search products" aria-autocomplete="list" aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open && entries[active] ? listId + "-" + active : undefined}
          placeholder={showHint ? "" : placeholder} autoComplete="off" autoCapitalize="none" spellCheck={false}
          enterKeyHint="search" maxLength={120} value={value}
          onClick={activate} onFocus={activate} onChange={event => { activate(); setQuery(event.target.value); }} onKeyDown={handleKey} />
        {open && <VoiceSearch onText={next => {setQuery(next); input.current.focus({preventScroll:true});}} />}
        {showHint && <IdleHint categories={categories} rotate={!interacted} />}
        {value && <button type="button" className="gn-icon-button" aria-label="Clear search"
          onMouseDown={event => event.preventDefault()}
          onClick={() => { setQuery(""); input.current.focus({ preventScroll: true }); activate(); }}>
          <X size={17} aria-hidden="true" />
        </button>}
      </form>
    </div>
    {showPanel && <div hidden={!open} className="gn-results gs-results">
      <div className="gs-scroll" ref={list}>
        {waiting && !(query ? result?.matches.length : categories.length || recent.length) && <p className="gs-message" role="status">Loading products…</p>}
        {unavailable && <div className="gs-message" role="status">Couldn’t load products.
          <button type="button" onClick={() => { if (current?.failed) { setRemote(null); setRetryAttempt(value => value + 1); } else refreshProducts(); }}>Retry</button>
        </div>}
        {noMatches && <p className="gs-message">No products match “{query}”.</p>}
        {!waiting && !unavailable && !query && !entries.length && <p className="gs-message">No products available yet.</p>}
        <ul id={listId} className={query ? undefined : "gs-discovery-grid"} role="listbox" aria-label={caption}>
          {[...groups].map(([group, rows]) => <li role="presentation" key={group}>
            {!query && <div className="gs-group-title">{group}{group === "Shop by brand" &&
              <Link to="/brands" onMouseDown={event => event.preventDefault()} onClick={finish}>View all <ArrowRight size={16} aria-hidden/></Link>}{group === "Recent searches" && <button type="button" onClick={onClearHistory}>Clear all</button>}</div>}
            <ul role="group" aria-label={group} className={query ? "gs-suggestions" : "gs-strip gs-strip-" + rows[0].option.type + (rows.length > 4 ? " gs-many" : "")}>
            {rows.map(({option,i}) =>
            <li key={option.type + option.href} role="presentation" className={!query ? "gs-discovery-" + option.type : undefined}>
            <Link role="option" aria-selected={i === active} id={listId + "-" + i} tabIndex={-1}
              className={"gn-option gs-" + option.type} to={option.href}
              onMouseDown={event => event.preventDefault()}
              onPointerMove={event => { if (event.pointerType === "mouse") setActive(i); }}
              onClick={event => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                finish();
                if (option.query) onRemember(option.query);
              }}>
              {option.type === "brand" && !query ? <BrandPill name={option.label} logo={option.logo}/> : option.photo && !query ? <span className="gs-discovery-photo"><img src={option.photo} alt="" width="130" height="162" loading="lazy" fetchPriority="low" /></span> : option.thumbnail && !query ? <span className="gs-discovery-photo"><img {...option.thumbnail} width="76" height="76" alt="" decoding="async" loading={i === 0 ? "eager" : "lazy"} fetchPriority={i === 0 ? "high" : "auto"} /></span> : option.preview && !query ? <span className="gs-discovery-photo">
                <ProductImage product={option.preview} decorative sizes="110px" />
              </span> : option.product ? <span className="gs-thumbnail">
                <ProductImage product={option.color ? { ...option.product, selectedColor: option.color } : option.product} decorative eager sizes="48px" />
              </span> : option.type === "recent" ? <Clock3 size={17} /> :
                option.type === "category" || option.type === "brand" ? <Tag size={17} /> : <Search size={17} />}
              <span className={"gs-copy" + (option.type === "brand" && !query ? " gn-sr" : "")} aria-hidden={option.type === "brand" && !query || undefined}>
                <strong>{option.label}</strong>
                {option.product && <small><BrandPrice product={option.product} size={option.size} color={option.color} price={option.price}>{option.price == null ? "Price unavailable" : "₹" + option.price.toLocaleString("en-IN")}</BrandPrice>
                  {option.product.gender && <span className="gs-variant"> · {option.product.gender}</span>}
                  {!option.available && !option.product.catalogueOnly ? " · " + unavailableSelection(option.product, option.size, option.color) : ""}</small>}
              </span>
              {option.type === "brand" || ((query || recent.length > 0) && option.type === "category") ?
                <span className="gs-option-kind">{option.type === "brand" ? "Brand" : "Category"}</span> : null}
              {option.type !== "recent" && (option.type === "all" ? <ArrowRight size={18} /> : <ChevronRight size={16} />)}
            </Link>
            {option.type === "recent" && <button type="button" className="gs-remove"
              aria-label={"Remove " + option.label} onMouseDown={event => event.preventDefault()}
              onClick={() => { onRemoveRecent(option.label); setActive(-1); input.current.focus({ preventScroll: true }); }}>
              <X size={16} aria-hidden="true" />
            </button>}
          </li>)}
            </ul></li>)}
        </ul>
        {open && !query && <PhotoSearchButton restoreCamera />}
      </div>
    </div>}
    <span className="gn-sr" role="status" aria-live="polite">{open && query && !waiting && !unavailable
      ? (result?.matches.length || 0) + " product suggestions" : ""}</span>
  </div>;
}
