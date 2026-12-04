import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { setTimeout as delay } from "node:timers/promises";
import { startMarketplaceFixture } from "./marketplace-fixture.mjs";
import { submitAfterLostResponse } from "./supplier-upload-recovery.mjs";
import { createAndroidRecorder, launchChrome, returnToChrome, switchToSettings, terminateChrome } from "./qa-android-driver.mjs";

const output = "test-results/paired-android";
await mkdir(output, {recursive: true});
const minutes = Number(process.env.QA_MINUTES || 0);
assert.ok([0, 30].includes(minutes));
const source = "ce73cd4f8c3ac2b2f7bc9e76300e922ba472175e";
const backend = "565b32fa7c79de02bbf86cb6b81ed6e3cf0080d2";
const git = (...args) => execFileSync("git", args, {encoding: "utf8"}).trim();
assert.equal(git("-C", process.env.GYMDROBE_MARKETPLACE_BACKEND_DIR, "rev-parse", "HEAD"), backend);
// QA-only files can change separately. Verify every application and shared fixture file matches this release.
execFileSync("git", ["diff", "--exit-code", source, "HEAD", "--", "src", "public", "index.html",
  "vite.config.js", "package.json", "package-lock.json", "tests/marketplace-fixture.mjs", "tests/supplier-upload-recovery.mjs"]);
const result = {frontend: source, backend, qaRevision: process.env.GITHUB_SHA || git("rev-parse", "HEAD"), minutes,
  environment: "Pixel 6 Android API 35 emulator, actual Chrome, Express/Mongo replica set, synthetic fixture accounts and photo",
  events: [], counts: {}, passed: false};
const event = (action, details = {}) => {
  const row = {time: new Date().toISOString(), action, ...details};
  result.events.push(row);
  console.log("QA", JSON.stringify(row));
};
const photo = await readFile("public/brand/gymdrobe-wordmark-green.png");
result.fixturePhotoSHA256 = createHash("sha256").update(photo).digest("hex");
const fixture = await startMarketplaceFixture();
assert.equal(new URL(fixture.url).hostname, "127.0.0.1");
const recording = await createAndroidRecorder(output);
let page, browser;
const title = "Black training tee, Android recovery fixture";
const text = "A synthetic black training tee for the Android recovery test.";
const fields = [
  ["Product name", title], ["Description", text],
  ["Size / pack / capacity", "M"], ["Colour / flavour / style", "Black"], ["Your SKU", "QA-ANDROID-TEE"],
  ["Supplier amount ₹", "500"], ["MRP ₹ (optional)", "600"], ["Stock quantity", "10"],
  ["Preparation / dispatch lead time (days)", "1"], ["Packaged weight (grams)", "200"],
  ["Package length (cm)", "25"], ["Package width (cm)", "20"], ["Package height (cm)", "3"],
  ["Actual return/exchange conditions", fixture.fixtures.draft.returnConditions],
];
const label = name => page.getByLabel(name, {exact: true});
async function connect(route) {
  ({page, browser} = await launchChrome(fixture.url + route));
  page.setDefaultTimeout(30000);
  // The disposable frontend and protected uploaded preview use loopback only.
  await page.route("https://**/*", r => r.abort());
}
async function snapshot(stage) {
  const counts = {
    listings: await fixture.S.M.Listing.countDocuments(), media: await fixture.S.M.Media.countDocuments(),
    catalogueProducts: await fixture.Product.countDocuments(), activeProducts: await fixture.Product.countDocuments({isActive: true}),
  };
  result.counts[stage] = counts;
  event("Database observation", {stage, ...counts});
  return counts;
}
async function openDetails() {
  const button = page.getByText("More details", {exact: true});
  if (!(await button.evaluate(node => node.parentElement.open))) await button.click();
}
async function checkPhoto() {
  const image = page.getByAltText("Product photo 1", {exact: true});
  await image.waitFor();
  assert.equal(await page.locator(".mp-gallery figure").count(), 1);
  await page.waitForFunction(() => {
    const img = document.querySelector('.mp-gallery img');
    return Boolean(img?.complete && img.naturalWidth);
  });
}
async function verifyRecovered() {
  await openDetails();
  for (const [name, value] of fields) assert.equal(await label(name).inputValue(), value, name);
  assert.equal(await label("Brand").inputValue(), fixture.fixtures.draft.brand);
  assert.equal(await label("Category").inputValue(), fixture.fixtures.draft.category);
  assert.equal(await label("Routine return / exchange eligibility").inputValue(), "yes");
  await checkPhoto();
}
try {
  const invited = await fixture.S.createAccount(fixture.admin, {
    email: "android-paired@example.test", business: fixture.fixtures.business("Android fixture supplier"), terms: fixture.fixtures.terms,
  });
  const activated = await fixture.S.activate(null, {code: invited.invitationCode, name: "Android test supplier",
    password: "Synthetic-Supplier-123", acceptTerms: true, termsDigest: invited.account.termsDigest});
  const supplier = await fixture.User.findById(activated.user.id);
  const account = await fixture.S.M.Account.findById(invited.account.id);
  await fixture.S.setStatus(fixture.admin, String(account._id), {revision: account.__v, status: "active", reason: "Synthetic supplier verified."});
  await connect("/robots.txt");
  result.chromeVersion = browser.version();
  await page.evaluate(t => localStorage.setItem("gymdrobe-auth-token", t), fixture.token(supplier));
  await recording.start("01-enter-and-switch");
  await page.goto(fixture.url + "/supplier/new");
  await label("Product name").fill(title);
  await label("Brand").selectOption(fixture.fixtures.draft.brand);
  await label("Category").selectOption(fixture.fixtures.draft.category);
  await label("Description").fill(text);
  await label("Upload product photos").setInputFiles({name: "fixture-photo.png", mimeType: "image/png", buffer: photo});
  await checkPhoto();
  await openDetails();
  for (const [name, value] of fields.slice(2)) await label(name).fill(value);
  await label("Routine return / exchange eligibility").selectOption("yes");
  await page.getByText("Draft saved on this device.", {exact: true}).waitFor();
  await page.getByAltText("Product photo 1", {exact: true}).scrollIntoViewIfNeeded();
  assert.deepEqual(await snapshot("draftSaved"), {listings: 0, media: 1, catalogueProducts: 0, activeProducts: 0});
  if (minutes) {
    const switched = await switchToSettings();
    const started = Date.now();
    event("Android Settings foreground", {switched});
    await recording.stop();
    await delay(minutes * 60000);
    const elapsed = Date.now() - started;
    assert.ok(elapsed >= minutes * 60000);
    result.settingsElapsedMs = elapsed;
    await recording.start("02-terminate-and-resume");
    ({page, browser} = await returnToChrome(fixture.url + "/supplier/new"));
    const resume = page.getByRole("button", {name: "Resume draft", exact: true});
    const state = await Promise.race([
      page.waitForFunction(expected => Array.from(document.querySelectorAll("input")).some(node => node.value === expected), title).then(() => "intact"),
      resume.waitFor().then(() => "saved"),
    ]);
    if (state === "saved") await resume.click();
    await verifyRecovered();
    event("Returned from the 30-minute Settings switch with the same fields and photo", {state, elapsed});

  }
  const termination = await terminateChrome();
  event("Verified Chrome process termination", {termination});
  await connect("/supplier/new");
  await page.getByRole("button", {name: "Resume draft", exact: true}).click();
  await verifyRecovered();
  event("Recovered all entered product fields, stock and a decoded photo");
  await page.getByAltText("Product photo 1", {exact: true}).scrollIntoViewIfNeeded();
  await page.screenshot({path: output + "/recovered-gallery.png"});
  await recording.stop();
  await recording.start("03-submit-and-publish");
  await submitAfterLostResponse(page, fixture, String(account._id));
  const submitted = await fixture.S.M.Listing.findOne({supplier: account._id});
  assert.ok(submitted);
  assert.deepEqual(await snapshot("submittedAfterLostConfirmationAndRetry"), {listings: 1, media: 1, catalogueProducts: 0, activeProducts: 0});
  event("The supplier retried after the real server accepted the first write and its acknowledgement was lost");
  await page.getByText("submitted", {exact: true}).last().waitFor();
  // The supplier remains on the recorded phone. Publication is the distinct
  // administrator's authorized action against that same isolated database.
  const adminExecutable = ["/usr/bin/google-chrome","/usr/bin/google-chrome-stable","/usr/bin/chromium"].find(existsSync);
  if (adminExecutable) {
    const adminBrowser = await chromium.launch({executablePath: adminExecutable, headless: true});
    try {
      const adminPage = await adminBrowser.newPage();
      adminPage.setDefaultTimeout(12000);
      await adminPage.goto(fixture.url + "/robots.txt", {waitUntil:"domcontentloaded"});
      await adminPage.evaluate(t => localStorage.setItem("gymdrobe-auth-token",t),fixture.token(fixture.admin));
      await adminPage.goto(fixture.url + "/admin/marketplace/reviews/" + submitted.id, {waitUntil:"domcontentloaded"});
      const field = name => adminPage.getByLabel(name, {exact:true});
      await field("Customer selling price ₹ (tax inclusive)").fill("550");
      await field("Declared included tax rate % (enter 0 only if confirmed)").fill("0");
      await field("Required feedback / price-change reason").fill("Synthetic Android recovery and supplier amounts verified.");
      await adminPage.getByRole("button",{name:"Check financial effect",exact:true}).click();
      await adminPage.getByText("Supplier payable: ₹500.00", {exact:true}).waitFor();
      await adminPage.getByRole("button",{name:"Save review decision",exact:true}).click();
      await adminPage.getByText("published",{exact:true}).waitFor();
      await adminPage.screenshot({path: output + "/admin-review-desktop.png"});
      result.adminReview = "Separate desktop Chromium session with the real authenticated review form";
    } catch (error) {
      result.adminBrowserDiagnostic = error.message;
    } finally { await adminBrowser.close(); }
  }
  let latest = await fixture.S.M.Listing.findById(submitted.id);
  if (!latest.product) {
    const res = await fetch(fixture.apiURL + "/marketplace/admin/listings/" + submitted.id + "/review", {
      method:"POST", headers:{"Content-Type":"application/json",Authorization:"Bearer "+fixture.token(fixture.admin)},
      body:JSON.stringify({revision:latest.__v, decision:"published", reason:"Synthetic Android fixture content and tax reviewed.",
        prices:fixture.fixtures.prices}),
    });
    assert.ok(res.ok,await res.text());
    result.adminReview = "Separate authorized administrator via real Express review API";
  }
  event("Separate administrator published the recovered supplier listing", {adminReview: result.adminReview});
  const published = await fixture.S.M.Listing.findById(submitted.id);
  const product = await fixture.Product.findById(published.product);
  assert.equal(published.live.images.length, 1);
  assert.equal(product.name, title);
  assert.equal(product.images.length, 1);
  assert.equal(product.variantPrices[0].customerUnitAmount, 55000);
  assert.deepEqual(await snapshot("published"), {listings: 1, media: 1, catalogueProducts: 1, activeProducts: 1});
  result.fixtureRecords = {listing: submitted.id, product: product.id, galleryEntries: product.images.length};
  const publicRead = await fetch(fixture.apiURL + "/products/" + product.id);
  assert.equal(publicRead.status, 200);
  const readProduct = (await publicRead.json()).product;
  assert.equal(readProduct.name,title);
  assert.equal(String(readProduct.id || readProduct._id),product.id);
  result.publicProductRead = {id:product.id,name:readProduct.name,status: publicRead.status};
  // An in-app link refreshes the supplier list without replacing the mobile
  // browser session with the administrator's session.
  try {
    await page.getByRole("navigation",{name:"Supplier navigation"}).getByRole("link",{name:"Products",exact:true}).click({timeout:10000});
    await page.getByText("published",{exact:true}).first().waitFor({timeout:10000});
    await page.getByText("published",{exact:true}).first().scrollIntoViewIfNeeded();
    await page.screenshot({path: output + "/published-supplier.png",timeout:5000});
    await delay(2200);
    result.supplierVisibleStatus = "published";
  } catch (error) {
    result.supplierDisplayDiagnostic = error.message;
  }
  event("Verified the public product read and database counts", {publicProductRead:result.publicProductRead, supplierStatus:result.supplierVisibleStatus});
  result.passed = true;
} catch (error) {
  result.error = error.stack;
  if (page && !page.isClosed()) {
    result.lastPage = await Promise.race([
      page.evaluate(() => ({path: location.pathname, ready: document.readyState,
        body: document.body?.innerText.slice(0, 500)})).catch(() => null),
      delay(1800).then(() => ({path: new URL(page.url()).pathname})),
    ]);
  }
  await page?.screenshot({path: output + "/failure.png"}).catch(() => {});
  throw error;
} finally {
  try {
    await recording.stop();
    result.recording = await recording.finish();
    const caption = output + "/recording-caption.txt";
    await writeFile(caption, "Supplier on Android Chrome emulator\nPublication by separate fixture administrator");
    const labelled = output + "/labelled-add-product-recovery.mp4";
    execFileSync("ffmpeg", ["-hide_banner","-nostdin","-v","error","-y","-i",result.recording.video,"-vf",
      "drawbox=x=0:y=0:w=iw:h=48:color=black@0.78:t=fill,drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf:textfile="+caption+":fontcolor=white:fontsize=16:x=7:y=3:line_spacing=3",
      "-an","-c:v","libx264","-threads","2","-preset","veryfast","-crf","22","-movflags","+faststart",labelled],{timeout:150000});
    result.recording.labelledVideo = labelled;
  } catch (error) {
    result.recordingError = error.message;
    result.passed = false;
  }
  await writeFile(output + "/results.json", JSON.stringify(result, null, 2));
  await browser?.close().catch(() => {});
  await fixture.close();
  if (!result.passed) process.exitCode = 1;
}
