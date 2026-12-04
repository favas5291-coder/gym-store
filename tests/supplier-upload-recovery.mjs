import assert from "node:assert/strict";
import http from "node:http";
import {fileURLToPath} from "node:url";

const photoFile = fileURLToPath(new URL("../public/brand/gymdrobe-wordmark-green.png", import.meta.url));

async function dropPartialUpload(request, apiURL) {
  const url = new URL(apiURL + "/marketplace/media");
  assert.equal(url.hostname, "127.0.0.1");
  const body = request.postDataBuffer();
  const headers = {
    authorization: request.headers().authorization,
    "content-type": "application/json",
    "content-length": body.length,
  };
  await new Promise((resolve, reject) => {
    const partial = http.request(url, {method: "POST", headers});
    partial.on("error", error => error.code === "ECONNRESET" ? resolve() : reject(error));
    partial.write(body.subarray(0, Math.floor(body.length / 2)), () => {
      partial.destroy();
      resolve();
    });
  });
}

async function interceptWrite(page, url, action) {
  const intercepted = Promise.withResolvers();
  await page.route(url, route => intercepted.resolve(route), {times: 1});
  await action();
  return intercepted.promise;
}

export async function verifyPhotoRecovery(page, fixture) {
  const media = fixture.S.M.Media;
  const before = await media.countDocuments();
  const url = "**/api/marketplace/media";
  const field = page.getByLabel("Upload product photos", {exact: true});
  const resume = page.getByRole("button", {name: "Continue photo uploads"});
  for (const stage of ["before transfer", "partial transfer", "after acceptance"]) {
    const route = await interceptWrite(page, url, () =>
      stage === "before transfer" ? field.setInputFiles(photoFile) : resume.click()
    );
    if (stage === "partial transfer") await dropPartialUpload(route.request(), fixture.apiURL);
    if (stage === "after acceptance") {
      const response = await route.fetch();
      assert.ok(response.ok(), await response.text());
    }
    await route.abort("connectionreset");
    await page.getByRole("button", {name: "Reload latest record"}).waitFor();
    assert.equal(await media.countDocuments(), before + Number(stage === "after acceptance"), stage);
    await page.reload();
    await page.getByRole("button", {name: "Resume draft"}).click();
    assert.equal(await page.getByLabel("Product name", {exact: true}).inputValue(), "Fixture training shirt");
  }
  await resume.click();
  await page.getByAltText("Product photo 1", {exact: true}).waitFor();
  assert.equal(await page.locator(".mp-gallery figure").count(), 1);
  assert.equal(await media.countDocuments(), before + 1);
}

export async function submitAfterLostResponse(page, fixture, accountId) {
  const submit = page.getByRole("button", {name: "Submit for approval", exact: true});
  const route = await interceptWrite(page, "**/api/marketplace/listings", () => submit.click());
  const reply = await route.fetch();
  assert.ok(reply.ok(), await reply.text());
  await route.abort("connectionreset");
  await page.getByRole("button", {name: "Reload latest record"}).waitFor();
  await page.reload();
  await page.getByRole("button", {name: "Resume draft"}).click();
  await submit.click();
  await page.waitForURL(/\/supplier\/products\/[a-f\d]{24}$/);
  assert.equal(await fixture.S.M.Listing.countDocuments({supplier: accountId}), 1);
}
