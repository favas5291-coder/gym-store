import assert from "node:assert/strict";
import {chromium} from "playwright";
import {startMarketplaceFixture} from "./marketplace-fixture.mjs";

process.env.VITE_STANDARD_COD_ENABLED="true";
process.env.STANDARD_COD_ENABLED="true";
process.env.STANDARD_COD_PINCODES="673001";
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
    for(const [method,paid,due] of [["cod",0,599],["cod-partial",99,500],["razorpay",599,0]]) {
      await f.Product.updateOne({_id:product},method==="cod-partial"?{$set:{codAdvancePaise:9900}}:{$unset:{codAdvancePaise:""}});
      const stock=(await f.Product.findById(product)).variants.Black.M;
      const ordersBefore=await f.Order.countDocuments();
      const context=await browser.newContext({viewport:{width:390,height:844}});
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
        page=await context.newPage();page.setDefaultTimeout(15000);
        page.on("request",r=>{if(["POST","PUT"].includes(r.method()) && /\/payments\/(cod|razorpay)\/(order|verify)$/.test(new URL(r.url()).pathname)) requests.push(r);});
        await page.goto(f.url+"/product/"+product);
        await page.getByRole("button",{name:"Colour Black",exact:true}).first().click();
        await page.getByRole("button",{name:"Size M",exact:true}).first().click();
        await page.getByRole("button",{name:/Add to (Cart|Bag)/i}).first().click();
        await page.getByText("✓ Added to your bag").waitFor();
        await page.goto(f.url+"/checkout");
        const radio=method==="cod"?/Cash on delivery/:method==="cod-partial"?/COD with an advance/:/Online payment/;
        await page.getByRole("radio",{name:radio}).check();
        for(const field of ["fullName","email","phone","addressLine","pincode","city","state"]){
          await page.locator('input[name="'+field+'"]').fill(f.fixtures.shippingAddress[field]);
        }
        const submit=page.getByRole("button",{name:method==="cod"?"Place cash-on-delivery order":new RegExp("Pay.*"+paid+".*Place Order")});
        await submit.click();
        if(method!=="cod"){
          for(const action of ["cancel","fail","capture"]){
            await page.waitForFunction(()=>Boolean(window.fixtureGateway));
            opened.push(await page.evaluate(()=>window.fixtureGateway.options.order_id));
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
            if(action!=="capture"){
              assert.equal((await f.Product.findById(product)).variants.Black.M,stock);
              await page.getByRole("button",{name:"Resume payment"}).click();
            }
          }
          assert.equal(new Set(opened).size,1);
        }
        await page.waitForURL(/order-success/);
        const start=requests.find(r=>r.url().endsWith("/order"));
        const effect=method==="cod"?start:requests.find(r=>r.url().endsWith("/verify"));
        const replay=await context.request.post(effect.url(),{data:effect.postDataJSON(),headers:await effect.allHeaders()});
        assert.ok(replay.ok(),JSON.stringify(await replay.json()));
        const [order]=await f.Order.find({checkoutToken:start.postDataJSON().checkoutToken});
        assert.equal(await f.Order.countDocuments(),ordersBefore+1);
        assert.equal(order.payment.amountPaid,paid);
        assert.equal(order.payment.amountDue,due);
        assert.equal(order.pricing.finalTotal,599);
        assert.equal((await f.Product.findById(product)).variants.Black.M,stock-1);
        assert.equal(await f.S.M.Entitlement.countDocuments({order:order._id}),1);
        assert.equal(await f.S.M.Fulfilment.countDocuments({order:order._id}),1);
        console.log("PASS",JSON.stringify({signedIn,method,paid,due,orders:1,stockChange:-1,entitlements:1,fulfilments:1,replayed:true,gatewayActions:opened.length}));
      } catch(error){
        console.error("FAILED",signedIn,method, page && (await page.locator("body").innerText()).slice(-2800));
        throw error;
      } finally {await context.close();}
    }
  }
} finally {await browser?.close();await f.close();}
