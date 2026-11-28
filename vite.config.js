import { readFileSync } from "node:fs";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { STOREFRONT_COLLECTIONS } from "./src/utils/storefrontCollections.js";

function publicCatalogueStartup(env, mode) {
  const api = URL.parse(env.VITE_API_URL || "");
  const site = URL.parse(env.VITE_SITE_URL || "");
  return {
    name: "public-catalogue-startup",
    apply: "build",
    transformIndexHtml() {
      if (["ios", "android"].includes(mode) || api?.protocol !== "https:" ||
          api.username || api.password || api.search || api.hash || !/\/api\/?$/.test(api.pathname)) return;
      const paths = ["/", "/shop", ...Object.keys(STOREFRONT_COLLECTIONS)];
      const url = api.href.replace(/\/+$/, "") + "/products";
      const tags = [{
        tag: "script",
        injectTo: "head",
        children: `(() => {
          const path = location.pathname.replace(/\\/+$/, "") || "/";
          if (!${JSON.stringify(paths)}.includes(path)) return;
          const url = ${JSON.stringify(url)};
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
    name: "wardrobe-first-paint",
    transformIndexHtml: {
      order: "post",
      handler(html) {
        const readSource = path => readFileSync(new URL(path, import.meta.url), "utf8");
        html = html
          .replace("<!-- wardrobe-first-paint-door -->", () => readSource("./src/components/wardrobe-door.html"))
          .replace("/* wardrobe-first-paint-css */", () => readSource("./src/styles/wardrobe.css"));
        if (["ios", "android"].includes(mode)) return html;
        // Parse the working homepage shell before starting the application.
        const resources = [];
        html = html.replace(/<script type="module"[^>]* src="[^"]+"[^>]*><\/script>|<link rel="modulepreload"[^>]+>/g, tag => {
          resources.push(tag);
          return "";
        }).replace("</body>", resources.join("\n") + "\n</body>");
        return html.replace(/<link rel="stylesheet" crossorigin href="([^"]+)">/g, (tag, href) => {
            // On the homepage the wardrobe and collection links can paint while the main CSS downloads.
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
  }, publicCatalogueStartup(loadEnv(mode, process.cwd()), mode)],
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
