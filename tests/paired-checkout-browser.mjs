// Paired browser / Express / Mongo test. Both the browser and payment
// provider are isolated, including a dropped confirmation after capture.
import assert from "node:assert/strict";
import {chromium} from "playwright";
import {startMarketplaceFixture} from "./marketplace-fixture.mjs";

const f=await startMarketplaceFixture();
let browser;
try {
  const invite=await f.S.createAccount(f.admin,{email:"paired-supplier@example.test",business:f.fixtures.business("Paired supplier"),terms:f.fixtures.terms});
  const activated=await f.S.activate(null,{code:invite.invitationCode,name:"Paired Supplier",password:"Fixture-Supplier-Only-123",acceptTerms:true,termsDigest:invite.account.termsDigest});
  const supplier=await f.User.findById(activated.user.id);
  const account=await f.S.M.Account.findById(invite.account.id);
  await f.S.setStatus(f.admin,account.id,{revision:account.__v,status:"active",reason:"Synthetic supplier approved for local tests."});
  let {listing}=await f.S.saveDraft(supplier,null,{draft:f.fixtures.draft});
  ({listing}=await f.S.submit(supplier,listing.id,{revision:listing.revision}));
  ({listing}=await f.S.review(f.admin,listing.id,{revision:listing.revision,decision:"published",reason:"Local synthetic product and test price reviewed.",prices:f.fixtures.prices.map(p=>({...p,customerUnitAmount:59900}))}));
  const product=listing.productId;
  browser=await chromium.launch({executablePath:process.env.GYMDROBE_CHROMIUM_PATH||undefined});
  for(const signedIn of [false,true]){
    for(const [method,paid,due] of [["cod-partial",59.90,539.10],["razorpay",599,0]]) {
      const stock=(await f.Product.findById(product)).variants.Black.M;
      const ordersBefore=await f.Order.countDocuments();
      const context=await browser.newContext({viewport:signedIn?{width:1366,height:900}:{width:390,height:844}});
      const requests=[];
      const opened=[];
      let page;
      try {
        await context.route("**/*",route=>new URL(route.request().url()).hostname==="127.0.0.1"?route.continue():route.abort());
        await context.exposeBinding("captureFixturePayment",(_source,id)=>f.gateway.capture(id));
        await context.addInitScript(({token})=>{
          if(token) localStorage.setItem("gymdrobe-auth-token",token);
          window.Razorpay=class {
            constructor(options){this.options=options;}
            on(_event,fn){this.failure=fn;}
            open(){
              window.fixtureGateway=this;
              window.dispatchEvent(new Event("fixture-gateway"));
            }
          };
        },{token:signedIn?f.token(f.customer):null});
        page=await context.newPage();page.setDefaultTimeout(30000);
        page.on("request",r=>{if(["POST","PUT"].includes(r.method()) && /\/payments\/(cod|razorpay)\/(order|verify)$/.test(new URL(r.url()).pathname)) requests.push(r);});
        await page.goto(f.url+"/product/"+product);
        await page.getByRole("button",{name:/^Colour Black/}).first().click();
        await page.getByRole("button",{name:/^Size M(,|$)/}).first().click();
        if (signedIn) {
          await page.getByRole("button", {name: /^Buy Now$/i}).first().click();
          await page.waitForURL(/checkout.*buy-now/);
        } else {
          await page.getByRole("button",{name:/Add to (Cart|Bag)/i}).first().click();
          await page.getByText("✓ Added to your bag").waitFor();
          await page.goto(f.url+"/checkout");
        }
        const radio=method==="cod-partial"?/COD with 10% advance/:/Online payment/;
        await page.getByRole("radio",{name:radio}).check();
        await page.locator(".gd-destination-loading").waitFor({state:"hidden"});
        if(await page.locator(".gd-selected-address").count()) await page.getByRole("button",{name:"Edit",exact:true}).click();
        for(const field of ["pincode","fullName","email","phone","addressLine","city","state"]){
          await page.locator('input[name="'+field+'"]').fill(f.fixtures.shippingAddress[field]);
        }
        await page.locator('input[name=locality]').fill("Test Office");
        await page.locator('input[name=district]').fill("Kozhikode");
        const submit=page.getByRole("button",{name:new RegExp("Pay.*"+paid+".*Place Order")});
        // Drop the first signed-in verification, then refresh to recover
        // from the original captured payment without opening another widget.
        if (signedIn) {
          await page.route("**/api/payments/**/verify", route =>
            route.abort("internetdisconnected"), { times: 1 });
        }
        await submit.click();
        {
          for(const action of ["cancel","fail","capture"]){
            await page.waitForFunction(()=>Boolean(window.fixtureGateway));
            opened.push(await page.evaluate(()=>window.fixtureGateway.options.order_id));
            const dropped = signedIn && action === "capture" ?
              page.waitForEvent("requestfailed", r => r.url().endsWith("/verify")) : null;
            await page.evaluate(async action=>{
              const widget=window.fixtureGateway;
              window.fixtureGateway=null;
              if(action==="capture"){
                const reply=await window.captureFixturePayment(widget.options.order_id);
                widget.options.handler(reply);
                widget.options.handler(reply);
              } else {
                if(action==="fail")widget.failure({error:{description:"Fixture declined"}});
                widget.options.modal.ondismiss();
              }
            },action);
            if (dropped) await dropped;
            if(action!=="capture"){
              assert.equal((await f.Product.findById(product)).variants.Black.M,stock);
              await page.getByRole("button",{name:"Resume payment"}).click();
            }
          }
          assert.equal(new Set(opened).size,1);
        }
        if (signedIn) {
          await page.waitForFunction(() => !window.fixtureGateway);
          await page.reload();
        }
        await page.waitForURL(/order-success/, { timeout: 35000 });
        assert.equal(await page.evaluate(()=>Boolean(window.fixtureGateway)), false);
        const tokens = requests.filter(r=>r.url().endsWith("/order")).map(r=>r.postDataJSON().checkoutToken);
        assert.ok(tokens[0]);
        assert.equal(new Set(tokens).size,1);
        const start=requests.find(r=>r.url().endsWith("/order"));
        const effect=requests.find(r=>r.url().endsWith("/verify"));
        const replay=await context.request.post(effect.url(),{data:effect.postDataJSON(),headers:await effect.allHeaders()});
        assert.ok(replay.ok(), "Expected the gateway replay to be idempotent");
        const [order]=await f.Order.find({checkoutToken:start.postDataJSON().checkoutToken});
        assert.equal(await f.Order.countDocuments(),ordersBefore+1);
        assert.equal(order.shippingAddress.locality,"Test Office");
        assert.equal(order.shippingAddress.district,"Kozhikode");
        assert.equal(order.payment.amountPaid,paid);
        assert.equal(order.payment.amountDue,due);
        assert.equal(order.pricing.finalTotal,599);
        assert.equal((await f.Product.findById(product)).variants.Black.M,stock-1);
        assert.equal(await f.S.M.Entitlement.countDocuments({order:order._id}),1);
        assert.equal(await f.S.M.Fulfilment.countDocuments({order:order._id}),1);
        console.log("PASS",JSON.stringify({signedIn,method,paid,due,orders:1,stockChange:-1,entitlements:1,fulfilments:1,replayed:true,gatewayActions:opened.length}));
      } catch(error){
        console.error("FAILED",signedIn,method);
        throw error;
      } finally {await context.close();}
    }
  }
} finally {await browser?.close();await f.close();}
