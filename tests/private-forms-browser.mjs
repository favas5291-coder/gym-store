import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { startStorefrontFixture, mockStorefront, fixtureProductId } from "./storefront-fixture.mjs";

const {chromium, webkit} = await import(process.env.GYMDROBE_PLAYWRIGHT_MODULE || "playwright");
process.env.VITE_API_URL = "http://127.0.0.1:4282/api";
process.env.VITE_MARKETPLACE_ENABLED = "true";
const fixture = await startStorefrontFixture(4282);

async function guestDelivery(browser) {
  const context = await browser.newContext({viewport:{width:390,height:844}});
  try {
    await mockStorefront(context,fixture.products);
    const page = await context.newPage();
    await page.goto(fixture.url+"/product/"+fixtureProductId);
    await page.getByRole("button",{name:"Colour Black",exact:true}).first().click();
    await page.getByRole("button",{name:"Size M",exact:true}).first().click();
    await page.getByRole("button",{name:/Add to (Cart|Bag)/i}).first().click();
    await page.getByText("✓ Added to your bag").waitFor();
    await page.goto(fixture.url+"/checkout");
    const field = page.locator('input[name="addressLine"]');
    const street = "42 Private fixture street";
    await field.fill(street);
    await page.getByText("Draft saved on this device.",{exact:true}).waitFor();
    assert.equal(await page.evaluate(street => [...Object.values(localStorage), ...Object.values(sessionStorage)].some(value=>value.includes(street)),street),false);
    await page.reload();
    await page.waitForFunction(street=>document.querySelector('input[name="addressLine"]')?.value===street,street);
    await page.getByRole("button",{name:"Clear saved delivery details"}).click();
    await page.getByText("Saved delivery details cleared.",{exact:true}).waitFor();
    await page.reload();
    await field.waitFor();
    assert.equal(await field.inputValue(),"");
  } finally { await context.close(); }
}

async function customerForms(browser) {
  const cases = [
    {route:"/help", field:"#help-message", text:"Which size can I exchange this for?"},
    {route:"/account", field:"#profile-name", text:"Customer fixture name"},
    {route:"/addresses", field:'input[name="addressLine"]', text:"42 Customer fixture street"},
  ];
  for (const {route,field,text} of cases) {
    const context = await browser.newContext({viewport:{width:390,height:844}});
    try {
      await mockStorefront(context,fixture.products,{signedIn:true});
      await context.route("**/api/auth/draft-key",r=>r.fulfill({json:{success:true,key:Buffer.alloc(32,4).toString("base64")}}));
      const page = await context.newPage();
      await page.goto(fixture.url+route);
      if (route==="/account") await page.locator("#profile-details summary").click();
      if (route==="/addresses") await page.getByRole("button",{name:"+ Add new address"}).click();
      if (route === "/help") {
        await page.evaluate(() => {
          const transaction = IDBDatabase.prototype.transaction;
          IDBDatabase.prototype.transaction = function (...args) {
            const tx = transaction.apply(this, args);
            if (this.name === "gymdrobe-editor-drafts" && args[1] === "readwrite") {
              IDBDatabase.prototype.transaction = transaction;
              queueMicrotask(() => tx.abort());
            }
            return tx;
          };
        });
      }
      await page.locator(field).fill(text);
      if (route === "/help") {
        const retry = page.getByRole("button", {name: "Retry draft recovery"});
        await retry.waitFor();
        assert.equal(await page.locator(field).inputValue(), text);
        assert.equal(await page.getByText("Draft saved on this device.", {exact:true}).count(), 0);
        await retry.click();
      }
      await page.getByText("Draft saved on this device.",{exact:true}).waitFor();
      await page.reload();
      if (route==="/account") await page.locator("#profile-details summary").click();
      await page.getByRole("button",{name:"Resume draft"}).click();
      assert.equal(await page.locator(field).inputValue(),text);
      console.log("PASS",browser.browserType().name(),route,"recovers the customer's own field");
    } finally { await context.close(); }
  }
}

async function customerDraftContext(browser) {
  const context = await browser.newContext({viewport: {width: 390, height: 844}});
  try {
    const {user, order} = await mockStorefront(context, fixture.products, {signedIn: true});
    let account = user.id;
    const otherAccount = "507f1f77bcf86cd799439088";
    const otherOrder = "507f1f77bcf86cd799439077";
    const commands = [];
    context.on("request", req => {
      if (req.method() !== "GET" && /\/api\/(support|orders)(\/|$)/.test(new URL(req.url()).pathname)) {
        commands.push(req.method() + " " + new URL(req.url()).pathname);
      }
    });
    await context.route("**/api/auth/me", r => r.fulfill({json: {success: true, user: {...user, id: account, _id: account}}}));
    await context.route("**/api/auth/draft-key", r => r.fulfill({json: {success: true, key: Buffer.alloc(32, account === user.id ? 3 : 8).toString("base64")}}));
    await context.route("**/api/orders/*", r => {
      const id = new URL(r.request().url()).pathname.split("/").at(-1);
      return r.fulfill({json: {success: true, order: {...order, user: account, id, _id: id,
        orderNumber: id, status: "confirmed", tracking: {events: []}}}});
    });
    await context.route("**/api/support", r => r.fulfill({json: r.request().method() === "POST"
      ? {success: true, ticket: {id: "draft-regression-ticket"}} : {success: true, tickets: []}}));
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const saved = page.getByText("Draft saved on this device.", {exact: true});
    const resume = page.getByRole("button", {name: "Resume draft"});
    const cases = [
      {route: "/help", field: "#help-topic", value: "Delivery"},
      {route: "/help?order=order-fixture", field: "#help-order", value: "private-related-order-fixture"},
      {route: "/help?product=product-fixture", field: "#help-product", value: "private-related-product-fixture"},
    ];
    for (const {route, field, value} of cases) {
      await page.goto(fixture.url + route);
      const input = page.locator(field);
      if (field === "#help-topic") await input.selectOption(value);
      else await input.fill(value);
      await saved.waitFor();
      await page.reload();
      await resume.click();
      assert.equal(await input.inputValue(), value);
      assert.equal(await page.locator("#help-message").inputValue(), "");
      await saved.waitFor();
    }
    assert.deepEqual(commands, []);
    // A successful request consumes the draft even when the page keeps its context fields.
    await page.locator("#help-subject").fill("Fixture request");
    await page.locator("#help-message").fill("Please confirm the product information.");
    await saved.waitFor();
    await page.getByRole("button", {name: "Send support request"}).click();
    await page.getByText(/Request sent. Ticket ID/).waitFor();
    await page.waitForFunction(() => document.getElementById("help-subject")?.value === "");
    await page.reload();
    await page.locator("#help-subject").fill("Another draft");
    await saved.waitFor(); // A leftover saved draft would block this write.
    assert.deepEqual(commands.splice(0), ["POST /api/support"]);

    const cancel = page.getByRole("button", {name: "Cancel order", exact: true});
    const input = page.getByLabel("Cancellation reason");
    const reason = "Private fixture cancellation note";
    await page.goto(fixture.url + "/orders/" + order.id);
    await cancel.click();
    await input.fill(reason);
    await saved.waitFor();
    await page.reload();
    await cancel.waitFor();
    assert.equal(await input.count(), 0);
    await cancel.click();
    await resume.click();
    assert.equal(await input.inputValue(), reason);
    await saved.waitFor();
    await page.goto(fixture.url + "/orders/" + otherOrder);
    await cancel.click();
    assert.equal(await input.inputValue(), "");
    await input.fill("Separate record note");
    await saved.waitFor();
    account = otherAccount;
    await page.goto(fixture.url + "/orders/" + order.id);
    await cancel.click();
    assert.equal(await input.inputValue(), "");
    await input.fill("Second account fixture note");
    await saved.waitFor();
    await page.goto(fixture.url + "/help?order=order-fixture");
    assert.equal(await page.locator("#help-order").inputValue(), "order-fixture");
    await page.locator("#help-order").fill("different account order");
    await saved.waitFor();
    account = user.id;
    await page.goto(fixture.url + "/help?order=order-fixture");
    await resume.click();
    assert.equal(await page.locator("#help-order").inputValue(), "private-related-order-fixture");
    await page.goto(fixture.url + "/orders/" + order.id);
    await cancel.click();
    await resume.click();
    assert.equal(await input.inputValue(), reason);
    assert.deepEqual(commands, []);
    assert.equal(await page.evaluate(note => [...Object.values(sessionStorage), ...Object.values(localStorage)]
      .some(value => value.includes(note) || value.includes("private-related-order-fixture")), reason), false);
    // Only the explicit confirmation sends the command. An ambiguous result
    // retains a status-check marker with no copy of the private reason.
    await context.route("**/api/orders/*/cancel", r => r.fulfill({
      status: 503, json: {success: false, message: "Fixture acknowledgement unavailable"},
    }));
    await page.getByRole("button", {name: "Confirm cancellation"}).click();
    const marker = "gymdrobe-cancellation-attempt-v1:" + user.id + ":" + order.id;
    await page.waitForFunction(key => sessionStorage.getItem(key) === "pending", marker);
    await page.evaluate(({marker, reason}) => sessionStorage.setItem(marker, JSON.stringify({reason})), {marker, reason});
    await page.reload();
    await page.getByRole("button", {name: "Check cancellation status"}).waitFor();
    assert.equal(await page.evaluate(key => sessionStorage.getItem(key), marker), "pending");
    assert.deepEqual(commands, ["PUT /api/orders/" + order.id + "/cancel"]);
    console.log("PASS", browser.browserType().name(), "Help topic, order and product edits alone and cancellation text recover by account and record without replaying commands");
  } finally { await context.close(); }
}

async function fulfilmentForms(browser) {
  const context = await browser.newContext({viewport:{width:390,height:844}});
  try {
    const {user,order} = await mockStorefront(context,fixture.products,{signedIn:true});
    let role = "admin";
    let updatedAt = "2026-11-01T09:00:00.000Z";
    const note = "Please verify the parcel measurement before collection";
    const initialCarrier = "Current fixture carrier";
    const record = () => ({...order, updatedAt, tracking:{...order.tracking,carrier:initialCarrier},
      returnRequest:{id:"fixture-return",status:"requested",type:"return",response:"",items:[]},
    });
    const commands = [];
    context.on("request", req => {if (["PATCH","PUT","POST"].includes(req.method())) commands.push(req.url());});
    await context.route("**/api/auth/me",r=>r.fulfill({json:{success:true,user:{...user,role}}}));
    await context.route("**/api/auth/draft-key",r=>r.fulfill({json:{success:true,key:Buffer.alloc(32,5).toString("base64")}}));
    await context.route("**/api/orders/admin/**",r=>{
      const { pathname: path, searchParams } = new URL(r.request().url());
      const pages = searchParams.get("search") === "fixture parcel" ? 2 : 1;
      return r.fulfill({json:(path.endsWith(order.id)||path.endsWith(order.orderNumber))?{success:true,order:record()}:
        {success:true,orders:[record()],total:pages === 2 ? 26 : 1,pages,page:Number(searchParams.get("page") || 1)}});
    });
    await context.route("**/api/marketplace/me",r=>r.fulfill({json:{success:true,account:{id:user.id,status:"active",business:{displayName:"Fixture"}}}}));
    await context.route("**/api/marketplace/orders",r=>r.fulfill({json:{success:true,orders:[{
      id:order.id,orderNumber:"GD-FIXTURE",items:[],status:"preparing",revision:1,carrier:initialCarrier,trackingNumber:"",trackingUrl:""
    }]}}));
    const page=await context.newPage();
    page.setDefaultTimeout(8000);
    const manage=page.getByRole("button",{name:"Manage order"});
    const resume=page.getByRole("button",{name:"Resume draft"});
    const saved=page.getByText("Draft saved on this device.",{exact:true});
    // A cold admin page can paint before its optional search chunk arrives.
    const searchChunk = "**/LegacySearchBox.jsx*";
    let releaseSearch;
    const pendingSearch = new Promise(resolve => { releaseSearch = resolve; });
    await page.route(searchChunk, async route => { await pendingSearch; await route.continue(); });
    const quickNav = page.getByRole("navigation", {name:"Quick categories"});
    let initialY;
    try {
      await Promise.all([
        page.waitForRequest(searchChunk),
        page.goto(fixture.url+"/admin/orders?review=1", {waitUntil:"domcontentloaded"}),
      ]);
      await manage.waitFor();
      initialY = await quickNav.evaluate(nav => nav.getBoundingClientRect().top);
    } finally { releaseSearch(); }
    await page.getByRole("combobox", {name:"Search products"}).waitFor();
    const shift = Math.abs(await quickNav.evaluate(nav => nav.getBoundingClientRect().top) - initialY);
    assert.ok(shift <= 3, `Loading admin search moved navigation by ${shift}px`);
    console.log("PASS", browser.browserType().name(), "cold admin search preserved the navigation position", {shift});
    await page.unroute(searchChunk);
    const searchOrders = page.getByRole("searchbox", {name: "Search orders"});
    const shipped = page.getByRole("button", {name: "Shipped", exact: true});
    await shipped.click();
    await searchOrders.fill("fixture parcel");
    await searchOrders.press("Enter");
    await page.getByRole("button", {name: "Next", exact: true}).click();
    const secondPage = page.getByText("Page 2 of 2", {exact: true});
    await secondPage.waitFor();
    // Reopen Orders from the menu to create a second entry for the same list.
    await page.getByRole("button", {name: "Open menu"}).click();
    await page.getByRole("link", {name: "Admin orders", exact: true}).click();
    await page.waitForURL(fixture.url + "/admin/orders");
    await page.waitForFunction(() => document.querySelector('[aria-label="Search orders"]')?.value === "");
    await searchOrders.fill("second list");
    await page.goBack();
    await secondPage.waitFor();
    assert.equal(await searchOrders.inputValue(), "fixture parcel");
    await page.evaluate(() => window.scrollTo({ top: 350, behavior: "instant" }));
    await page.waitForFunction(() => window.scrollY === 350);
    await page.goForward();
    await page.waitForURL(fixture.url + "/admin/orders");
    await page.waitForFunction(() => document.querySelector('[aria-label="Search orders"]')?.value === "second list");
    await page.goBack();
    await secondPage.waitFor();
    await page.waitForFunction(() => Math.abs(window.scrollY - 350) <= 2);
    await page.getByRole("link", {name: "Returns & exchanges", exact: true}).click();
    const approved = page.getByRole("button", {name: "Approved", exact: true});
    await approved.click();
    await page.getByRole("searchbox", {name: "Search within this status"}).fill("fixture return");
    await page.goBack();
    await shipped.waitFor();
    assert.equal(await shipped.getAttribute("aria-pressed"), "true");
    assert.equal(await searchOrders.inputValue(), "fixture parcel");
    await secondPage.waitFor();
    await page.goForward();
    await approved.waitFor();
    assert.equal(await approved.getAttribute("aria-pressed"), "true");
    assert.equal(await page.getByRole("searchbox", {name: "Search within this status"}).inputValue(), "fixture return");
    console.log("PASS", browser.browserType().name(), "Back and Forward restore dashboard searches, status tabs and page two across independent history entries");
    await page.goto(fixture.url+"/admin/orders");
    await manage.click();
    const carrier=page.getByLabel("Courier / carrier");
    await carrier.fill("Edited fixture carrier"); await saved.waitFor();
    await page.reload(); await manage.click(); await resume.click();
    assert.equal(await carrier.inputValue(),"Edited fixture carrier");
    await saved.waitFor();
    updatedAt="2026-11-02T09:00:00.000Z";
    await page.reload(); await manage.click(); await resume.click();
    await page.getByRole("button",{name:"Discard earlier entries"}).waitFor();
    assert.equal(await carrier.inputValue(),initialCarrier);
    await carrier.fill("Newer revision fixture carrier"); await saved.waitFor();
    await page.getByRole("button",{name:"Dismiss earlier entries"}).click();
    await page.reload(); await manage.click(); await resume.click();
    assert.equal(await carrier.inputValue(),"Newer revision fixture carrier");
    console.log("PASS",browser.browserType().name(),"tracking draft recovers and a stale copy cannot overwrite the order");
    await page.goto(fixture.url+"/admin/returns");
    const response=page.getByLabel("Message visible to the customer");
    await response.fill(note); await saved.waitFor();
    await page.reload(); await resume.click();
    assert.equal(await response.inputValue(),note);
    role="supplier"; await page.goto(fixture.url+"/supplier/orders");
    const tracking=page.getByLabel("Tracking number",{exact:true});
    await tracking.fill("RECOVER-123"); await saved.waitFor();
    await page.reload(); await resume.click();
    assert.equal(await tracking.inputValue(),"RECOVER-123");
    assert.equal(commands.filter(url=>/\/(shipments|returns|orders)(\/|$)/.test(new URL(url).pathname)).length,0);
    console.log("PASS",browser.browserType().name(),"return and supplier tracking text recover without sending an order command");
  } finally { await context.close(); }
}

async function supplierPhotos(browser) {
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const account="507f1f77bcf86cd799439011";
  try {
    await mockStorefront(context,fixture.products);
    await context.addInitScript(()=>localStorage.setItem("gymdrobe-auth-token","fixture-session"));
    await context.route("**/api/auth/me",r=>r.fulfill({json:{success:true,user:{id:account,role:"supplier",name:"Fixture supplier"}}}));
    await context.route("**/api/auth/draft-key",r=>r.fulfill({json:{success:true,key:Buffer.alloc(32,3).toString("base64")}}));
    await context.route("**/api/marketplace/me",r=>r.fulfill({json:{success:true,account:{id:account,status:"active",business:{displayName:"Fixture",brands:["Fixture"],categories:["Clothing"]}}}}));
    const id="507f1f77bcf86cd799439fff";
    let finishUpload;
    const release=new Promise(resolve=>{finishUpload=resolve;});
    const uploads=[];
    await context.route("**/api/marketplace/media",async r=>{
      uploads.push(r.request().postDataJSON().base64);
      if (uploads.length === 1) {
        await release;
        await r.abort().catch(()=>{});
        return;
      }
      await r.fulfill({json:{success:true,media:{id,url:"/api/marketplace/media/"+id,preview:"/brand/app-icon-192.webp"}}});
    });
    const page=await context.newPage();
    await page.goto(fixture.url+"/supplier/new");
    const name=page.getByLabel("Product name",{exact:true});
    await name.fill("Fixture supplier shirt");
    const sending=page.waitForRequest(req=>new URL(req.url()).pathname==="/api/marketplace/media");
    await page.locator('input[type="file"]').first().setInputFiles(fileURLToPath(new URL("../public/brand/gymdrobe-wordmark-cream.png",import.meta.url)));
    await sending;
    const other=await context.newPage();
    await other.goto("about:blank"); await other.bringToFront();
    // Destroy the WebView while the first HTTP response is outstanding.
    await page.close(); finishUpload(); await other.bringToFront();
    await other.goto(fixture.url+"/supplier/new");
    await other.getByRole("button",{name:"Resume draft"}).click();
    await other.getByRole("button",{name:"Continue photo uploads"}).click();
    const photo=other.getByAltText("Product photo 1",{exact:true});
    await photo.waitFor();
    assert.equal(await photo.getAttribute("src"),"/brand/app-icon-192.webp");
    assert.deepEqual(uploads,[uploads[0],uploads[0]]);
    assert.ok(uploads[0].length>1000);
    await other.getByText("Draft saved on this device.",{exact:true}).waitFor();
    await other.reload(); await other.getByRole("button",{name:"Resume draft"}).click();
    assert.equal(await other.getByLabel("Product name",{exact:true}).inputValue(),"Fixture supplier shirt");
    assert.equal(await photo.getAttribute("src"),"/brand/app-icon-192.webp");
  } finally { await context.close(); }
}

try {
  for (const engine of [chromium,webkit]) {
    const executablePath = engine === chromium ? process.env.GYMDROBE_CHROMIUM_PATH : process.env.GYMDROBE_WEBKIT_PATH;
    const browser=await engine.launch({headless:true, ...(executablePath && { executablePath })});
    try {
      await guestDelivery(browser);
      console.log("PASS",engine.name(),"guest address encrypted, restored and discarded");
      await customerForms(browser);
      await customerDraftContext(browser);
      await fulfilmentForms(browser);
      await supplierPhotos(browser);
      console.log("PASS",engine.name(),"interrupted supplier upload recovered identical photo bytes and a single gallery image");
    } finally { await browser.close(); }
  }
} finally { await fixture.server.close(); }
