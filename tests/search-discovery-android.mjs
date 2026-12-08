import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { serve } from "./shoppable-server.mjs";

const port = 4268;
const origin = "http://127.0.0.1:" + port;
const output = "test-results/discovery-android";
const adb = (...args) => execFileSync("adb", args, { encoding:"utf8", timeout:20000 }).trim();
assert.equal(adb("shell","getprop","ro.kernel.qemu"), "1", "A disposable emulator is required");
const pkg = "com.android.chrome";
assert.match(adb("shell","pm","path",pkg), /^package:/);
const server = await serve(port, "dist");
let browser;
try {
  await mkdir(output, { recursive:true });
  adb("shell","am","set-debug-app","--persistent",pkg);
  adb("shell","echo 'chrome --no-first-run --disable-fre --disable-default-browser-promo' > /data/local/tmp/chrome-command-line");
  adb("reverse","tcp:"+port,"tcp:"+port);
  adb("forward","tcp:9244","localabstract:chrome_devtools_remote");
  adb("shell","am","start","-a","android.intent.action.VIEW","-d",origin+"/robots.txt","-p",pkg);
  for (let attempt = 0; attempt < 30 && !browser; attempt++) {
    try { browser = await chromium.connectOverCDP("http://127.0.0.1:9244", { timeout:2000 }); }
    catch (error) { if (attempt === 29) throw error; await delay(500); }
  }
  const context = browser.contexts()[0];
  const page = context.pages()[0] || await context.newPage();
  const cdp = await context.newCDPSession(page);
  async function tap(locator) {
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    assert.ok(box);
    await cdp.send("Input.dispatchTouchEvent", {type:"touchStart", touchPoints:[{x:box.x+box.width/2,y:box.y+box.height/2}]});
    await cdp.send("Input.dispatchTouchEvent", {type:"touchEnd", touchPoints:[]});
  }
  await page.goto(origin);
  await tap(page.locator("[data-storefront-search]").first());
  const brand = page.getByRole("option", { name:"GymDrobe", exact:true });
  await brand.locator("img").evaluate(image => image.decode());
  await page.screenshot({path:output+"/search.png"});
  await tap(brand);
  await page.waitForURL(url => url.searchParams.get("brand") === "GymDrobe");
  const card = page.locator(".shop-results .gm-product-card").first();
  assert.match(await card.locator(".gm-product-price strong").innerText(), /₹/);
  const title = await card.locator("h3").innerText();
  await tap(card.locator("a.gm-product-image"));
  await page.getByRole("heading",{level:1,name:title,exact:true}).waitFor();
  await page.goBack();
  await card.waitFor();
  assert.equal(new URL(page.url()).searchParams.get("brand"), "GymDrobe");
  console.log("PASS Android Chrome", browser.version(), "stocked brand, product and Back");
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
