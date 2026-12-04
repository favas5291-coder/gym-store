import assert from "node:assert/strict";
import {execFileSync, spawn} from "node:child_process";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import {setTimeout as delay} from "node:timers/promises";
import {chromium} from "playwright";
import {startStorefrontFixture} from "./storefront-fixture.mjs";

const port = 4256;
const out = "test-results/android-chrome";
const account = "507f1f77bcf86cd799439011";
const photoId = "507f1f77bcf86cd799439012";
const title = "Black training tee – recovery fixture";
const pkg = "com.android.chrome";
const adb = (...args) => execFileSync("adb", args, {encoding: "utf8", timeout: 20000}).trim();
const logs = [];
const event = step => {
  const row = {time: new Date().toISOString(), step};
  logs.push(row);
  console.log(row.time, row.step);
};

process.env.VITE_MARKETPLACE_ENABLED = "true";
process.env.VITE_API_URL = "http://127.0.0.1:" + port + "/api";
let uploadCount = 0;
// Keep the fixture available to Chrome even while Android has disconnected the
// debugger or recreated the tab. Requests during restoration use the same API.
const fixture = await startStorefrontFixture(port, (req, res, next) => {
  const path = req.url.split("?")[0];
  if (!path.startsWith("/api/") || path === "/api/products") return next();
  let data = {};
  if (path === "/api/auth/me") data = {user: {id: account, role: "supplier", name: "Fixture supplier"}};
  if (path === "/api/auth/draft-key") data = {key: Buffer.alloc(32, 3).toString("base64")};
  if (path === "/api/marketplace/me") data = {account: {id: account, status: "active", business: {
    displayName: "Fixture supplier", brands: ["Fixture"], categories: ["Clothing"],
  }}};
  if (path === "/api/marketplace/media" && req.method === "POST") {
    req.resume();
    uploadCount++;
    data = {media: {id: photoId, url: "/api/marketplace/media/" + photoId, preview: "/brand/gymdrobe-wordmark-green.png"}};
  }
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify({success: true, ...data}));
});
await mkdir(out, {recursive: true});
let page, context, browser, recorder;
async function attach() {
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      browser = await chromium.connectOverCDP("http://127.0.0.1:9244", {timeout: 2500});
      break;
    } catch (error) {
      if (attempt === 29) throw error;
      await delay(500);
    }
  }
  context = browser.contexts()[0];
}

async function launch() {
  adb("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", fixture.url + "/robots.txt", "-p", pkg);
  await attach();
  page = context.pages()[0] || await context.newPage();
  await page.goto(fixture.url + "/robots.txt");
}

async function restoreActivity() {
  if (!browser.isConnected()) {
    await attach();
    event("Reattached debugger after Android suspended Chrome");
  }
  if (page.isClosed()) {
    page = context.pages().find(tab => tab.url().startsWith(fixture.url + "/supplier/new"));
    if (!page) {
      page = context.pages()[0] || await context.newPage();
      await page.goto(fixture.url + "/supplier/new");
    }
    event("Reopened the supplier editor after the prior tab closed");
  }
  const resume = page.getByRole("button", {name: "Resume draft"});
  const intact = page.waitForFunction(expected =>
    Array.from(document.querySelectorAll("input")).some(input => input.value === expected), title);
  const state = await Promise.race([intact.then(() => "intact"), resume.waitFor().then(() => "resume")]);
  if (state === "resume") {
    await resume.click();
    event("Recovered the saved draft from the recreated editor");
  }
  await verifyForm();
}

async function startClip(name) {
  const remote = "/sdcard/gymdrobe-" + name + ".mp4";
  const proc = spawn("adb", ["shell", "screenrecord", "--size", "540x1168", "--bit-rate", "2000000", remote],
    {stdio: "inherit"});
  recorder = async () => {
    if (proc.exitCode === null) {
      const finished = new Promise(resolve => proc.once("exit", resolve));
      adb("shell", "pkill", "-2", "screenrecord");
      await finished;
    }
    adb("pull", remote, out + "/" + name + ".mp4");
  };
  await delay(750);
}
async function finishClip() {
  if (recorder) { const finish = recorder; recorder = undefined; await finish(); }
}

async function verifyForm() {
  assert.equal(await page.getByLabel("Product name", {exact: true}).inputValue(), title);
  assert.equal(await page.getByLabel("Stock quantity", {exact: true}).inputValue(), "3");
  await page.getByAltText("Product photo 1", {exact: true}).waitFor();
  assert.equal(await page.locator(".mp-gallery figure").count(), 1);
}
try {
  assert.equal(adb("shell", "getprop", "ro.kernel.qemu"), "1", "Disposable Android emulator required");
  assert.equal(adb("shell", "pm", "path", pkg).startsWith("package:"), true);
  adb("shell", "am", "set-debug-app", "--persistent", pkg);
  adb("shell", "echo 'chrome --no-first-run --disable-fre --disable-default-browser-promo' > /data/local/tmp/chrome-command-line");
  adb("reverse", "tcp:" + port, "tcp:" + port);
  adb("forward", "tcp:9244", "localabstract:chrome_devtools_remote");
  await launch();
  await page.evaluate(() => localStorage.setItem("gymdrobe-auth-token", "synthetic-test-session"));
  await startClip("01-add-product");
  await page.goto(fixture.url + "/supplier/new");
  await page.getByLabel("Product name", {exact: true}).fill(title);
  await page.getByLabel("Brand", {exact: true}).selectOption("Fixture");
  await page.getByLabel("Category", {exact: true}).selectOption("Clothing");
  await page.getByLabel("Stock quantity", {exact: true}).fill("3");
  const buffer = await readFile("public/brand/gymdrobe-wordmark-green.png");
  await page.getByLabel("Upload product photos").setInputFiles({name: "fixture.png", mimeType: "image/png", buffer});
  await verifyForm();
  await page.getByText("Draft saved on this device.", {exact: true}).waitFor();
  event("Draft saved and one photo present");
  await finishClip();
  for (const minutes of [5, 30]) {
    adb("shell", "am", "start", "-a", "android.settings.SETTINGS");
    event("Switched to Android Settings for " + minutes + " minutes");
    if (minutes === 30) {
      const reply = adb("shell", "am", "send-trim-memory", pkg, "COMPLETE");
      assert.doesNotMatch(reply, /error|exception|failed/i);
      event("Requested Android COMPLETE memory-trim notification while backgrounded");
    }
    await delay(minutes * 60000);
    adb("shell", "am", "start", "-a", "android.intent.action.MAIN", "-c", "android.intent.category.LAUNCHER", "-p", pkg);
    await restoreActivity();
    event("Returned with the same form and photo");
  }
  await startClip("02-lock-and-recover");
  adb("shell", "input", "keyevent", "KEYCODE_SLEEP");
  await delay(2000);
  adb("shell", "input", "keyevent", "KEYCODE_WAKEUP");
  adb("shell", "wm", "dismiss-keyguard");
  await restoreActivity();
  event("Form recovered after lock and unlock");
  await context.setOffline(true);
  await page.getByLabel("Description", {exact: true}).fill("Edited offline in Android Chrome");
  await page.getByText("Draft saved on this device.", {exact: true}).waitFor();
  await context.setOffline(false);
  await verifyForm();
  event("Draft remained after offline edit and reconnect");
  adb("shell", "am", "force-stop", pkg);
  browser = undefined;
  await launch();
  await page.goto(fixture.url + "/supplier/new");
  await page.getByRole("button", {name: "Resume draft"}).click();
  await verifyForm();
  assert.equal(await page.getByLabel("Description", {exact: true}).inputValue(), "Edited offline in Android Chrome");
  assert.equal(uploadCount, 1);
  event("Recovered one saved photo and offline edit after Chrome force-stop");
  await finishClip();
} finally {
  try {
    await writeFile(out + "/results.json", JSON.stringify({revision: process.env.GITHUB_SHA, chromeVersion: browser?.version(), platform: "Android Chrome on Pixel 6 API 35 emulator", uploads: uploadCount, logs}, null, 2));
    await finishClip();
  } finally {
    await browser?.close();
    await fixture.server.close();
  }
}
