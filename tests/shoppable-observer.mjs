// Runs inside the document from navigation start. Decode only images the app has already loaded.
export function observeStorefront({ catalogue, route, target }) {
  const metrics = (window.shoppingAudit = {
    route,
    target,
    start: 0,
    cards: [],
    dom: [],
    ready: null,
    viewer: null,
    lcp: null,
    cls: null,
    inputs: [],
    suggestion: null,
    approach: null,
    submit: null,
    scanning: true,
  });
  const types = PerformanceObserver.supportedEntryTypes;
  if (types.includes("largest-contentful-paint"))
    new PerformanceObserver((list) => {
      metrics.lcp = list.getEntries().at(-1).startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
  if (types.includes("layout-shift")) {
    metrics.cls = 0;
    metrics.layoutShifts = [];
    let start = 0,
      last = 0,
      value = 0;
    new PerformanceObserver((list) => {
      for (const shift of list.getEntries()) {
        if (shift.hadRecentInput) continue;
        metrics.layoutShifts.push({
          at: Math.round(shift.startTime),
          value: shift.value,
          sources: shift.sources.map(({ node, previousRect, currentRect }) => ({
            element: node?.nodeName, className: node?.parentElement?.className,
            from: previousRect.y, to: currentRect.y,
          })),
        });
        if (shift.startTime - last > 1000 || shift.startTime - start > 5000) {
          start = shift.startTime;
          value = 0;
        }
        last = shift.startTime;
        value += shift.value;
        metrics.cls = Math.max(metrics.cls, value);
      }
    }).observe({ type: "layout-shift", buffered: true });
  }
  const decoded = new WeakMap();
  function imageReady(img) {
    if (!img?.complete || img.naturalWidth < 8 || img.naturalHeight < 8)
      return false;
    const src = img.currentSrc || img.src;
    if (!src || /(^data:|placeholder|fallback|no-image)/i.test(src))
      return false;
    const existing = decoded.get(img);
    if (existing?.src === src) return existing.ok;
    const entry = { src, ok: false };
    decoded.set(img, entry);
    img
      .decode()
      .then(() => {
        entry.ok = true;
        entry.decodedAt = performance.now();
      })
      .catch(() => {});
    return false;
  }
  function visible(node) {
    if (!node) return false;
    if (
      node.checkVisibility &&
      !node.checkVisibility({ visibilityProperty: true, opacityProperty: true })
    )
      return false;
    if (getComputedStyle(node).visibility === "hidden") return false;
    const box = node.getBoundingClientRect();
    return (
      box.width > 0 &&
      box.height > 0 &&
      box.bottom > 0 &&
      box.top < innerHeight &&
      box.right > 0 &&
      box.left < innerWidth
    );
  }
  function canHit(link, image) {
    if (!visible(image)) return false;
    const r = image.getBoundingClientRect();
    const x = (Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2;
    const y = (Math.max(0, r.top) + Math.min(innerHeight, r.bottom)) / 2;
    return link.contains(document.elementFromPoint(x, y));
  }
  function price(node) {
    const token = node?.textContent?.match(/₹\s*([\d,.]+)/)?.[1];
    return token ? Number(token.replaceAll(",", "")) : null;
  }
  function assetPath(url) {
    // Adidas places rendition parameters in a path segment. The remaining
    // path includes both the immutable asset identifier and the colourway.
    if (url.origin === "https://assets.adidas.com") {
      return url.pathname.replace(/^\/images\/(?:w|h)_\d+,f_auto,q_auto,fl_lossy(?:,c_fill,g_auto)?\//, "/images/");
    }
    return url.pathname;
  }

  function catalogueImage(src, facts) {
    const file = new URL(src, location.href);
    return (
      facts.photos.some((candidate) => {
        const source = new URL(candidate, location.href);
        if (assetPath(file) !== assetPath(source) || file.origin !== source.origin)
          return false;
        // Some image CDNs put the entire source identity in ?url=. Preserve
        // identity/version fields while allowing responsive derivative dimensions.
        return ["url", "v", "id"].every(
          (key) =>
            !source.searchParams.has(key) ||
            file.searchParams.get(key) === source.searchParams.get(key),
        );
      }) ||
      facts.local.some((allowed) =>
        allowed.endsWith("-")
          ? file.pathname.startsWith(allowed)
          : file.pathname === allowed,
      )
    );
  }
  function scanCards(now) {
    if (route === "department" && !location.search.includes("gender=Men"))
      return;
    if (route === "home" && metrics.approach === null) return;
    const root =
      route === "home" ? document.getElementById("featured") : document;
    const first = root?.querySelectorAll(".gm-product-card");
    if (!first?.length) return;
    for (let i = 0; i < Math.min(2, first.length); i++) {
      if (metrics.cards[i]) continue;
      const card = first[i],
        link = card.querySelector("a.gm-product-image");
      const name = card.querySelector("h3"),
        money = card.querySelector(".gm-product-price strong");
      const image = link?.querySelector("img:not(.alternate-photo)");
      if (!link || !image) continue;
      const id = new URL(link.href).pathname.split("/").at(-1),
        facts = catalogue[id];
      if (!metrics.dom[i])
        metrics.dom[i] = {
          at: now,
          id,
          requestedSrc: image.currentSrc || image.src,
        };
      if (
        !facts ||
        name?.textContent.trim() !== facts.name ||
        price(money) !== facts.price
      )
        continue;
      if (!imageReady(image) || !catalogueImage(image.currentSrc, facts))
        continue;
      if (!visible(name) || !visible(money) || !canHit(link, image)) continue;
      const r = image.getBoundingClientRect();
      performance.mark("shoppable-card-" + (i + 1));
      metrics.cards[i] = {
        at: now,
        id,
        name: facts.name,
        price: facts.price,
        href: link.getAttribute("href"),
        src: image.currentSrc,
        decodedAt: decoded.get(image).decodedAt,
        width: r.width,
        height: r.height,
        naturalWidth: image.naturalWidth,
        naturalHeight: image.naturalHeight,
      };
    }
  }
  function scan() {
    const now = performance.now();
    if (["home", "shop", "filter", "department", "search"].includes(route))
      scanCards(now);
    if (route === "product" && !metrics.ready) {
      const photo = document.querySelector(".main-photo img"),
        title = document.querySelector(".product-info h1");
      if (
        imageReady(photo) &&
        title?.textContent.trim() === target.name &&
        price(document.querySelector(".detail-price strong")) ===
          target.price &&
        catalogueImage(photo.currentSrc, catalogue[target.id])
      ) {
        metrics.ready = {
          at: now,
          src: photo.currentSrc,
          name: target.name,
          price: target.price,
        };
      }
    }
    if (route === "typing" && metrics.submit !== null && !metrics.suggestion) {
      for (const option of document.querySelectorAll(".gs-product")) {
        if (
          new URL(option.href).pathname.endsWith("/" + metrics.target.id) &&
          price(option) === metrics.target.price &&
          visible(option)
        ) {
          metrics.suggestion = {
            at: now,
            name: metrics.target.name,
            price: metrics.target.price,
          };
          break;
        }
      }
    }
    if (
      route === "product" &&
      metrics.viewerTap != null &&
      !metrics.viewerPhoto
    ) {
      const dialog = document.querySelector("dialog[open], [role=dialog]");
      if (visible(dialog)) {
        const photo = dialog.querySelector("img");
        if (!metrics.viewer) metrics.viewer = { at: now, hasImage: !!photo };
        if (
          imageReady(photo) &&
          visible(photo) &&
          catalogueImage(photo.currentSrc, catalogue[target.id])
        ) {
          metrics.viewerPhoto = { at: now, src: photo.currentSrc };
        }
      }
    }
    if (metrics.scanning) requestAnimationFrame(scan);
  }
  document.addEventListener(
    "click",
    (event) => {
      if (event.target.closest(".department-tile") && route === "department")
        metrics.start = performance.now();
      if (event.target.closest(".main-photo") && route === "product")
        metrics.viewerTap = performance.now();
    },
    true,
  );
  let lastKey = null;
  if (route === "typing")
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.target.matches("[data-storefront-search]")) {
          const start =
            event.timeStamp > performance.timeOrigin
              ? event.timeStamp - performance.timeOrigin
              : event.timeStamp;
          lastKey = { start, dispatch: performance.now(), key: event.key };
        }
      },
      true,
    );
  if (route === "typing")
    document.addEventListener(
      "input",
      (event) => {
        if (!event.target.matches("[data-storefront-search]")) return;
        const term = event.target.value,
          at = performance.now();
        if (term === metrics.target.query) metrics.submit = at;
        const key = lastKey;
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const painted = performance.now();
            metrics.inputs.push({
              term,
              ms: painted - (key?.start ?? at),
              inputToPaint: painted - at,
              queue: key ? key.dispatch - key.start : null,
            });
          }),
        );
      },
      true,
    );
  requestAnimationFrame(scan);
}
