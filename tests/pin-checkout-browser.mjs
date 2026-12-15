// Run after npm run build. Uses only a loopback preview and synthetic responses.
// Example: GYMDROBE_CHROMIUM_PATH=/usr/bin/chromium node tests/pin-checkout-browser.mjs
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { preview } from "vite";
import { chromium, devices, webkit } from "playwright";
import { mockStorefront, fixtureProductId } from "./storefront-fixture.mjs";

const out = path.resolve(process.env.PIN_ARTIFACTS || "test-results/pin-checkout");
const dist = path.resolve(process.env.PIN_DIST || "dist");
const baseline = process.env.PIN_BASELINE === "1";
const standalone = process.env.PIN_STANDALONE === "1";
const throttled = process.env.PIN_THROTTLE === "1";
mkdirSync(out, {recursive: true});
const asset = readdirSync(path.join(dist, "assets")).find(name => /^tshirt-.*\.jpg$/.test(name));
assert.ok(asset, "Build the store first");
const url = "http://127.0.0.1:4277";
const image = "/assets/" + asset;
const product = {
  id: fixtureProductId, _id: fixtureProductId, brand: "GymDrobe", name: "Training T-shirt",
  price: 499, discount: 0, sizes: ["M"], colors: ["Black"], stock: 7,
  variants: {Black:{M:7}}, category: "T-Shirts", image, images: [image], isActive: true,
};
const item = { ...product, selectedSize:"M", selectedColor:"Black", quantity: 1 };
const engine = process.env.PIN_ENGINE === "webkit" ? webkit : chromium;
const server = await preview({
  configFile: false, build: {outDir: dist}, logLevel: "error",
  preview: {host:"127.0.0.1",port: 4277, strictPort:true},
});
let browser;
const records = [];
async function checkGuest(page, pin, quotePins, postalPins) {
  const field = key => page.locator('input[name="'+key+'"]');
  const pay = page.locator(".gd-checkout-pay");
  assert.equal(await page.locator(".address-form input").first().getAttribute("name"), "pincode");
  assert.equal(await pin.getAttribute("inputmode"), "numeric");
  assert.equal(await pin.getAttribute("autocomplete"), "postal-code");
  for (const [key,value] of Object.entries({
    state:"Kerala",district:"Kozhikode",city:"Kozhikode",locality:"City Centre",
    fullName:"", phone:"", addressLine:"",
  })) assert.equal(await field(key).inputValue(), value, key);
  assert.equal(quotePins[0], "673001");
  assert.equal(postalPins[0], "673001");
  await field("addressLine").fill("42 Demo Street");
  await pin.fill("001234");
  assert.equal(await pin.getAttribute("aria-invalid"), "true");
  assert.ok(await pay.isDisabled());
  assert.equal(await field("district").inputValue(),"");
  await pin.fill("673585");
  await page.getByText(/2 post offices/i).waitFor();
  assert.equal(await field("locality").inputValue(),"");
  await field("locality").fill("west");
  await page.getByRole("option", {name:/West Park/}).click();
  assert.equal(await field("locality").inputValue(), "West Park");
  // The PIN resolves to a real location, but GymDrobe cannot ship there.
  await page.getByText(/outside the delivery area/i).first().waitFor();
  assert.ok(await pay.isDisabled());
  assert.ok(!postalPins.includes("001234") && !quotePins.includes("001234"));
  await field("locality").fill("");
  // Allow a slow directory call to start. Changing PIN must ignore its result.
  const stale = page.waitForRequest("**/pincode/560001");
  await pin.fill("560001");
  await stale;
  await pin.fill("673002");
  await page.waitForFunction(()=>document.querySelector("[name=state]")?.value==="Kerala");
  await page.waitForLoadState("networkidle");
  assert.equal(await field("state").inputValue(), "Kerala");
  assert.equal(await field("addressLine").inputValue(), "42 Demo Street");
  await pin.fill("999999");
  await page.getByText(/postal lookup unavailable/i).waitFor();
  await field("city").fill("Kochi");
  await field("state").fill("Kerala");
  await field("state").blur();
  // Manually edited fields are never silently replaced.
  await pin.fill("673001");
  await page.waitForFunction(()=>document.querySelector("[name=district]")?.value==="Kozhikode");
  assert.equal(await field("city").inputValue(),"Kochi");
}

async function checkSaved(page, pin, quotePins) {
  const selected = page.locator(".gd-selected-address");
  await selected.getByText(/12 Preview Street/).waitFor();
  assert.equal(await pin.count(),0);
  await page.getByRole("button",{name:/^Change( address)?$/i}).click();
  assert.equal(await page.locator(".saved-address-choice").count(),2);
  await page.locator(".saved-address-choice").filter({hasText:"Demo Road"}).click();
  assert.match(await selected.innerText(), /560001/);
  await page.locator(".gd-checkout-pay").filter({hasText:/578/}).waitFor();
  assert.equal(quotePins.at(-1), "560001");
  await page.getByRole("button",{name:/^Edit( address)?$/i}).click();
  assert.equal(await pin.inputValue(), "560001");
  assert.equal(await page.locator("[name=addressLine]").inputValue(), "7 Demo Road");
  assert.equal(await page.locator("[name=phone]").inputValue(), "9876543210");
  assert.equal(await page.locator("[name=state]").inputValue(), "Karnataka");
  assert.equal(await page.locator("[name=email]").inputValue(), "preview@example.test");
  await page.getByRole("radio",{name:/COD with/i}).check();
  await page.locator(".gd-checkout-pay").filter({hasText:/49\.90/}).waitFor();
  assert.match(await page.locator("main").innerText(), /528\.10/);
  await page.getByRole("button",{name:/Add new address/i}).click();
  assert.equal(await pin.inputValue(),"");
  assert.equal(await page.locator("[name=addressLine]").inputValue(),"");
  assert.ok(await page.locator(".gd-checkout-pay").isDisabled());
}

async function run(signedIn, width) {
  const mobile = width < 720;
  const name = (signedIn ? "saved" : "guest") + "-" + width;
  const device = mobile ? devices[engine === webkit ? "iPhone 13" : "Pixel 5"] :
    width === 768 ? devices["iPad Mini"] : undefined;
  const ctx = await browser.newContext({
    userAgent:device?.userAgent,
    viewport:{width, height: mobile ? 844 : 960}, isMobile:Boolean(device), hasTouch:Boolean(device),
    serviceWorkers:"block", reducedMotion:"reduce",
  });
  const {user, address, requests} = await mockStorefront(ctx, [product], {signedIn});
  const errors = [], quotePins = [], postalPins = [];
  const page = await ctx.newPage();
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(throttled ? 30000 : 12000);
  if (throttled && engine === chromium) {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline:false, latency:100, downloadThroughput:250000, uploadThroughput:125000,
    });
  }
  await page.addInitScript(({key, item, standalone}) => {
    if (standalone) Object.defineProperty(navigator, "standalone",{value:true});
    sessionStorage.setItem(key,JSON.stringify([item]));
    window.paintStats={};
    if (PerformanceObserver.supportedEntryTypes.includes("event")) {
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          if(entry.interactionId) window.paintStats.maxInputMs = Math.max(window.paintStats.maxInputMs||0,entry.duration);
        }
      }).observe({type:"event", durationThreshold:16, buffered:true});
    }
    if (PerformanceObserver.supportedEntryTypes.includes("largest-contentful-paint")) {
      window.paintStats.cls = 0;
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) window.paintStats.lcpMs = Math.round(entry.startTime);
      }).observe({type:"largest-contentful-paint", buffered:true});
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.paintStats.cls += entry.value;
      }).observe({type:"layout-shift", buffered:true});
    }
  },{key: "gymdrobe-buy-now" + (signedIn ? ":" + user.id : ""), item, standalone});
  await page.route("**/api/addresses", route=>route.fulfill({json:{success:true,addresses:[
    address, {...address,id:"507f1f77bcf86cd799439040",isDefault:false},
    {...address,id:"507f1f77bcf86cd799439041", label:"Work",addressLine:"7 Demo Road",pincode:"560001",city:"Bengaluru",state:"Karnataka",isDefault:false},
  ]}}));
  await page.route("**/api/payments/checkout/quote", async route => {
    const { pincode } = route.request().postDataJSON();
    quotePins.push(pincode);
    if (pincode === "673585") return route.fulfill({status:422, json:{
      success:false, code:"DELIVERY_UNAVAILABLE", message:"This PIN is outside the delivery area.",
    }});
    return route.fallback();
  });
  await page.route("https://api.postalpincode.in/**", async route => {
    const pin = new URL(route.request().url()).pathname.split("/").at(-1);
    postalPins.push(pin);
    if (pin==="560001") await new Promise(r => setTimeout(r, 400));
    if (pin==="999999") return route.abort();
    const offices = pin === "673585" ? ["West Park", "East Park"] : ["City Centre"];
    const details = pin === "560001" ? ["Karnataka","Bengaluru"] : ["Kerala","Kozhikode"];
    return route.fulfill({json:[{Status:"Success",PostOffice:offices.map(Name=>({
      Name, State:details[0], District:details[1], City:details[1], Pincode:pin, DeliveryStatus:"Delivery",
    }))}]});
  });
  try {
    await page.goto(url+"/checkout?mode=buy-now");
    await page.waitForLoadState("networkidle");
    await page.locator(".gd-checkout").waitFor();
    await page.evaluate(()=>document.fonts.ready);
    if (process.env.PIN_VERBOSE) console.log(await page.locator("main").innerText(),requests);
    const pin=page.locator('[name="pincode"]');
    if (!signedIn) {
      await pin.pressSequentially("673001");
      await page.waitForFunction(()=>document.querySelector('[name=state]')?.value==="Kerala");
      await page.waitForLoadState("networkidle");
      await page.evaluate(()=>{document.activeElement?.blur();scrollTo(0,0)});
    }
    await page.locator(".gd-checkout-pay").filter({hasText:/578/}).waitFor();
    await page.screenshot({path:path.join(out,name+"-initial.png")});
    await page.screenshot({path:path.join(out,name+".png"),fullPage:true});
    const metrics=await page.evaluate(()=>({
      ...window.paintStats,
      loadMs: Math.round(performance.getEntriesByType("navigation")[0].loadEventEnd),
      overflows: document.documentElement.scrollWidth > window.innerWidth,
    }));
    if (!baseline) {
      const body = await page.locator("main").innerText();
      assert.doesNotMatch(body, /1 items|Coupon savings|Photo unavailable|₹0\.00/);
      assert.match(body, /Training T-shirt/);
      assert.match(body, /Black/);
      const cta = page.locator(".gd-checkout-pay");
      assert.equal(await cta.count(),1);
      await cta.evaluate(button=>button.scrollIntoView({block:"center"}));
      await cta.click({trial:true});
      await page.screenshot({path:path.join(out,name+"-payment.png")});
      if (signedIn) await checkSaved(page, pin, quotePins);
      else await checkGuest(page, pin, quotePins, postalPins);
      metrics.maxInputMs = await page.evaluate(()=>window.paintStats.maxInputMs);
    }
    assert.ok(!requests.some(r=>r.path.includes("/payments/razorpay/")));
    console.log(name,metrics);
    records.push({name,...metrics});
    assert.equal(metrics.overflows,false);
    assert.deepEqual(errors,[]);
  } catch(error) {
    console.error(await page.locator("body").innerText(), errors, requests);
    await page.screenshot({path:path.join(out,name+"-failure.png"),fullPage:true});
    throw error;
  } finally { await ctx.close(); }
}
try {
  browser = await engine.launch({executablePath:engine===webkit ? process.env.GYMDROBE_WEBKIT_PATH : process.env.GYMDROBE_CHROMIUM_PATH});
  for (const width of (process.env.PIN_WIDTHS || "390,1440").split(",").map(Number)) {
    for (const member of [false,true]) await run(member,width);
  }
  writeFileSync(path.join(out,"summary.json"),
    JSON.stringify({baseline,engine:engine.name(),standalone,throttled,records},null,2));
} finally {
  await browser?.close();
  await server.close();
}
