import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { mockStorefront, startStorefrontFixture } from "./storefront-fixture.mjs";

const port = Number(process.env.VIEWER_TEST_PORT || 4496);
process.env.VITE_API_URL = `http://127.0.0.1:${port}/api`;
const fixture = await startStorefrontFixture(port);
const sources = [1, 2, 3].map(index =>
  `https://cdn.shopify.com/s/files/1/1234/files/gallery-test-${index}.jpg?width=900`);
const first = fixture.products[0];
const product = {...first, images: sources, colorImages: first.colorImages.map(group => ({...group, images: sources}))};

async function touchGesture(session, type, points) {
  await session.send("Input.dispatchTouchEvent", {type, touchPoints: points.map(([id, x, y]) => ({id, x, y}))});
}

async function check(engine, executablePath, width) {
  const browser = await engine.launch({executablePath});
  try {
    const mobile = width < 700;
    const c = await browser.newContext({viewport: {width, height: 844}, isMobile: mobile, hasTouch: mobile});
    await mockStorefront(c, [product, ...fixture.products.slice(1)]);
    const requests = [];
    await c.route("https://cdn.shopify.com/**", async route => {
      requests.push(route.request().url());
      await route.fulfill({contentType: "image/webp", path: "public/editorial/flat-lay-480.webp"});
    });
    const p = await c.newPage();
    const route = `${fixture.url}/product/${first.id}?colour=White&size=M&photo=2`;
    await p.goto(route);
    const main = p.locator("button.main-photo");
    const photo = main.locator("img").first();
    await photo.evaluate(img => img.decode());
    await main.scrollIntoViewIfNeeded();
    const startY = await p.evaluate(() => scrollY);
    const src = await photo.evaluate(img => img.currentSrc);
    if (mobile) {
      await main.evaluate(button => button.addEventListener("click", e => e.stopImmediatePropagation(),
        {capture: true, once: true}));
      await main.tap();
    } else {
      await main.click();
    }
    const dialog = p.getByRole("dialog");
    const stage = dialog.locator(".gd-viewer-stage");
    const visible = stage.locator("img");
    await visible.evaluate(img => img.decode());
    const box = await dialog.boundingBox();
    assert.deepEqual([box.x, box.y, box.width, box.height].map(Math.round), [0, 0, width, 844]);
    assert.equal(await visible.getAttribute("src"), src, "immediately reuse the decoded detail image");
    assert.equal(await dialog.getByRole("status").innerText(), "Photo 2 of 3");
    const openedCount = requests.length;
    async function checkSharpImage() {
      await p.waitForFunction(base => {
        const url = new URL(document.querySelector(".gd-viewer-stage img").src);
        return url.pathname === new URL(base).pathname && (!url.searchParams.has("width") || Number(url.searchParams.get("width")) > 900);
      }, src);
      assert.ok(requests.slice(openedCount).some(value => {
        const url = new URL(value);
        return url.pathname === new URL(src).pathname && (!url.searchParams.has("width") || Number(url.searchParams.get("width")) > 900);
      }), "only zoom asks for the high-resolution source");
    }

    if (mobile && engine === chromium) {
      const session = await c.newCDPSession(p);
      const mid = width / 2;
      await touchGesture(session, "touchStart", [[0,mid-34,400],[1,mid+34,400]]);
      await touchGesture(session, "touchMove", [[0,mid-100,400],[1,mid+100,400]]);
      await touchGesture(session, "touchEnd", []);
      assert.equal(await stage.getAttribute("data-zoomed"), "true", "two-finger pinch zooms");
      await checkSharpImage();
      const beforePan = await visible.evaluate(img => img.style.transform);
      await touchGesture(session, "touchStart", [[0,mid,400]]);
      await touchGesture(session, "touchMove", [[0,mid+60,400]]);
      await touchGesture(session, "touchEnd", []);
      assert.notEqual(await visible.evaluate(img => img.style.transform), beforePan, "zoomed drag pans");
      assert.equal(await dialog.getByRole("status").innerText(), "Photo 2 of 3", "panning keeps the photo");
      await p.keyboard.press("0");
      await touchGesture(session, "touchStart", [[0,mid+85,400]]);
      await touchGesture(session, "touchMove", [[0,mid-85,400]]);
      await touchGesture(session, "touchEnd", []);
      await dialog.getByText("Photo 3 of 3").waitFor();
    } else {
      await dialog.getByRole("button", {name:"Zoom in", exact:true}).click();
      assert.equal(await stage.getAttribute("data-zoomed"), "true");
      await checkSharpImage();
      const start = await visible.evaluate(img => img.style.transform);
      const mid = width / 2;
      await p.mouse.move(mid, 400);
      await p.mouse.down();
      await p.mouse.move(mid + 60, 455, {steps:3});
      await p.mouse.up();
      assert.notEqual(await visible.evaluate(img => img.style.transform), start, "drag pans in the zoomed view");
      await p.keyboard.press("0");
      await p.keyboard.press("ArrowRight");
      await dialog.getByText("Photo 3 of 3").waitFor();
    }

    await dialog.getByRole("button", {name:"Previous photo"}).click();
    await dialog.getByText("Photo 2 of 3").waitFor();
    await p.keyboard.press("Escape");
    await dialog.waitFor({state:"detached"});
    assert.equal(new URL(p.url()).search, new URL(route).search, "closing preserves the original variant, size and photo");
    assert.equal(await photo.evaluate(img => img.currentSrc), src);
    await p.waitForFunction(y => Math.abs(scrollY-y) <= 1, startY);
    if (mobile) await main.tap();
    else await main.click();
    await p.goBack();
    await dialog.waitFor({state:"detached"});
    await p.goForward();
    await dialog.waitFor({state:"visible"});
    const close = dialog.getByRole("button", {name:"Close dialog"});
    if (mobile) {
      // Reproduce Android delivering the touch sequence but omitting its compatibility click.
      await close.evaluate(button => button.addEventListener("click", e => {
        e.stopImmediatePropagation();
      }, {capture: true, once: true}));
      await close.tap();
    } else {
      await close.click();
    }
    await dialog.waitFor({state:"detached"});
    assert.equal(new URL(p.url()).search, new URL(route).search);
    console.log("PASS", engine.name(), width, "fullscreen, reuse, zoom, navigation, Escape, Back/Forward, variant and scroll");
  } finally {
    await browser.close();
  }
}

try {
  for (const [engine, executablePath] of [[chromium,process.env.GYMDROBE_CHROMIUM_PATH],[webkit,process.env.GYMDROBE_WEBKIT_PATH]]) {
    for (const width of [360,390,1280]) await check(engine, executablePath, width);
  }
} finally {
  await fixture.server.close();
}
