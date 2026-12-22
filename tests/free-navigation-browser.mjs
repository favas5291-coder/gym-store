import assert from 'node:assert/strict';
import {startStorefrontFixture,mockStorefront,fixtureProductId} from './storefront-fixture.mjs';
const {chromium,webkit}=await import(process.env.GYMDROBE_PLAYWRIGHT_MODULE||'playwright');
process.env.VITE_API_URL='http://127.0.0.1:4238/api';
const f=await startStorefrontFixture(4238);
try{for(const engine of [chromium,webkit]){
 const browser=await engine.launch({headless:true});
 try{const context=await browser.newContext();await mockStorefront(context,f.products);const page=await context.newPage();
 for(const width of [320,360,390,414,430,480,768,1024,1280]){
  await page.setViewportSize({width,height:844});await page.goto(f.url+'/categories');await page.getByRole('heading',{name:'Shop by category',exact:true}).waitFor();
  const nav=page.getByRole('navigation',{name:'Shopping navigation'});assert.equal(await nav.isVisible(),width<1024);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.equal(await page.getByRole('button',{name:'Search by photo',exact:true}).count(),0);
  if(width<1024){const links=await nav.getByRole('link').all();assert.equal(links.length,4);for(const link of links){const b=await link.boundingBox();assert.ok(b.width>=44&&b.height>=44);}assert.deepEqual(await nav.getByRole('link').allTextContents(),['Offers','Home','Play','Account']);}
 }
 await page.setViewportSize({width:390,height:844});
 for(const label of ['Home','Offers','Play','Account']){await page.getByRole('navigation',{name:'Shopping navigation'}).getByRole('link',{name:label,exact:true}).click();await page.reload();assert.equal(await page.getByRole('navigation',{name:'Shopping navigation'}).getByRole('link',{name:label,exact:true}).getAttribute('aria-current'),'page');}
 await page.goto(f.url + '/');
 await page.getByRole('link',{name:'Shop',exact:true}).first().click();
 await page.getByRole('heading',{name:'Shop by category',exact:true}).waitFor();
 await page.getByRole('link',{name:'Wishlist, 0 saved items',exact:true}).click();
 await page.getByRole('link',{name:'Wishlist, 0 saved items',exact:true}).and(page.locator('[aria-current=page]')).waitFor();
 await page.getByRole('link',{name:'Shopping bag, 0 items',exact:true}).click();
 await page.getByRole('link',{name:'Shopping bag, 0 items',exact:true}).and(page.locator('[aria-current=page]')).waitFor();
 await page.goto(f.url+`/product/${fixtureProductId}`);
 await page.getByRole('button',{name:'Colour Black',exact:true}).first().click();await page.getByRole('button',{name:'Size M',exact:true}).first().click();
 await page.getByRole('button',{name:/Add to (Cart|Bag)/i}).first().click();
 await page.getByRole('link',{name:'Shopping bag, 1 items',exact:true}).waitFor();
 await page.goto(f.url+'/cart');await page.getByRole('combobox',{name:'Quantity for Gym Training T-Shirt'}).selectOption('2');
 await page.getByRole('link',{name:'Shopping bag, 2 items',exact:true}).waitFor();
 await page.reload();await page.getByRole('link',{name:'Shopping bag, 2 items',exact:true}).waitFor();
 console.log(engine.name()+' free navigation passed');
 }finally{await browser.close();}
}}finally{await f.server.close();}
