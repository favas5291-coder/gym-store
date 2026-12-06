import assert from "node:assert/strict";
import {execFileSync, spawn} from "node:child_process";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import {setTimeout as delay} from "node:timers/promises";
import {startSupplierFixture} from "./mobile-supplier-fixture.mjs";

const out = "test-results/ios/safari-draft";
const device = JSON.parse(await readFile("test-results/ios/simulator.json"));
const sim = (...args) => execFileSync("xcrun", ["simctl", ...args], {timeout: 30000, encoding: "utf8"});
const booted = JSON.parse(sim("list", "devices", "booted", "--json")).devices;
assert.ok(Object.values(booted).flat().some(row => row.udid === device.udid && row.name === "GymDrobe shopping tests"));
await mkdir(out, {recursive: true});
const events = [];
const script = "/tests/safari-draft-driver.js";
const fixture = await startSupplierFixture(4267, (req, res) => {
  if (req.method !== "POST" || req.url !== "/__simulator_result") return false;
  let body = "";
  req.on("data", chunk => { body += chunk; });
  req.on("end", () => {
    const entry = {...JSON.parse(body), time: new Date().toISOString()};
    events.push(entry);
    console.log("Safari draft", entry);
    res.writeHead(204).end();
  });
  return true;
}, script);
const open = phase => sim("openurl", device.udid, fixture.url + "/supplier/new?deviceDraft=" + phase);
async function waitFor(steps, since) {
  for (let i = 0; i < 100; i++) {
    const result = events.slice(since).find(e => steps.includes(e.step) || e.step === "failed");
    if (result) {
      assert.notEqual(result.step, "failed", result.detail);
      return;
    }
    await delay(750);
  }
  throw new Error("No Safari result for " + steps.join("/"));
}
const safari = "com.apple.mobilesafari";
let recording;
async function stopRecording() {
  const clip = recording;
  recording = undefined;
  if (clip && clip.exitCode === null && clip.signalCode === null) {
    const finished = new Promise(resolve => clip.once("exit", resolve));
    clip.kill("SIGINT");
    await finished;
  }
}
try {
  recording = spawn("xcrun", ["simctl", "io", device.udid, "recordVideo", "--force", out + "/add-product-recovery.mp4"]);
  await delay(900);
  open("seed");
  await waitFor(["saved"], 0);
  sim("terminate", device.udid, safari);
  let start = events.length;
  open("restore");
  await waitFor(["restored"], start);
  assert.equal(fixture.uploadCount(), 1);
  await delay(900);
  await stopRecording();
  for (const minutes of [5, 30]) {
    start = events.length;
    sim("launch", device.udid, "com.apple.Preferences");
    const switched = Date.now();
    console.log("Switched to Settings for", minutes, "minutes");
    await delay(minutes * 60000);
    sim("launch", device.udid, safari);
    await waitFor(["resumed", "restored"], start);
    events.push({step:"app-switch", minutes, elapsedMs:Date.now() - switched});
    sim("io", device.udid, "screenshot", out + "/resume-" + minutes + "min.png");
  }
  assert.equal(fixture.uploadCount(), 1);
} finally {
  await stopRecording();
  await writeFile(out + "/results.json", JSON.stringify({device, engine: "iOS Simulator Mobile Safari", uploads: fixture.uploadCount(), events}, null, 2));
  await fixture.server.close();
}
