import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startMarketplaceFixture } from "./marketplace-fixture.mjs";

const fixture = await startMarketplaceFixture();
let browser;
try {
  const { S, fixtures, admin } = fixture;
  const invited = await S.createAccount(admin, {
    email: "review-draft@example.test", business: fixtures.business("Review fixture"), terms: fixtures.terms,
  });
  const activated = await S.activate(null, {
    code: invited.invitationCode, name: "Review fixture supplier",
    password: "Synthetic-Supplier-123", acceptTerms: true, termsDigest: invited.account.termsDigest,
  });
  const supplier = await fixture.User.findById(activated.user.id);
  const account = await S.M.Account.findById(invited.account.id);
  await S.setStatus(admin, String(account._id), { revision: account.__v, status: "active", reason: "Fixture supplier confirmed." });
  const first = (await S.saveDraft(supplier, null, { draft: fixtures.draft })).listing;
  const submitted = (await S.submit(supplier, first.id, {revision:first.revision})).listing;
  const second = (await S.saveDraft(supplier, null, { draft: {...fixtures.draft, name:"Second fixture listing"} })).listing;
  const otherAdmin = await fixture.User.create({
    name:"Second fixture admin", email:"review-admin@example.test", password:"Synthetic-Admin-123", role:"admin",
  });
  browser = await chromium.launch({headless:true});
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  let reviewWrites = 0;
  page.on("request", req => {
    if (req.method() === "POST" && req.url().endsWith("/review")) reviewWrites++;
  });
  const field = label => page.getByLabel(label,{exact:true});
  const resume = page.getByRole("button",{name:"Resume draft"});
  const title = field("Customer-facing product name");
  async function open(listing, actor = admin) {
    await page.goto(fixture.url);
    await page.evaluate(value => localStorage.setItem("gymdrobe-auth-token",value),fixture.token(actor));
    await page.goto(fixture.url + "/admin/marketplace/reviews/" + listing.id);
    await title.waitFor();
  }
  await open(submitted);
  await title.fill("Edited public product name");
  await field("Customer-facing description").fill("Edited public product description");
  await field("Packaged weight (grams)").fill("320");
  await field("Package width (cm)").fill("18");
  await field("Return conditions").fill("Keep the tags attached.");
  await field("Review decision").selectOption("changes-requested");
  await field("Required feedback / price-change reason").fill("Private approval reason");
  await field("Customer selling price ₹ (tax inclusive)").fill("560");
  await field("COD advance per unit (₹)").fill("99");
  await field("Optional existing coupon to preview").fill("SYNTHETIC");
  await page.getByText("Draft saved on this device.",{exact:true}).waitFor();

  // Read back the authenticated account's encrypted journal and verify the
  // entire allowlist, including nested shipping fields. No price/decision
  // should reach storage even if those inputs were edited after a text field.
  const saved = await page.evaluate(async ({adminId,id}) => {
    const { getEditorDraftKey } = await import("/src/services/authApi.js");
    const { openEditorJournal } = await import("/src/utils/editorJournal.js");
    const { key } = await getEditorDraftKey(localStorage.getItem("gymdrobe-auth-token"));
    const scope = JSON.stringify([adminId,"admin","marketplace-admin-listing-content",id]);
    return (await openEditorJournal(scope,key)).value;
  },{adminId:String(admin._id),id:submitted.id});
  assert.deepEqual(saved, {version:submitted.revision, value: {
    name:"Edited public product name", description:"Edited public product description",
    shipping:{weightGrams:320,dimensionsCm:{...fixtures.draft.dimensionsCm,width:18},
      returnsEligible:fixtures.draft.returnsEligible,returnConditions:"Keep the tags attached."},
  }});
  await open(submitted,otherAdmin);
  assert.equal(await title.inputValue(),fixtures.draft.name);
  assert.equal(await resume.count(),0);
  await open(second);
  assert.equal(await title.inputValue(),"Second fixture listing");
  assert.equal(await resume.count(),0);
  await open(submitted);
  await resume.click();
  assert.equal(await title.inputValue(),saved.value.name);
  assert.equal(await field("Packaged weight (grams)").inputValue(),"320");
  assert.equal(await field("Required feedback / price-change reason").inputValue(),"");
  assert.equal(await field("Review decision").inputValue(),"published");
  assert.equal(await field("Customer selling price ₹ (tax inclusive)").inputValue(),"");
  assert.equal(await field("COD advance per unit (₹)").inputValue(),"");
  assert.equal(await field("Optional existing coupon to preview").inputValue(),"");

  await open(second);
  await title.fill("Older local title");
  await page.getByText("Draft saved on this device.",{exact:true}).waitFor();
  const updated = (await S.saveDraft(supplier,second.id,{
    revision:second.revision,draft:{...fixtures.draft,name:"Newer supplier title"},
  })).listing;
  await page.reload();
  await resume.click();
  await page.getByRole("alert").filter({hasText:"This listing changed"}).waitFor();
  assert.equal(await page.getByRole("button",{name:"Save review decision"}).isDisabled(),true);
  await page.getByRole("button",{name:"Use latest listing details"}).click();
  await page.getByRole("button",{name:"Use latest listing details"}).waitFor({state:"hidden"});
  assert.equal(await title.inputValue(),updated.draft.name);
  await page.reload();
  await title.waitFor();
  assert.equal(await title.inputValue(),updated.draft.name);
  assert.equal(await resume.count(),0);
  assert.equal((await S.M.Listing.findById(submitted.id)).status,"submitted");
  assert.equal((await S.M.Listing.findById(second.id)).__v,updated.revision);
  assert.equal(await S.M.Audit.countDocuments({action:"listing-review"}),0);
  assert.equal(reviewWrites,0);
  console.log("PASS listing review recovers customer-facing fields, isolates account and listing, and preserves newer supplier edits without a review write.");
} finally {
  await browser?.close();
  await fixture.close();
}
