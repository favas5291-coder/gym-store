import assert from "node:assert/strict";
import { once } from "node:events";
import { chromium } from "playwright";
import { serve } from "./shoppable-server.mjs";

const server = await serve(0, "dist");
const scheme = process.env.SHOPPABLE_TLS_KEY ? "https" : "http";
const url = `${scheme}://127.0.0.1:${server.address().port}/?stream-head`;
let browser;
try {
  browser = await chromium.launch({executablePath: process.env.CHROME_PATH});
  const page = await browser.newPage({viewport: {width: 1440, height: 960}, ignoreHTTPSErrors: true});
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  for (const cache of ["cold", "warm"]) {
    await page.goto(url, {waitUntil: "domcontentloaded"});
    await page.locator(".cinematic-home .department-tile").first().waitFor();
    assert.deepEqual(errors, []);
    console.log("PASS", cache, "Home mounted with a delayed HTML body");
    await page.goto("about:blank");
  }
} finally {
  await browser?.close();
  const closed = once(server, "close");
  server.close();
  server.closeAllConnections();
  await closed;
}
