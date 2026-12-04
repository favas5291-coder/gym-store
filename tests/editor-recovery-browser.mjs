import assert from "node:assert/strict";
import { startStorefrontFixture, mockStorefront } from "./storefront-fixture.mjs";
const { chromium, webkit } = await import(process.env.GYMDROBE_PLAYWRIGHT_MODULE || "playwright");
process.env.VITE_API_URL = "http://127.0.0.1:4259/api";
const fixture = await startStorefrontFixture(4259);
try {
  for (const engine of [chromium, webkit]) {
    const path = engine === chromium ? process.env.GYMDROBE_CHROMIUM_PATH : process.env.GYMDROBE_WEBKIT_PATH;
    const browser = await engine.launch({ headless: true, ...(path ? {executablePath:path} : {}) });
    try {
      const context = await browser.newContext({viewport:{width:390,height:844}});
      await mockStorefront(context, fixture.products);
      let owner = "507f1f77bcf86cd799439011";
      let status = 200;
      let reads = 0;
      await context.route("**/api/auth/me", async route => {
        reads++;
        await new Promise(done => setTimeout(done, 120));
        await route.fulfill({status, json: status === 200 ? {success:true,user:{id:owner,role:"admin",name:"Fixture administrator"}} : {success:false,message:"Session check unavailable"}});
      });
      await context.route("**/api/auth/draft-key", route => route.fulfill({json:{success:true,key:Buffer.alloc(32,owner.endsWith("1")?1:2).toString("base64")}}));
      await context.route("**/api/products/admin**", route => route.fulfill({json:{success:true,products:[],total:0,pages:1,categories:["Clothing"],brands:[],subcategories:{},suppliers:[]}}));
      const page = await context.newPage();
      await page.goto(fixture.url+"/robots.txt");
      await page.evaluate(()=>localStorage.setItem("gymdrobe-auth-token","test-session"));
      await page.goto(fixture.url+"/admin/products");
      await page.getByRole("button",{name:"+ Add product"}).click();
      const name = page.getByLabel("Product name").first();
      await name.fill("Recovery fixture tee");
      const video = page.getByLabel("Product video link", {exact:true});
      const videoUrl = "https://media.example.test/fixture-tee.mp4";
      await video.fill(videoUrl);
      await page.getByText("Draft saved on this device.",{exact:true}).waitFor();
      const check = async(type, responseStatus) => {
        status=responseStatus;
        const response=page.waitForResponse(r=>r.url().endsWith("/api/auth/me"));
        const before=reads;
        await page.evaluate(type=>{window.dispatchEvent(new Event(type));document.dispatchEvent(new Event("visibilitychange"));},type);
        await response;
        await page.waitForTimeout(160);
        assert.equal(reads,before+1);
        assert.equal(await name.inputValue(),"Recovery fixture tee");
      };
      await check("focus",200);
      await check("online",503);
      status=200;
      await page.reload();
      await page.getByRole("button",{name:"Resume draft"}).click();
      assert.equal(await name.inputValue(),"Recovery fixture tee");
      assert.equal(await video.inputValue(),videoUrl);
      await page.getByText("Draft saved on this device.",{exact:true}).waitFor();
      const record=await page.evaluate(async()=>{
        const db=await new Promise((resolve,reject)=>{const q=indexedDB.open("gymdrobe-editor-drafts");q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
        return new Promise(resolve=>{const q=db.transaction("entries").objectStore("entries").getAll();q.onsuccess=()=>resolve(q.result.map(r=>({fields:Object.keys(r).sort(),bytes:r.bytes.byteLength,text:new TextDecoder().decode(r.bytes)})));});
      });
      assert.equal(record.length,1);
      assert.deepEqual(record[0].fields,["bytes","iv","revision"]);
      assert.ok(record[0].bytes>32 && !record[0].text.includes("Recovery fixture tee"));

      const other=await context.newPage();
      await other.goto(fixture.url+"/admin/products?editor=new");
      await other.getByRole("button",{name:"Resume draft"}).click();
      await other.getByText("Draft saved on this device.",{exact:true}).waitFor();
      await name.fill("Older tab");
      await page.getByText(/Another window changed this draft/).waitFor();
      await other.close();
      await page.reload();
      await page.getByRole("button",{name:"Resume draft"}).click();
      assert.equal(await name.inputValue(),"Recovery fixture tee");
      status=401; await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
      await page.waitForFunction(()=>localStorage.getItem("gymdrobe-auth-token")===null);
      assert.equal(await name.count(),0);
      await page.locator(".auth-card").waitFor();
      owner="507f1f77bcf86cd799439012";status=200;
      await page.evaluate(()=>localStorage.setItem("gymdrobe-auth-token","second-account"));
      await page.goto(fixture.url+"/admin/products");
      await page.getByRole("button",{name:"+ Add product"}).click();
      await page.waitForTimeout(300);
      assert.equal(await name.inputValue(),"");
      assert.equal(await video.inputValue(),"");
      assert.equal(await page.getByRole("button",{name:"Resume draft"}).count(),0);
      console.log("PASS",engine.name(),"foreground, outage, reload, ciphertext, concurrent tabs, expiration and account isolation");
      const list=fixture.products.slice(0,8).map(product=>({...product,isActive:true}));
      const product=list.at(-1);
      await context.route("**/api/products/admin**", route => {
        const path=new URL(route.request().url()).pathname;
        if(path.endsWith("/"+product.id))return route.fulfill({json:{success:true,product}});
        if(path.endsWith("/options"))return route.fulfill({json:{success:true,categories:[product.category],subcategories:{},brands:[product.brand],suppliers:[]}});
        return route.fulfill({json:{success:true,products:list,total:list.length,pages:1}});
      });
      await page.goto(fixture.url+"/admin/products");
      const edit=page.getByRole("button",{name:"Edit product",exact:true}).last();
      await edit.scrollIntoViewIfNeeded();
      const listY=await page.evaluate(()=>window.scrollY);
      assert.ok(listY>300);
      await edit.click();
      await name.fill("Existing edited fixture");
      await page.getByText("Draft saved on this device.",{exact:true}).waitFor();
      await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
      await page.waitForTimeout(350);
      assert.equal(await name.inputValue(),"Existing edited fixture");
      await page.reload();
      await page.getByRole("button",{name:"Resume draft"}).click();
      assert.equal(await name.inputValue(),"Existing edited fixture");
      assert.equal(new URL(page.url()).searchParams.get("editor"),product.id);
      await page.goBack();
      await page.waitForFunction(()=>!new URLSearchParams(location.search).has("editor"));
      await page.waitForFunction(y=>Math.abs(window.scrollY-y)<=2,listY);
      await page.goForward();
      await page.getByRole("button",{name:"Resume draft"}).click();
      assert.equal(await name.inputValue(),"Existing edited fixture");
      const editedName = "Existing edited fixture";
      const writes = [];
      await context.route("**/api/products/" + product.id, route => {
        if (route.request().method() !== "PUT") return route.fallback();
        const update = route.request().postDataJSON();
        writes.push(update);
        Object.assign(product, update);
        return route.fulfill({json: {success: true, product}});
      });
      await page.getByRole("button", {name: "Save changes", exact: true}).click();
      await page.getByText("Product changes saved.", {exact: true}).waitFor();
      assert.deepEqual(writes.map(update => update.name), [editedName]);
      await page.waitForURL(url => !url.searchParams.has("editor"));
      await page.locator(".ap-product").last().getByRole("heading", {name: editedName, exact: true}).waitFor();
      await page.waitForFunction(y => Math.abs(window.scrollY - y) <= 2, listY);
      console.log("PASS",engine.name(),"existing edit survives reload; Back restores the list position and Forward recovers the same item");

      let shippingVersion = 1;
      const freeShipping = {
        enabled: true, minimumSubtotalPaise: 50000, additionalChargesNotice: "",
        eligibleProductIds: [], excludedProductIds: [], eligibleCategories: [],
        excludedCategories: [], eligiblePincodes: [], excludedPincodes: [],
      };
      const shippingWrites = [];
      await context.route("**/api/shipping-settings", route => {
        if (route.request().method() !== "GET") shippingWrites.push(route.request().method());
        return route.fulfill({ json: {success: true, settings: {version: shippingVersion, freeShipping}} });
      });
      await page.goto(fixture.url + "/admin/shipping-settings");
      const amount = page.getByLabel(/Minimum qualifying purchase/);
      await amount.fill("600.00");
      const saved = page.getByText("Draft saved on this device.", {exact: true});
      await saved.waitFor();
      shippingVersion++;
      for (let restart = 0; restart < 2; restart++) {
        await page.reload();
        await page.getByRole("button", {name: "Resume draft"}).click();
        assert.equal(await amount.inputValue(), "600.00");
        await saved.waitFor();
        assert.equal(await page.getByRole("button", {name: "Save shipping offer"}).isDisabled(), true);
      }
      await page.getByRole("button", {name: "Discard draft and reload saved settings"}).click();
      await page.waitForFunction(() => document.querySelector('input[inputmode="decimal"]').value === "500.00");
      await page.reload();
      await amount.waitFor();
      const draftBytes = await page.evaluate(async owner => {
        const db = await new Promise((resolve, reject) => {
          const request = indexedDB.open("gymdrobe-editor-drafts");
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        try {
          return await new Promise((resolve, reject) => {
            const key = JSON.stringify([owner, "admin", "shipping-settings"]);
            const read = db.transaction("entries").objectStore("entries").get(key);
            read.onsuccess = () => resolve(read.result?.bytes?.byteLength ?? 0);
            read.onerror = () => reject(read.error);
          });
        } finally { db.close(); }
      }, owner);
      assert.equal(draftBytes, 0);
      assert.equal(await page.getByRole("button", {name: "Resume draft"}).count(), 0);
      assert.deepEqual(shippingWrites, []);
      console.log("PASS", engine.name(), "shipping conflict survives two restarts and explicit discard clears it");
    } finally { await browser.close(); }
  }
} finally { await fixture.server.close(); }
