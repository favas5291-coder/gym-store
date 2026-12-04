import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {setTimeout as delay} from "node:timers/promises";
import {parseStringPromise} from "xml2js";
import {chromium} from "playwright";
import {startSupplierFixture} from "./mobile-supplier-fixture.mjs";
const out = "test-results/installed-android";
fs.mkdirSync(out, {recursive:true});
const port = 4266, dist = path.resolve("dist"), pkg = "com.android.chrome";
let counter = 0;
const adb = (...args) => execFileSync("adb", args, {encoding:"utf8", timeout:22000}).trim();
const shot = name => fs.writeFileSync(out+"/"+name+".png",execFileSync("adb",["exec-out","screencap","-p"],{maxBuffer:16000000}));
const types = {"":"text/html",".txt":"text/plain",".js":"application/javascript",".css":"text/css",".html":"text/html",".png":"image/png",".json":"application/json",".svg":"image/svg+xml",".webmanifest":"application/manifest+json",".woff2":"font/woff2",".webp":"image/webp"};
let updatedWorker=false;
const fixture = await startSupplierFixture(port, (req,res) => {
  const pathname = new URL(req.url,"http://localhost").pathname;
  if (pathname.startsWith("/api/")) return false;
  if (updatedWorker && pathname==="/sw.js") {
    res.setHeader("Content-Type","application/javascript");
    res.setHeader("Cache-Control","no-store");
    const script=fs.readFileSync(path.join(dist,"sw.js"),"utf8");
    res.end(script.replace(/gymdrobe-offline-([a-f0-9]+)/,"gymdrobe-offline-$1-android-update-test"));
    return true;
  }
  let file = path.resolve(dist,"."+pathname);
  if (!file.startsWith(dist+"/") || !fs.existsSync(file) || !fs.statSync(file).isFile()) file = path.join(dist,"index.html");
  res.setHeader("Content-Type",types[path.extname(file)]||"application/octet-stream");
  res.setHeader("Cache-Control","no-cache");
  fs.createReadStream(file).pipe(res); return true;
});
const production = process.env.PWA_INSTALL_TARGET === "production";
const url=production ? "https://www.gymdrobe.com" : fixture.url;
async function ui(){
  const file="/sdcard/gym-pwa-"+(++counter)+".xml";
  const result=adb("shell","uiautomator","dump","--compressed",file);
  if (!result.includes("dumped to")) { console.log("Android UI starting:",result);return []; }
  const xml=adb("shell","cat",file);
  fs.writeFileSync(out+"/"+(++counter)+".xml",xml);
  const flat=[];
  function walk(nodes){for(const node of nodes||[]){flat.push(node.$);walk(node.node);}}
  walk((await parseStringPromise(xml)).hierarchy.node);
  return flat;
}
async function tap(match, label, tries=4) {
  for(let i=0;i<tries;i++){
    const nodes=await ui();
    const n=nodes.find(match);
    if(n){const [left,top,right,bottom]=n.bounds.match(/\d+/g).map(Number);adb("shell","input","tap",String(Math.round((left+right)/2)),String(Math.round((top+bottom)/2)));console.log("Tapped",label,n.text,n["content-desc"]);await delay(800);return true;}
    await delay(550);
  }
  return false;
}
const labels = re => n => re.test(n.text) || re.test(n["content-desc"]);
let browser;
async function connect(){
  for(let n=0;n<25;n++){
    try{browser=await chromium.connectOverCDP("http://127.0.0.1:9245",{timeout:6000});return;}catch(error){if(n===24)throw error;
      await tap(labels(/^No thanks$/i),"dismiss Chrome onboarding while attaching",1);
      await delay(500);}
  }
}
async function standalonePage(route) {
  if(!browser?.isConnected())await connect();
  for(let i=0;i<30;i++){
    for(const ctx of browser.contexts())for(const page of ctx.pages()){
      try{if(await page.evaluate(({url,route})=>location.origin === url && (!route || location.pathname === route) && matchMedia("(display-mode: standalone)").matches,{url,route}))return page;}catch{}
    }
    await delay(400);
  }
  throw new Error("Launcher did not expose a standalone GymDrobe surface; inspect launcher and dumpsys evidence");
}
try {
  assert.equal(adb("shell","getprop","ro.kernel.qemu"),"1");
  adb("shell","wm","size","780x1688");
  adb("shell","wm","density","320");
  adb("reverse","tcp:"+port,"tcp:"+port);adb("forward","tcp:9245","localabstract:chrome_devtools_remote");
  adb("shell","am","set-debug-app","--persistent",pkg);
  adb("shell","echo 'chrome --no-first-run --disable-fre --disable-default-browser-promo' > /data/local/tmp/chrome-command-line");
  adb("shell","am","start","-W","-a","android.intent.action.VIEW","-p",pkg,"-d",url+"/robots.txt");
  await delay(2500);
  await tap(labels(/^No thanks$/i),"dismiss Chrome notification onboarding",3);
  await connect();
  const page=browser.contexts()[0].pages()[0]||await browser.contexts()[0].newPage();
  await page.goto(url+"/install");
  await page.waitForFunction(async()=>Boolean((await navigator.serviceWorker.getRegistration())?.active),{},{timeout:35000});
  assert.equal(await page.evaluate(()=>matchMedia("(display-mode: standalone)").matches),false);
  shot("01-before");
  assert.ok(await tap(n=>n["resource-id"]?.endsWith("/menu_button") || /More options|Customize and control Google Chrome/.test(n["content-desc"]),"Chrome menu"));
  if(!await tap(labels(/^(Install app|Add to Home screen)$/i),"install",1)){
    adb("shell","input","swipe","420","1750","420","500","380");
    assert.ok(await tap(labels(/^(Install app|Add to Home screen)$/i),"install"));
  }
  shot("02-install");
  const installed=await tap(n => n.clickable === "true" && (n["resource-id"]?.endsWith("/positive_button") || (n.class === "android.widget.Button" && /^(Install|Add)$/i.test(n.text))), "confirm installation");
  assert.ok(installed,"No installation confirmation control");
  const pinned=await tap(n => n.clickable === "true" && /^(Add automatically|Add to Home screen)$/i.test(n.text) && n.package !== pkg,"pin home icon",2);
  for (let attempt=0; attempt<(pinned ? 1 : 18); attempt++) {
    await delay(5000);
    if (adb("shell","pm","list","packages").includes("org.chromium.webapk")) break;
  }
  shot("02-post-install");
  const logs=execFileSync("adb",["logcat","-d","-t","5000","-v","brief"],{encoding:"utf8",maxBuffer:16000000});
  fs.writeFileSync(out+"/installer.log", logs.split("\n").filter(line=>/webapk|shortcutmanager|webapp.activity|webapp.install|packageinstaller/i.test(line)).join("\n"));
  adb("shell","cmd","statusbar","expand-notifications");await delay(1000);
  await ui();shot("02-notifications");adb("shell","cmd","statusbar","collapse");
  adb("shell","input","keyevent","KEYCODE_HOME");
  await delay(2000);
  shot("03-launcher");
  let found=false;
  for(let i=0;i<4 && !found;i++){
    found=await tap(labels(/^GymDrobe$/i),"GymDrobe home icon",1);
    if(!found)adb("shell","input","swipe","700","650","100","650","420");
  }
  if (!found) {
    const webapk=adb("shell","pm","list","packages").split("\n").find(line=>line.startsWith("package:org.chromium.webapk."));
    assert.ok(webapk, "No GymDrobe shortcut or WebAPK after waiting for installation");
    adb("shell","am","start","-W","-a","android.intent.action.MAIN","-c","android.intent.category.LAUNCHER","-p",webapk.slice(8));
  }
  let app=await standalonePage();
  shot("04-standalone");
  if (production) {
    fs.writeFileSync(out+"/result.json",JSON.stringify({success:true,origin:url,chrome:browser.version(),standalone:true,homeIcon:found},null,2));
  } else {
  await app.evaluate(()=>localStorage.setItem("gymdrobe-auth-token","fixture-install-user"));
  await app.evaluate(()=>setTimeout(()=>location.assign("/supplier/new"),20));
  app=await standalonePage("/supplier/new");
  const name=app.getByLabel("Product name",{exact:true});
  await name.fill("Black training tee installed PWA test");
  await app.getByLabel("Upload product photos").setInputFiles({name:"fixture.png",mimeType:"image/png",buffer:fs.readFileSync("public/brand/gymdrobe-wordmark-green.png")});
  await app.getByAltText("Product photo 1",{exact:true}).waitFor();
  await app.getByText("Draft saved on this device.",{exact:true}).waitFor();
  await app.evaluate(()=>setTimeout(()=>location.assign("/install"),20));
  app=await standalonePage("/install");
  await app.getByRole("heading",{name:"Your next workout. One tap away."}).waitFor();
  updatedWorker=true;
  await app.evaluate(async()=>{await (await navigator.serviceWorker.getRegistration()).update();});
  await app.waitForFunction(async()=>Boolean((await navigator.serviceWorker.getRegistration()).waiting));
  await app.getByRole("button",{name:"Update GymDrobe"}).click();
  await app.waitForFunction(async()=>(await caches.keys()).some(key=>key.endsWith("-android-update-test")));
  await app.evaluate(()=>setTimeout(()=>location.assign("/supplier/new"),20));
  app=await standalonePage("/supplier/new");
  await app.getByRole("button",{name:"Resume draft"}).click();
  assert.equal(await name.inputValue(),"Black training tee installed PWA test");
  assert.equal(await app.locator(".mp-gallery figure").count(),1);
  assert.ok(await app.evaluate(()=>matchMedia("(display-mode: standalone)").matches));
  assert.equal(fixture.uploadCount(),1);
  fs.writeFileSync(out+"/result.json",JSON.stringify({success:true,chrome:browser.version(),standalone:true,uploaded:1,test:"Confirmed Home icon, standalone display, saved draft recovered after explicit service-worker update"},null,2));
  shot("05-recovered");
  }
}catch(error){
  console.error("Install probe failed",error);
  throw error;
}finally{
  shot("last");fs.writeFileSync(out+"/packages.txt",adb("shell","pm","list","packages").split("\n").filter(x=>/webapk|chrome/i.test(x)).join("\n"));fs.writeFileSync(out+"/shortcuts.txt",adb("shell","dumpsys","shortcut"));
  await browser?.close();await fixture.server.close();
}
