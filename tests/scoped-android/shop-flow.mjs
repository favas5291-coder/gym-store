import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { driveViewer } from './product-photo-viewer-android.mjs';
const repo=process.cwd();
const {chromium}=await import(pathToFileURL(path.join(repo,'node_modules/playwright/index.mjs')));
const {mockStorefront}=await import(pathToFileURL(path.join(repo,'tests/storefront-fixture.mjs')));
const android=process.argv.includes('--android');
const fixtureFile=process.env.QA_CATALOGUE_SNAPSHOT || new URL('../fixtures/shoppable/catalogue.json',import.meta.url);
const fixed=JSON.parse(await fs.readFile(fixtureFile));
const data={success:true,products:fixed.products,count:fixed.products.length};
const item=data.products.find(p=>p.id==='6ad2351ed8f991271e3d1a8b');assert.ok(item);
const dist=path.resolve(process.env.TEST_APP_DIST||'dist');
const origin='http://127.0.0.1:4197';
const out=process.env.TEST_ARTIFACTS || 'test-results/storefront-android';
await fs.mkdir(out,{recursive:true});
const record={sha:process.env.QA_APP_SHA,platform:android?'Android Chrome on Pixel 6 API 35 AVD':'Linux Chromium, mobile viewport',events:[]};
const say=(event,meta={})=>{record.events.push({time:new Date().toISOString(),event,...meta});console.log(event,JSON.stringify(meta));};
const types={'.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.woff2':'font/woff2','.webp':'image/webp','.json':'application/json','.webmanifest':'application/manifest+json','.html':'text/html','.txt':'text/plain'};
const server=http.createServer(async(req,res)=>{
  try {
    const url=new URL(req.url,origin);
    assert.equal(req.method,'GET');
    if(url.pathname==='/api/products'){res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify(data));}
    const target=path.resolve(dist,'.'+decodeURIComponent(url.pathname));
    assert.ok(target===dist||target.startsWith(dist+path.sep));
    let file=target;
    try{if((await fs.stat(file)).isDirectory())file=path.join(file,'index.html');}catch{
      if(path.extname(target))throw Error('missing asset');
      file=path.join(dist,'index.html');
    }
    const ext=path.extname(file);
    res.writeHead(200,{'Content-Type':types[ext]||'text/html','Cache-Control':'no-store'});
    res.end(await fs.readFile(file));
  }catch{res.writeHead(404);res.end();}
});
server.listen(4197,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
let browser,page,context,device,recorder;
try {
  if(android){
    device=await import('./qa-android-driver.mjs');
    recorder=await device.createAndroidRecorder(out);
    ({browser,page}=await device.launchChrome(origin+'/robots.txt'));
    context=page.context();
    record.androidRelease=execFileSync('adb',['shell','getprop','ro.build.version.release'],{encoding:'utf8'}).trim();
    record.device=execFileSync('adb',['shell','getprop','ro.product.model'],{encoding:'utf8'}).trim();
    await recorder.start('shopping');
  }else{
    browser=await chromium.launch({executablePath:process.env.GYMDROBE_CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
    context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2,ignoreHTTPSErrors:true});
    page=await context.newPage();
  }
  record.chrome=browser.version();
  record.userAgent=await page.evaluate(()=>navigator.userAgent);
  const api=await mockStorefront(context,data.products);
  if (process.env.QA_FROZEN_API) {
    const local = new URL(process.env.QA_FROZEN_API);
    assert.equal(local.hostname, '127.0.0.1');
    await context.route(url => url.origin === local.origin && /^\/api\/products(?:\/[a-f0-9]{24})?$/.test(url.pathname),
      route => route.request().method() === 'GET' ? route.continue() : route.abort());
  }
  // Fixture APIs intercept all services, including checkout writes. Photos retain
  // the real URLs selected by the app and use HTTPS on the public image hosts.
  await context.route(/^https:\/\/(?:coitonic\.com|assets\.adidas\.com|cdn\.shopify\.com)\//,r=>r.request().method()==='GET'?r.continue():r.abort());
  await context.route('**/api/products/admin**',r=>r.fulfill({json:{success:true,products:[],pages:1,total:0,categories:['Training'],brands:[],suppliers:[]}}));
  const authReads=[];
  await context.route('**/api/auth/me',async r=>{
    authReads.push(new Date().toISOString());
    await r.fulfill({json:{success:true,user:{id:'000000000000000000000121',name:'Fixture administrator',role:'admin'}}});
  });
  page.setDefaultTimeout(25000);
  await page.goto(origin+'/shop?gender=Men',{waitUntil:'domcontentloaded'});
  const card=page.locator('.gm-product-card').filter({has:page.getByRole('heading',{name:item.name,exact:true})}).first();
  await card.getByRole('button',{name:'Quick add '+item.name,exact:true}).waitFor();
  assert.ok((await card.innerText()).includes('₹699'));
  await page.getByRole('button',{name:/^Filters/}).first().click();
  const drawer=page.getByRole('dialog');
  const category=drawer.getByRole('checkbox',{name:/compression t-shirt/i}).first();
  await category.click();
  await page.waitForURL(url=>url.searchParams.get('category')==='Compression T-shirt');
  if(await drawer.isVisible()) await drawer.getByRole('button',{name:/Show \d+ products?/i}).click();
  await drawer.waitFor({state:'hidden'});
  assert.ok(new URL(page.url()).searchParams.get('category'));
  const shopUrl=page.url();
  await card.locator('a.gm-product-image').click();
  await page.waitForURL('**/product/'+item.id);
  await page.getByRole('heading',{level:1,name:item.name,exact:true}).waitFor();
  await page.goBack();
  assert.equal(page.url(),shopUrl);
  await card.getByRole('button',{name:'Quick add '+item.name,exact:true}).click();
  const quick=page.getByRole('dialog');
  await quick.getByRole('button',{name:'Size M',exact:true}).click();
  await quick.getByRole('button',{name:/Add to (Cart|Bag)/i}).click();
  await quick.waitFor({state:'hidden'});
  await page.goto(origin+'/cart',{waitUntil:'domcontentloaded'});
  await page.getByText(item.name,{exact:true}).first().waitFor();
  await page.locator('.cart-checkout').click();
  await page.waitForURL('**/checkout');
  await page.getByLabel('Pincode',{exact:true}).fill('673001');
  await page.waitForFunction(()=>document.querySelector('.price-summary')?.textContent?.includes('₹'));
  await page.screenshot({path:path.join(out,'checkout.png')});
  say('Filtered the Men collection, opened the ₹699 product, restored filters on Back, quick-added size M, reviewed the bag and reached guest checkout');
  assert.equal(api.requests.filter(r=>/razorpay\/(order|verify)/.test(r.path)).length,0);
  if(recorder){
    await recorder.stop(); await recorder.start('gallery-gestures');
    await page.bringToFront();
    await driveViewer(page,origin,path.join(out,'viewer'));
    say('Android touch verified fullscreen photo, pinch, pan, swipe, Close and Back');
    await recorder.stop();await recorder.start('unsaved-admin-product');
  }
  await page.evaluate(()=>localStorage.setItem('gymdrobe-auth-token','gymdrobe-disposable-test-token'));
  await page.goto(origin+'/admin/products');
  await page.getByRole('button',{name:'+ Add product'}).click();
  const field=page.getByLabel('Product name').first();
  await field.fill('Unsaved Android switch fixture');
  const element=await field.elementHandle();
  const before=authReads.length;
  if(android){
    // Playwright emulates a focused tab over CDP. Let Android report the
    // real lifecycle while the Settings activity covers the browser.
    const lifecycle=await context.newCDPSession(page);
    await lifecycle.send('Emulation.setFocusEmulationEnabled',{enabled:false});
    await page.evaluate(()=>{
      window.fixtureLifecycle=[];
      for(const type of ['focus','blur','pageshow','visibilitychange']) {
        const target=type==='visibilitychange'?document:window;
        target.addEventListener(type,()=>window.fixtureLifecycle.push({type,visibility:document.visibilityState,at:Date.now()}));
      }
    });
    await device.switchToSettings();
    await sleep(5000);
    await device.returnToChrome(origin+'/admin/products');
  }else{
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  }
  const end=Date.now()+10000;
  while(Date.now()<end&&authReads.length===before)await sleep(100);
  const retained=await field.inputValue();
  say('Observed editor after return',{fieldRetained:retained==='Unsaved Android switch fixture',authReads,events:await page.evaluate(()=>window.fixtureLifecycle||[])});
  assert.ok(authReads.length>before,'Returning to GymDrobe did not revalidate the account');
  assert.equal(await element.evaluate(el=>el.isConnected&&el.value),'Unsaved Android switch fixture');
  assert.equal(await field.inputValue(),'Unsaved Android switch fixture');
  assert.equal(api.requests.filter(r=>r.method==='POST'&&r.path==='/api/products').length,0);
  await page.screenshot({path:path.join(out,'unsaved-draft.png')});
  say('Verified unsaved form retained after foreground revalidation',{authChecksBefore:before,authChecksAfter:authReads.length,appSwitch:android?'Chrome → Android Settings → Chrome':'synthetic focus event'});
  record.passed=true;
} catch(error) {
  record.passed=false;record.error=String(error);
  console.error(error);
  if(page&&!page.isClosed()){await page.screenshot({path:path.join(out,'failure.png')}).catch(()=>{});await fs.writeFile(path.join(out,'visible.txt'),await page.locator('body').innerText({timeout:2000}).catch(()=>''));}
  process.exitCode=1;
} finally {
  if(recorder)await recorder.finish().catch(e=>{console.error(e);process.exitCode=1;});
  await fs.writeFile(path.join(out,'journey.json'),JSON.stringify(record,null,2)+'\n');
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
}
