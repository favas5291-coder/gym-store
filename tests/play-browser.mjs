// Local fixture only. No external requests to media hosts, identity or payment providers.
import assert from "node:assert/strict";
import path from "node:path";

export async function checkPlay({check, context, visit, products: catalogue, output}) {
  await check("Play editorial film has a poster and waits for an explicit tap", async () => {
    const {c, p} = await context(390, {catalogProducts: catalogue.map(product => ({...product, videoUrl: ""}))});
    try {
      await visit(p, "/play");
      const video = p.locator(".gd-film video");
      await video.waitFor();
      assert.ok((await video.getAttribute("poster")).includes("hero-mobile"));
      assert.equal(await video.getAttribute("preload"), "none");
      assert.equal(await video.evaluate(v => v.paused && v.controls && !v.autoplay), true);
      assert.equal(await p.locator(".gd-shop-post").count(), 0);
      await p.screenshot({path: path.join(output, "play-editorial.png")});
    } finally {
      await c.close();
    }
  });
  for (const width of [320, 390, 1440]) {
    await check("Play product videos, saved items and media gating at " + width, async () => {
      const products = catalogue.slice(0, 3).map((product, index) => ({
        ...product,
        category: ["Training", "Running", "Accessories"][index],
        videoUrl: ["https://youtu.be/12345678901", "https://media.example.com/run.mp4", "http://localhost/test.mp4"][index],
        createdAt: "2026-01-0" + (index+1),
        reviewCount: 3 - index,
      }));
      const { c, p: page, mock } = await context(width, {catalogProducts: products});
      try {
        const media = [];
        await c.route("https://www.youtube-nocookie.com/**", route => {
          media.push("youtube");
          return route.fulfill({ status: 200, contentType: "text/html", body: "<html lang='en'>Video preview</html>" });
        });
        await visit(page, "/play");
        const posts = page.locator(".gd-post");
        const filters = page.locator(".gd-play-tabs");
        await posts.first().waitFor();
        assert.equal(await posts.count(), 2);
        assert.equal(await page.locator(".gd-post :is(video,iframe)").count(), 0);
        assert.equal(media.length, 0, "Embeds load after a tap only");
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await page.screenshot({path: path.join(output, "play-feed-" + width + ".png")});
        const running = page.locator(".gd-play-topics").getByRole("button", { name: "Running", exact: true });
        await running.click();
        assert.equal(await posts.count(), 1);
        assert.equal(await posts.first().locator(".gd-shop-post").getAttribute("href"), "/product/" + products[1].id);
        assert.equal(await running.getAttribute("aria-pressed"), "true");
        await running.click();
        assert.equal(await posts.count(), 2);
        await filters.getByText("New", { exact: true }).click();
        assert.equal(await posts.first().locator(".gd-shop-post").getAttribute("href"), "/product/" + products[1].id);
        await filters.getByText("Popular", { exact: true }).click();
        assert.equal(media.length, 0, "Sorting and filtering require no remote media");
        await posts.first().getByRole("button", { name: /Connects to YouTube/ }).click();
        await page.locator(".gd-post iframe").waitFor();
        await filters.getByText("Saved", { exact: true }).click();
        await page.getByText(/No saved videos here/).waitFor();
        assert.equal(await page.locator(".gd-post iframe").count(), 0);
        await filters.getByText("For you", { exact: true }).click();
        await posts.first().locator("button[aria-pressed]").click();
        await filters.getByText("Saved", { exact: true }).click();
        assert.equal(await posts.count(), 1);
        assert.equal(await posts.first().locator("button[aria-pressed]").getAttribute("aria-pressed"), "true");
        assert.equal(await page.locator(".gd-post iframe").count(), 0, "Returning to the saved feed never reopens a video");
        assert.equal(await posts.first().locator(".gd-shop-post").getAttribute("href"), "/product/" + products[0].id);
        assert.equal(mock.requests.some(req => /^\/api\/(orders|payments)/.test(req.path) && req.method !== "GET"), false);
      } finally {
        await c.close();
      }
    });
  }
}
