import { readFileSync } from "node:fs";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { STOREFRONT_COLLECTIONS } from "./src/utils/storefrontCollections.js";

// A direct navigation can fetch its route chunk while the main app starts.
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
          const page = chunk.facadeModuleId?.match(/\/src\/pages\/(Shop|ProductPage)\.jsx$/)?.[1];
          if (!page) continue;
          const modules = [chunk.fileName, ...chunk.imports].filter(file =>
            !html.includes('"/' + file + '"'));
          const styles = modules.flatMap(file => [...(bundle[file]?.viteMetadata?.importedCss || [])]);
          pages[page] = [...new Set([...modules, ...styles])];
        }
        return [{ tag: "script", injectTo: "head-prepend", children: `(() => {
          const path = location.pathname.replace(/\\/+$/, "");
          const page = path === "/shop" ? "Shop" : path.startsWith("/product/") ? "ProductPage" : "";
          for (const file of ${JSON.stringify(pages)}[page] || []) {
            const link = document.createElement("link");
            link.rel = file.endsWith(".css") ? "preload" : "modulepreload";
            if (link.rel === "preload") link.as = "style";
            link.crossOrigin = "anonymous";
            link.href = "/" + file;
            document.head.append(link);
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
    transformIndexHtml(html) {
      if (["ios", "android"].includes(mode) || api?.protocol !== "https:" ||
          api.username || api.password || api.search || api.hash || !/\/api\/?$/.test(api.pathname)) return;
      const paths = ["/", "/shop", ...Object.keys(STOREFRONT_COLLECTIONS)];
      const url = api.href.replace(/\/+$/, "") + "/products";
      const startup = `<script>(() => {
          const path = location.pathname.replace(/\\/+$/, "") || "/";
          if (!${JSON.stringify(paths)}.includes(path)) return;
          const url = ${JSON.stringify(url)} + (path === "/" ? "?view=page&limit=8" : "");
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 60000);
          const response = fetch(url, {
            headers: { Accept: "application/json" },
            credentials: "omit",
            cache: "no-store",
            signal: controller.signal
          }).finally(() => clearTimeout(timer));
          response.catch(() => {});
          window.__gymdrobeCatalogueRequest = { url, response, controller };
        })();</script>`;
      const tags = [];
      if (api.origin !== site?.origin) {
        tags.unshift({ tag: "link", attrs: { rel: "preconnect", href: api.origin, crossorigin: true }, injectTo: "head-prepend" });
      }
      // Start before the main stylesheet blocks the parser. On Home the lead
      // image must already be queued before the catalogue competes for bandwidth.
      return { html: html.replace("<!-- public-catalogue-startup -->", () => startup), tags };
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), {
    name: "web-opening-wordmark",
    transformIndexHtml: {
      order: "post",
      handler(html) {
        if (["ios", "android"].includes(mode)) return html;
        const logo = readFileSync(new URL("./public/brand/gymdrobe-wordmark-cream.webp", import.meta.url));
        // Parse the static entrance before WebKit encounters module startup resources.
        const resources = [];
        html = html.replace(/<script type="module"[^>]* src="[^"]+"[^>]*><\/script>|<link rel="modulepreload"[^>]+>/g, tag => {
          resources.push(tag);
          return "";
        }).replace("</body>", resources.join("\n") + "\n</body>");
        return html.replace('src="/brand/gymdrobe-wordmark-cream.png"', 'src="data:image/webp;base64,' + logo.toString("base64") + '"')
          .replace(/<link rel="stylesheet" crossorigin href="([^"]+)">/g, (tag, href) => {
            // On the homepage the inline opening and shell can paint while the main CSS downloads.
            return `<script>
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
