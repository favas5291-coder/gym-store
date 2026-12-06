import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { answer } from "../tests/shoppable-server.mjs";

const root = process.argv[2] ? path.resolve(process.argv[2]) : null;
const results = [];
const driver = await fs.readFile(".qa-viewer/probe.js");
if (root) {
  for (const file of ["index.html", "product/6ad2351ed8f991271e3d1a8b"]) {
    const name = path.join(root, file);
    const html = await fs.readFile(name, "utf8");
    await fs.writeFile(name, html.replace("</body>", '<script defer src="/__viewer_probe.js"></script></body>'));
  }
}

async function handle(req, res) {
  const pathname = new URL(req.url, "http://localhost").pathname;
  if (pathname === "/__viewer_state") {
    if (req.method === "POST") {
      let body = "";
      for await (const chunk of req) body += chunk;
      results.push(JSON.parse(body));
      await fs.writeFile("evidence/viewer-events.json", JSON.stringify(results, null, 2));
    }
    res.writeHead(200, {"Content-Type": "application/json", "Cache-Control": "no-store"});
    res.end(JSON.stringify(results));
  } else if (pathname === "/__viewer_probe.js") {
    res.writeHead(200, {"Content-Type": "application/javascript"});
    res.end(driver);
  } else {
    await answer(req, res, root);
  }
}
http.createServer((req, res) => handle(req, res).catch(error => {
  console.error(req.method, req.url, String(error));
  if (!res.headersSent) res.writeHead(500);
  res.end();
})).listen(4476, "127.0.0.1");
