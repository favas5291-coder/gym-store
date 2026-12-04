import assert from "node:assert/strict";
import { mockStorefront, startStorefrontFixture } from "./storefront-fixture.mjs";

const { chromium, webkit } = await import(process.env.GYMDROBE_PLAYWRIGHT_MODULE || "playwright");
process.env.VITE_API_URL = "http://127.0.0.1:4496/api";
const fixture = await startStorefrontFixture(4496);

async function observations(browser) {
  const context = await browser.newContext({viewport:{width:390,height:844}});
  const {user,order} = await mockStorefront(context, fixture.products, {signedIn:true});
  const component = {itemIndex:0, receivedQuantity:0, notes:"", supplierReference:"", procurementStatus:"awaiting"};
  const parcel = {key:"fixture-pack", status:"collecting", carrier:"Initial courier", trackingNumber:"", codCollectedPaise:0};
  let revision = 1;
  const record = () => ({...order, updatedAt:`2026-12-01T10:00:0${revision}.000Z`,
    kitSnapshots:[{name:"Fixture kit",groupId:"kit",items:[]}],
    shippingSnapshot:{shipments:[{key:parcel.key, label:"Fixture parcel", amountDuePaise:0, contents:[]}]},
    kitFulfillmentAdmin:{revision, components:[component], parcels:[parcel]},
    returnRequest:{id:"inspection", type:"return", status:"approved", response:"", items:[{index:0,quantity:1}]},
  });
  const commands = [];
  await context.route("**/api/auth/me", route => route.fulfill({json:{success:true,user:{...user,role:"admin"}}}));
  await context.route("**/api/auth/draft-key", route => route.fulfill({json:{success:true,key:Buffer.alloc(32,8).toString("base64")}}));
  await context.route("**/api/orders/admin/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() !== "GET") {
      const body = route.request().postDataJSON();
      commands.push(body);
      if (path.endsWith("/kit-fulfillment") && body.action === "component" && body.revision === revision) {
        Object.assign(component, {receivedQuantity:body.receivedQuantity, notes:body.notes, supplierReference:body.supplierReference});
        revision++;
        return route.fulfill({json:{success:true,order:record()}});
      }
      return route.fulfill({status:409,json:{message:"Unexpected operation"}});
    }
    const detail = path.endsWith(order.id) || path.endsWith(order.orderNumber);
    return route.fulfill({json:detail ? {success:true,order:record()} : {success:true,orders:[record()],pages:1,page:1,total:1}});
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", error => console.error("Browser", error.message));
  const manage = () => page.getByRole("button",{name:"Manage order"}).click();
  const kit = page.getByRole("region",{name:"Admin kit procurement and parcel controls"});
  const componentForm = kit.locator("form").filter({has:page.getByRole("button",{name:"Save component receipt"})});
  const parcelForm = kit.locator("article");
  const saved = area => area.getByText("Draft saved on this device.",{exact:true}).waitFor();
  const resume = area => area.getByRole("button",{name:"Resume draft",exact:true}).click();
  const note = componentForm.getByLabel("Internal procurement notes");
  const received = componentForm.getByLabel("Units actually received");
  const supplierRef = componentForm.getByLabel("Internal supplier purchase reference");
  const courier = parcelForm.getByLabel("Actual courier");
  const tracking = parcelForm.getByLabel("Tracking number",{exact:true});
  const packing = parcelForm.getByRole("checkbox",{name:/physically packed/});
  try {
    await page.goto(fixture.url+"/admin/orders");
    await manage();
    await received.fill("1");
    await note.fill("One sealed unit measured.");
    await supplierRef.fill("SUPPLIER-QA-5");
    await saved(componentForm);
    await componentForm.getByLabel("Procurement before receipt").selectOption("ordered");
    await courier.fill("Draft fixture courier");
    await tracking.fill("FIXTURE-T1");
    await packing.check();
    await saved(parcelForm);
    await page.reload();
    await manage();
    await resume(componentForm);
    await resume(parcelForm);
    assert.equal(await received.inputValue(),"1");
    assert.equal(await note.inputValue(),"One sealed unit measured.");
    assert.equal(await supplierRef.inputValue(),"SUPPLIER-QA-5");
    assert.equal(await componentForm.getByLabel("Procurement before receipt").inputValue(),"awaiting");
    assert.equal(await tracking.inputValue(),"FIXTURE-T1");
    assert.equal(await courier.inputValue(),"Draft fixture courier");
    assert.equal(await packing.isChecked(),false);
    assert.deepEqual(commands,[]);
    await componentForm.getByRole("button",{name:"Save component receipt"}).click();
    await kit.getByText(/Saved revision: 2/).waitFor();
    assert.equal(commands.length,1);
    assert.equal(commands[0].action,"component");
    await resume(parcelForm);
    await parcelForm.getByText(/This record changed/).waitFor();
    assert.equal(await courier.inputValue(),"Initial courier");
    assert.equal(await componentForm.getByRole("button",{name:"Resume draft"}).count(),0);
    assert.equal(await note.inputValue(),"One sealed unit measured.");
    console.log("PASS",browser.browserType().name(),"kit component quantities, reference, notes and parcel tracking recovered; commands and confirmations excluded; one explicit save clears its own draft, older parcel does not overwrite newer revision");

    await page.goto(fixture.url+"/admin/returns");
    await page.getByRole("button",{name:"Approved",exact:true}).click();
    const inspection = page.locator(".ar-card");
    const observation = inspection.getByLabel(/Inspection note/);
    const quantity = inspection.getByLabel("Saleable quantity to return to stock");
    const confirm = inspection.getByRole("checkbox",{name:/received and inspected/});
    await observation.fill("Torn wrapping noticed on arrival.");
    await quantity.fill("0");
    await confirm.check();
    await saved(inspection);
    await page.reload();
    await page.getByRole("button",{name:"Approved",exact:true}).click();
    await resume(inspection);
    assert.equal(await observation.inputValue(),"Torn wrapping noticed on arrival.");
    assert.equal(await quantity.inputValue(),"");
    assert.equal(await confirm.isChecked(),false);
    assert.equal(await inspection.getByRole("button",{name:"Complete inspection"}).isDisabled(),true);
    revision++;
    await page.reload();
    await page.getByRole("button",{name:"Approved",exact:true}).click();
    await resume(inspection);
    await inspection.getByText(/This record changed/).waitFor();
    assert.equal(await observation.inputValue(),"");
    assert.equal(commands.length,1);
    console.log("PASS",browser.browserType().name(),"return inspection notes recovered without restock quantity, receipt attestation or refund action; newer server revision kept current form");
  } catch (error) {
    console.error((await page.locator("main").innerText()).slice(-2700));
    throw error;
  } finally { await context.close(); }
}
try {
  for (const [engine,executablePath] of [[chromium,process.env.GYMDROBE_CHROMIUM_PATH],[webkit,process.env.GYMDROBE_WEBKIT_PATH]]) {
    const browser = await engine.launch({executablePath,headless:true});
    try { await observations(browser); } finally { await browser.close(); }
  }
} finally { await fixture.server.close(); }
