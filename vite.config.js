import { readFileSync } from "node:fs";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { STOREFRONT_COLLECTIONS } from "./src/utils/storefrontCollections.js";

import { publicProductRoute } from "./src/utils/publicProductRoute.js";

function directShoppingRoutes(mode) {
  return {
    name: "preload-direct-shopping-route",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html, { bundle }) {
        if (!bundle || ["ios", "android"].includes(mode)) return;
        const pages = {};
        for (const chunk of Object.values(bundle)) {
          const page = chunk.facadeModuleId?.match(/\/src\/(?:pages\/(Shop|ProductPage)|components\/(HomeProductSections))\.jsx$/);
          if (!page) continue;
          const modules = [chunk.fileName, ...chunk.imports].filter(file =>
            !html.includes('"/' + file + '"'));
          const styles = modules.flatMap(file => [...(bundle[file]?.viteMetadata?.importedCss || [])]);
          pages[page[1] || page[2]] = { entry: chunk.fileName, assets: [...new Set([...modules, ...styles])] };
        }
        return [{ tag: "script", injectTo: "head-prepend", children: `(() => {
          if (window.__GYMDROBE_NAVIGATION_ONLY__ === true) return;
          const path = location.pathname.replace(/\\/+$/, "");
          const page = path === "" ? "HomeProductSections" : (path === "/shop" || path.startsWith("/collections/")) ? "Shop" : path.startsWith("/product/") ? "ProductPage" : "";
          const routes = ${JSON.stringify(pages)};
          const route = routes[page];
          if (!route) return;
          for (const file of route.assets) {
            const link = document.createElement("link");
            link.rel = file.endsWith(".css") ? "stylesheet" : "modulepreload";
            link.crossOrigin = "anonymous";
            link.href = "/" + file;
            document.head.append(link);
          }
          // The department tiles share Shop's code and CSS. Vite waits for the
          // stylesheet on navigation, so warm it without applying it to Home.
          const network = navigator.connection;
          if (page === "HomeProductSections" && !network?.saveData && !/(^|-)2g$/.test(network?.effectiveType || "")) {
            for (const file of routes.Shop?.assets || []) {
              const css = file.endsWith(".css");
              if ((!css && !file.endsWith(".js")) || route.assets.includes(file)) continue;
              const link = document.createElement("link");
              link.rel = css ? "preload" : "modulepreload";
              if (css) link.as = "style";
              link.fetchPriority = "low";
              link.crossOrigin = "anonymous";
              link.href = "/" + file;
              document.head.append(link);
            }
          }
          // A route can import the main bundle. Start its download above, but
          // evaluate it only after the parser has created the React mount point.
          const load = () => import("/" + route.entry).then(module => {
            window.__gymdrobePage = { page, component: module.default };
          }).catch(() => {});
          if (document.readyState === "loading") {
            document.addEventListener("readystatechange", load, { once: true });
          } else {
            load();
          }
        })();` }];
      },
    },
  };
}

function publicCatalogueStartup(env, mode) {
  const api = URL.parse(env.VITE_API_URL || "");
  const site = URL.parse(env.VITE_SITE_URL || "");
  return {
    name: "public-catalogue-startup",
    apply: "build",
    transformIndexHtml() {
      if (["ios", "android"].includes(mode) || !api || (api.protocol !== "https:" && !(api.protocol === "http:" && ["localhost", "127.0.0.1"].includes(api.hostname))) ||
          api.username || api.password || api.search || api.hash || !/\/api\/?$/.test(api.pathname)) return;
      const categories = Object.fromEntries(Object.entries(STOREFRONT_COLLECTIONS).map(([path, { category }]) => [path, { category }]));
      const tags = [{
        tag: "script",
        injectTo: "head-prepend",
        children: `(() => {
          if (window.__GYMDROBE_NAVIGATION_ONLY__ === true) return;
          const path = (${publicProductRoute.toString()})(location.pathname, location.search, ${JSON.stringify(categories)});
          if (!path) return;
          const url = ${JSON.stringify(api.href.replace(/\/+$/, ""))} + path;
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 60000);
          const response = fetch(url, {
            headers: { Accept: "application/json" },
            credentials: "omit",
            cache: "no-store",
            signal: controller.signal
          }).finally(() => clearTimeout(timer));
          response.catch(() => {});
          const early = { path, url, response, controller };
          window.__gymdrobeCatalogueRequest = early;
          // Share a single parse with React, including the full search index.
          // Keep non-2xx bodies available to the normal API error handler.
          early.body = response.then(async reply => {
            const data = await reply.json();
            if (!reply.ok || data?.success !== true) return data;
            early.receivedAt = Date.now();
            early.data = data;
            try {
              // Match the two eager cards of a plain Shop visit. Filters, saved
              // colours and responsive galleries choose images in React instead.
              if (location.search || location.hash || history.state?.gymdrobeCardColors) return data;
              const items = location.pathname === "/shop" && Array.isArray(data.products)
                ? data.products.slice(0, 2)
                : location.pathname.startsWith("/product/") ? [data.product] : [];
              const photos = new Set();
              for (const item of items) {
                const src = item?.image || item?.images?.[0];
                if (item?.isActive !== false && !Object.keys(item?.colorImages || {}).length &&
                    !Object.keys(item?.colorGalleries || {}).length && typeof src === "string" &&
                    /^\\/(assets|media|images)\\/[a-z0-9_/-]+\\.(webp|avif|jpe?g|png)$/i.test(src)) photos.add(src);
              }
              for (const src of photos) {
                const link = document.createElement("link");
                link.rel = "preload";
                link.as = "image";
                link.fetchPriority = "high";
                link.href = src;
                document.head.append(link);
              }
            } catch { /* A hint must never interfere with catalogue loading. */ }
            return data;
          }).catch(() => null);
        })();`,
      }];
      if (api.origin !== site?.origin) {
        tags.unshift({ tag: "link", attrs: { rel: "preconnect", href: api.origin, crossorigin: true }, injectTo: "head-prepend" });
      }
      return tags;
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), {
    name: "web-opening-poster",
    transformIndexHtml: {
      order: "post",
      handler(html) {
        if (["ios", "android"].includes(mode)) return html;
        const poster = readFileSync(new URL("./public/media/campaign/gymdrobe-opening-v1.webp", import.meta.url));
        // Parse the static entrance before WebKit encounters module startup resources.
        const resources = [];
        html = html.replace(/<script type="module"[^>]* src="[^"]+"[^>]*><\/script>|<link rel="modulepreload"[^>]+>/g, tag => {
          resources.push(tag);
          return "";
        }).replace("</body>", resources.join("\n") + "\n</body>");
        return html.replace('src="/media/campaign/gymdrobe-opening-v1.webp"', 'src="data:image/webp;base64,' + poster.toString("base64") + '"')
          .replace(/<link rel="stylesheet" crossorigin href="([^"]+)">/g, (tag, href) => {
            // On the homepage the inline opening and shell can paint while the main CSS downloads.
            return `<script data-home-styles>
              if (document.documentElement.hasAttribute("data-home-boot")) {
                const root = document.documentElement;
                root.dataset.stylePending = String(Number(root.dataset.stylePending || 0) + 1);
                const link = document.createElement("link");
                link.rel = "stylesheet";
                link.media = "print";
                link.crossOrigin = "anonymous";
                link.href = ${JSON.stringify(href)};
                link.onload = link.onerror = event => {
                  link.onload = link.onerror = null;
                  let usable = event.type === "load";
                  if (!usable) {
                    // A blocked font @import can signal an error even when the
                    // same-origin storefront rules are available.
                    try { usable = Boolean(link.sheet?.cssRules.length); } catch {}
                  }
                  if (usable) link.media = "all";
                  else root.dataset.homeStyleError = "";
                  const remaining = Number(root.dataset.stylePending) - 1;
                  if (remaining) root.dataset.stylePending = String(remaining);
                  else delete root.dataset.stylePending;
                };
                document.head.append(link);
              } else {
                document.write(${JSON.stringify(tag)});
              }
            </script><noscript>${tag}</noscript>`;
          });
      },
    },
  }, directShoppingRoutes(mode), publicCatalogueStartup(loadEnv(mode, process.cwd()), mode)],
  // Group the modules every shopping route already requests. Otherwise
  // each small shared helper is a separate request on a cold mobile visit.
  // Keep page and native-only modules lazy.
  build: ["ios", "android"].includes(mode) ? {} : {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "react-runtime", test: /[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/, priority: 10 },
            { name: "storefront", test: /[\\/]src[\\/]main\.js$/ },
          ],
        },
      },
    },
  },
  server: {
    allowedHosts: ["terminal.local"],
    port: 5173,
    strictPort: true,
    proxy: {
      "/api/virtual-try-on": {
        target: "http://127.0.0.1:3001",
        changeOrigin: false,
      },
      "/api/try-on": {
        target: "http://127.0.0.1:3001",
        changeOrigin: false,
      },
    },
  },
}));
