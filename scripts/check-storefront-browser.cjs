const { chromium, webkit, devices } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  for (const [name,engine] of [["Desktop Chrome",chromium],["Pixel 7",chromium],["iPhone 15",webkit]]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage(devices[name]);
      const insecure = new Set();
      page.on("request", req => {
        if (/^(http|ws):/.test(req.url())) insecure.add(new URL(req.url()).origin);
      });
      page.on("console", message => {
        if (/mixed content/i.test(message.text())) insecure.add("mixed content warning");
      });
      const response = await page.goto("https://www.gymdrobe.com/", {waitUntil:"domcontentloaded"});
      assert.equal(response.status(),200);
      await page.waitForLoadState("load");
      const result = await page.evaluate(async () => {
        const img = new Image();
        img.src = document.querySelector('link[rel~="icon"][sizes="96x96"]').href;
        await img.decode();
        return {secure:isSecureContext, width:img.naturalWidth, height:img.naturalHeight,
          loadMs:Math.round(performance.getEntriesByType("navigation")[0].loadEventEnd),
          scripts:[...new Set(Array.from(document.scripts).filter(s=>s.src).map(s=>new URL(s.src).origin))]};
      });
      console.log(name, JSON.stringify(result));
      assert.ok(result.secure && result.width===96 && result.height===96);
      assert.deepEqual([...insecure],[]);
    } finally { await browser.close(); }
  }
})().catch(error=>{console.error(error);process.exitCode=1});
