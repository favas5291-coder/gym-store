import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { chromium } from "playwright";
import { startMarketplaceFixture } from "./marketplace-fixture.mjs";
process.env.PARTNER_IMPORT_ENABLED="true";
const base=path.resolve(process.env.GYMDROBE_MARKETPLACE_BACKEND_DIR);
const require=createRequire(path.join(base,"package.json"));
const fixture=await startMarketplaceFixture({port:4232});
let browser;
try {
  const {Batch,Draft}=require(path.join(base,"models/CatalogueDraft"));
  const {tick}=require(path.join(base,"utils/partner/privateCatalogue"));
  await Promise.all([Batch.init(),Draft.init()]);
  const check=async user=>fetch(fixture.apiURL+"/admin/partner-imports/drafts",{
    headers:user? {authorization:"Bearer "+fixture.token(user)} : {}});
  assert.equal((await check()).status,401);
  assert.equal((await check(fixture.customer)).status,403);
  browser=await chromium.launch({executablePath:process.env.GYMDROBE_CHROMIUM_PATH||undefined});
  const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await ctx.addInitScript(t=>localStorage.setItem("gymdrobe-auth-token",t),fixture.token(fixture.admin));
  const open=async()=>{
    const tab=await ctx.newPage();
    tab.setDefaultTimeout(16000);
    await tab.goto(fixture.url+"/admin/automatic-brand-importer");
    await tab.locator(".dc-panel>summary").click();
    return tab;
  };
  const tab=await open();
  await tab.locator(".dc-panel textarea").fill("https://brand.example");
  await tab.locator(".dc-panel input").setInputFiles({
    name:"catalogue.csv",mimeType:"text/csv",
    buffer:Buffer.from("Product,URL,SKU,Colour,Size,Price,MRP,Stock\nTraining top,/p,TOP-S,Blue,S,499,699,0\nTraining top,/p,TOP-M,Blue,M,499,699,4")
  });
  await tab.getByRole("button",{name:"Import all products to drafts"}).click();
  await tab.locator(".dc-panel").getByText("1 queued.",{exact:false}).waitFor();
  await tab.close();
  await tick(()=>{throw Error("No outgoing request permitted");});
  assert.equal(await Draft.countDocuments(),1);
  assert.equal(await fixture.Product.countDocuments(),0);
  const next=await open();
  await next.getByRole("button",{name:"Review products"}).click();
  await next.getByText("Training top · 2 options").click();
  await next.getByText("TOP-M",{exact:true}).waitFor();
  assert.equal(await next.locator(".dc-panel a").first().getAttribute("href"),"https://brand.example/p");
  assert.ok(await next.locator(".dc-panel").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await mkdir("test-results/partner",{recursive:true});
  for(const width of [390,1366]){
    await next.setViewportSize({width,height:1850});
    await next.evaluate(()=>window.scrollTo({top:0,behavior:"instant"}));
    await next.locator(".dc-panel").screenshot({path:"test-results/partner/private-"+width+".png"});
  }
  await next.getByRole("button",{name:"Set up supplier",exact:true}).first().click();
  assert.ok(await next.locator(".pi-brand-form input").evaluateAll(inputs=>inputs.some(e=>e.value.includes("brand.example"))));
  console.log("PASS private CSV staging after tab closure, two options, restricted admin access, no public product, reconnect and mobile layout");
}finally{
 await browser?.close();
 await fixture.close();
}
