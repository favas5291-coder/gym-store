import assert from "node:assert/strict";
import {chromium} from "playwright";
import {startMarketplaceFixture} from "./marketplace-fixture.mjs";
import fs from "node:fs/promises";
const f = await startMarketplaceFixture({port:19410});
const output=process.env.GYMDROBE_ORDER_EVIDENCE || "test-results/marketplace";
await fs.mkdir(output,{recursive:true});
let browser,page;
try {
  const product=await f.Product.create({name:"Fixture training shirt",slug:"fixture-order",sku:"FIXTURE-ORDER",category:f.fixtures.draft.category,brand:f.fixtures.draft.brand,price:125.01,image:f.fixtures.draft.images[0],images:f.fixtures.draft.images,sizes:["M"],colors:["Black"],variants:{Black:{M:3}},stock:3});
  const forbidden=await fetch(f.apiURL+"/payments/admin/assisted-checkout",{method:"POST",headers:{Authorization:"Bearer "+f.token(f.customer)}});
  assert.equal(forbidden.status,403);
  browser=await chromium.launch({executablePath:process.env.GYMDROBE_CHROMIUM_PATH||undefined});
  browser.setDefaultTimeout?.(30000);
  async function visit(path,admin=false){
    const context=await browser.newContext({serviceWorkers:"block",viewport:{width:admin?1280:390,height:900}});
    if(admin)await context.addInitScript(token=>localStorage.setItem("gymdrobe-auth-token",token),f.token(f.admin));
    await context.route("**/*",r=>r.request().url().startsWith(f.url+"/") && !r.request().url().includes("/razorpay/") ?r.continue():r.abort());
    page=await context.newPage();
    page.setDefaultTimeout(30000);
    page.on("pageerror",e=>console.log(e.message));
    page.on("response",r=>{if(r.url().includes("/api/"))console.log(r.status(),new URL(r.url()).pathname)});
    await page.goto(f.url+path,{waitUntil:"domcontentloaded"});
  }
  await visit("/admin/orders",true);
  await page.getByText("Create customer order",{exact:true}).click();
  await page.getByLabel("Customer authorised this order").check();
  await page.getByLabel("Product, SKU or GymDrobe URL").fill(String(product._id));
  await page.getByRole("button",{name:/Fixture training/}).click();
  await page.getByRole("button",{name:"Add item",exact:true}).click();
  await page.getByLabel("Delivery PIN",{exact:true}).fill("673001");
  await page.getByText("Review price and delivery",{exact:true}).click();
  const issue=page.getByText("Create one-use checkout link",{exact:true});
  await issue.waitFor();
  await page.addStyleTag({content:"header{position:static!important}"});
  await page.locator(".gd-compose").screenshot({path:output+"/order-review.png"});
  await issue.click();
  const link=await page.getByLabel("Checkout link",{exact:true}).inputValue();
  assert.equal(new URL(link).origin,f.url);
  await visit(link.slice(f.url.length));
  await page.getByText("Review one-use link",{exact:true}).click();
  const accept=page.getByText("Add to bag and review checkout",{exact:true});
  await accept.waitFor();
  assert(!page.url().includes("order="));
  await page.screenshot({path:output+"/order-buyer.png"});
  await accept.click();
  await page.getByText(/Guest checkout/i).first().waitFor();
  await page.getByText(/Fixture training shirt/).first().waitFor();
  await page.screenshot({path:output+"/order-checkout.png",fullPage:true});
  assert.equal(await f.Order.countDocuments(),0);
  console.log("PASS customer draft, role check, one-use checkout, no order or payment");
} catch(e) {
  if(page)console.log((await page.locator("body").innerText()).slice(0,750));
  throw e;
} finally {await browser?.close();await f.close()}
