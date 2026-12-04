import assert from "node:assert/strict";
import { startStorefrontFixture, mockStorefront } from "./storefront-fixture.mjs";

const { chromium, webkit } = await import(process.env.GYMDROBE_PLAYWRIGHT_MODULE || "playwright");
process.env.VITE_API_URL = "http://127.0.0.1:4268/api";
process.env.VITE_MARKETPLACE_ENABLED = "true";
const fixture = await startStorefrontFixture(4268);
const account = { id:"supplier-fixture", business:{legalName:"Fixture Supplier",brands:[],categories:[],businessAddress:{},returnAddress:{},pickupAddress:{}}, terms:{}, revision:1,status:"active" };
const payout = { id:"proof-fixture", revision:1, status:"reserved", amount:59900,
  destinationMasked:{accountHolder:"Fixture supplier"}, destinationId:"fixture-destination" };
try {
  for (const engine of [chromium, webkit]) {
    const executablePath = engine === chromium ? process.env.GYMDROBE_CHROMIUM_PATH : process.env.GYMDROBE_WEBKIT_PATH;
    const browser = await engine.launch({headless:true, ...(executablePath && {executablePath})});
    try {
      const context = await browser.newContext({viewport:{width:390,height:844}});
      await mockStorefront(context,fixture.products);
      await context.route("**/api/auth/me",route=>route.fulfill({json:{success:true,user:{id:"admin-fixture",role:"admin",email:"qa@example.test"}}}));
      await context.route("**/api/auth/draft-key",route=>route.fulfill({json:{success:true,key:Buffer.alloc(32,1).toString("base64")}}));
      await context.route("**/api/marketplace/admin/suppliers?*",route=>route.fulfill({json:{success:true,accounts:[account],total:2,pages:2}}));
      await context.route("**/api/marketplace/admin/suppliers/supplier-fixture",route=>route.fulfill({json:{success:true,account}}));
      await context.route("**/api/marketplace/overview?*",route=>route.fulfill({json:{success:true,account,counts:{},balance:{},recentActivity:[]}}));
      await context.route("**/api/marketplace/payouts?*",route=>route.fulfill({json:{success:true,payouts:[payout]}}));
      const page=await context.newPage();
      await page.goto(fixture.url+"/robots.txt");
      await page.evaluate(()=>localStorage.setItem("gymdrobe-auth-token","fixture-admin"));
      await page.goto(fixture.url+"/admin/marketplace/new");
      const businessName=page.getByLabel("Business / supplier name");
      await businessName.fill("Fixture onboarding");
      await page.getByText("Draft saved on this device.",{exact:true}).waitFor({timeout:5000});
      await page.reload();
      await page.getByRole("button",{name:"Resume draft"}).click();
      assert.equal(await businessName.inputValue(),"Fixture onboarding");
      console.log("PASS",engine.name(),"onboarding fields restored after reload");

      await page.goto(fixture.url+"/admin/marketplace");
      const search=page.getByLabel("Search business name or email");
      await search.fill("fixture");
      await page.getByRole("button",{name:"Search",exact:true}).click();
      await page.getByLabel("Supplier status").selectOption("active");
      await page.getByRole("button",{name:"Next",exact:true}).click();
      await page.getByRole("link",{name:"Open supplier workspace"}).click();
      await page.goBack();
      assert.equal(await search.inputValue(),"fixture");
      assert.equal(await page.getByLabel("Supplier status").inputValue(),"active");
      await page.getByText("Page 2 of 2").waitFor();
      await page.goForward();
      await page.getByRole("link",{name:"Business and terms"}).click();
      await businessName.fill("Unsubmitted older name");
      await page.getByText("Draft saved on this device.",{exact:true}).waitFor();
      account.revision++;
      account.business.legalName = "Newer server edit";
      for (let attempt=0;attempt<2;attempt++) {
        await page.reload();
        await page.getByRole("button",{name:"Resume draft"}).click();
        await page.getByRole("button",{name:"Use current supplier details"}).waitFor({timeout:5000});
        assert.equal(await page.getByRole("button",{name:"Save for review"}).isDisabled(),true);
        await page.waitForTimeout(400);
      }
      await page.getByRole("button",{name:"Use current supplier details"}).click();
      await page.waitForFunction(() => [...document.querySelectorAll("input")].some(input => input.value === "Newer server edit"));
      await page.getByRole("link",{name:"Payouts",exact:true}).click();

      const proofs=new Map();
      const transfers=[];
      await context.route("**/api/marketplace/media",async route=>{
        const body=route.request().postDataJSON();
        assert.equal(body.kind,"payout-proof");
        const first=!proofs.has(body.base64);
        proofs.set(body.base64,"accepted-proof");
        if(first) return route.abort("connectionreset");
        return route.fulfill({json:{success:true,media:{id:proofs.get(body.base64)}}});
      });
      await context.route("**/api/marketplace/admin/payouts/*/record",route=>{transfers.push(route.request());return route.abort();});
      await page.getByLabel("Actual bank / UPI transfer reference").fill("PRIVATE-FIXTURE");
      await page.getByRole("checkbox").check();
      const bytes=await page.evaluate(()=>{const c=document.createElement("canvas");c.width=c.height=48;return c.toDataURL().split(",")[1];});
      await page.getByLabel("Private proof image (optional)").setInputFiles({name:"proof.png",mimeType:"image/png",buffer:Buffer.from(bytes,"base64")});
      await page.getByText(/Connection interrupted/).waitFor();
      await page.reload();
      await page.getByRole("button",{name:"Resume draft"}).click();
      assert.equal(await page.getByLabel("Actual bank / UPI transfer reference").inputValue(),"");
      assert.equal(await page.getByRole("checkbox").isChecked(),false);
      await page.getByRole("button",{name:"Continue proof upload"}).click();
      await page.getByText("Private proof attached: accepted-proof",{exact:true}).waitFor();
      assert.equal(proofs.size,1);
      await page.reload();
      await page.getByRole("button",{name:"Resume draft"}).click();
      await page.getByText("Private proof attached: accepted-proof",{exact:true}).waitFor();
      assert.equal(transfers.length,0);
      console.log("PASS",engine.name(),"supplier list history, proof recovery after lost confirmation, no financial replay");
    } finally { await browser.close(); }
  }
} finally { await fixture.server.close(); }
