import assert from "node:assert/strict";
import {execFileSync, spawn} from "node:child_process";
import {once} from "node:events";
import {appendFile, mkdir, stat, writeFile} from "node:fs/promises";
import path from "node:path";
import {setTimeout as wait} from "node:timers/promises";
import {chromium} from "playwright";

const chrome = "com.android.chrome";
const fixtureOrigin = "http://127.0.0.1:4197";
let out = "test-results/paired-android";
let connection, initialized = false, terminatedPid;

function adb(...args) {
  return execFileSync("adb", args, {encoding:"utf8", timeout:20000, maxBuffer:12*1024*1024}).trim();
}
async function event(action, detail={}) {
  const entry = {at:new Date().toISOString(), action, ...detail};
  await mkdir(out,{recursive:true});
  await appendFile(path.join(out,"android-events.jsonl"),JSON.stringify(entry)+"\n");
  console.log("Android", JSON.stringify(entry));
}
async function until(description, check, timeout=15000) {
  const end = Date.now()+timeout;
  let last;
  do {
    try { const value=await check(); if(value)return value; }
    catch(error){last=error;}
    await wait(200);
  } while(Date.now()<end);
  throw new Error("Timed out waiting for "+description+(last ? ": "+last.message : ""));
}
function pid(name) {
  // Android's pidof exits 1 for a process that has stopped.
  return adb("shell", "pidof "+name+" || true").split(/\s+/).filter(Boolean);
}
function focusedWindow() {
  const state=adb("shell","dumpsys","window");
  const current=state.split("\n").find(line=>line.includes("mCurrentFocus=Window{"));
  return current?.trim() || resumedActivity();
}
function resumedActivity() {
  const state=adb("shell","dumpsys","activity","activities");
  return state.split("\n").find(line=>/topResumedActivity=|mResumedActivity:/.test(line))?.trim() || "";
}
async function foreground(pkg) {
  return until(pkg+" in the foreground",()=>{const current=focusedWindow();return current.includes(pkg+"/") ? current : false;});
}
function checkedURL(raw) {
  const url=new URL(raw);
  assert.equal(url.origin,fixtureOrigin,"Expected the paired synthetic fixture");
  assert.equal(url.username+url.password,"");
  return url.href;
}

async function prepare() {
  if(initialized)return;
  assert.equal(adb("shell","getprop","ro.kernel.qemu"),"1","Requires a disposable Android emulator");
  assert.match(adb("shell","pm","path",chrome),/^package:/);
  adb("shell","input","keyevent","KEYCODE_WAKEUP");
  adb("shell","wm","dismiss-keyguard");
  adb("shell","svc","power","stayon","true");
  adb("shell","settings","put","system","screen_off_timeout","3600000");
  adb("shell","am","set-debug-app","--persistent",chrome);
  const pin=process.env.GYMDROBE_TEST_CERT_PIN;
  if(pin)assert.match(pin,/^[a-zA-Z0-9+/=]+$/);
  const certFlag=pin ? " --ignore-certificate-errors-spki-list="+pin : "";
  adb("shell","echo 'chrome --no-first-run --disable-fre --disable-default-browser-promo"+certFlag+"' > /data/local/tmp/chrome-command-line");
  adb("reverse","tcp:4197","tcp:4197");
  adb("forward","tcp:9244","localabstract:chrome_devtools_remote");
  await event("emulator ready",{model:adb("shell","getprop","ro.product.model"),sdk:adb("shell","getprop","ro.build.version.sdk"),chromeVersion:adb("shell","dumpsys","package",chrome).match(/versionName=([^\s]+)/)?.[1]});
  initialized=true;
}

// A CDP page can be ready behind Chrome's own first-run/notification UI.
async function clearStartupDialog() {
  const remote="/sdcard/paired-android-startup.xml";
  let dumped;
  try { dumped=adb("shell","uiautomator","dump","--compressed",remote); }
  catch { return false; }
  if(!dumped.includes("dumped to"))return false;
  const xml=adb("shell","cat",remote);
  const nodes=(xml.match(/<node\b[^>]+>/g)||[]).map(n=>Object.fromEntries([...n.matchAll(/([a-z-]+)="([^"]*)"/g)].map(m=>[m[1],m[2]])));
  const launcherANR=nodes.some(n=>/Launcher.*responding/.test(n.text));
  const target=nodes.find(n=>n.package===chrome && /^(?:No thanks|Not now|Use without an account|Use Chrome without an account|Accept &amp; continue)$/i.test(n.text||n["content-desc"]))
    || nodes.find(n=>n.package==="com.google.android.permissioncontroller" && /permission_deny_button$/.test(n["resource-id"]))
    || (launcherANR && nodes.find(n=>n.text==="Close app"));
  if(!target)return false;
  const box=target.bounds.match(/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/);
  if(!box)return false;
  adb("shell","input","tap",String(Math.floor((+box[1]+ +box[3])/2)),String(Math.floor((+box[2]+ +box[4])/2)));
  await event("dismissed emulator startup dialog",{label:target.text||target["content-desc"]});
  await wait(400);
  return true;
}
async function attach() {
  if(connection?.isConnected())return connection;
  connection=await until("Chrome debugger",async()=>{
    try {return await chromium.connectOverCDP("http://127.0.0.1:9244",{timeout:1600});}
    catch {await clearStartupDialog();return false;}
  },45000);
  return connection;
}
async function currentPage(url, browser) {
  return until("existing Chrome tab for "+new URL(url).pathname,()=>browser.contexts().flatMap(context=>context.pages()).find(page=>!page.isClosed() && page.url()===url));
}
export async function launchChrome(raw) {
  const url=checkedURL(raw);
  await prepare();
  adb("shell","am","start","-W","-a","android.intent.action.VIEW","-d",url,"-p",chrome);
  const browser=await attach();
  for(let attempt=0;attempt<4 && await clearStartupDialog();attempt++) {}
  const focused=await foreground(chrome);
  assert.doesNotMatch(focused,/FirstRunActivity|FreActivity/i,"Chrome onboarding still covers the fixture");
  // Dismissing first run can leave the first tab on chrome://newtab.
  const context=browser.contexts()[0];
  let page=context.pages().find(tab=>tab.url()===url);
  if(!page){page=context.pages().find(tab=>!tab.isClosed()) || await context.newPage();await page.goto(url,{waitUntil:"domcontentloaded"});}
  await page.bringToFront();
  const mainPid=await until("Chrome main process",()=>pid(chrome)[0]);
  if(terminatedPid)assert.notEqual(mainPid,terminatedPid,"Chrome must have a new primary process after force-stop");
  await event(terminatedPid ? "relaunched Chrome after termination" : "Chrome launched",{pid:mainPid,path:new URL(url).pathname});
  terminatedPid=undefined;
  return {browser,page};
}
export async function switchToSettings() {
  await prepare();
  await foreground(chrome);
  adb("shell","am","start","-W","-a","android.settings.SETTINGS");
  const activity=await foreground("com.android.settings");
  await event("switched to Android Settings",{activity});
  return {activity,at:Date.now()};
}
export async function returnToChrome(raw) {
  const url=checkedURL(raw);
  const previousActivity=await foreground("com.android.settings");
  adb("shell","input","keyevent","KEYCODE_BACK");
  try {await until("previous Chrome activity",()=>focusedWindow().includes(chrome+"/"),3000);}
  catch {adb("shell","am","start","-W","-a","android.intent.action.MAIN","-c","android.intent.category.LAUNCHER","-n",chrome+"/com.google.android.apps.chrome.Main");}
  const activity=await foreground(chrome);
  const browser=await attach();
  const page=await currentPage(url,browser);
  await page.bringToFront();
  await event("resumed existing Chrome tab",{previousActivity,activity,pid:pid(chrome)[0],path:new URL(url).pathname});
  return {browser,page};
}
export async function terminateChrome() {
  await prepare();
  const previousPid=pid(chrome)[0];
  assert.ok(previousPid,"Chrome must be running before forced termination");
  adb("shell","am","force-stop",chrome);
  await until("Chrome primary process exit",()=>!pid(chrome).length && !adb("shell","ps","-A","-o","PID,NAME").split("\n").some(line=>line.trim().split(/\s+/)[0]===previousPid));
  terminatedPid=previousPid;
  connection=undefined;
  const stoppedAt=new Date().toISOString();
  await event("force-stopped Chrome and verified the old PID exited",{previousPid,stoppedAt,activity:resumedActivity()});
  return {previousPid,stoppedAt};
}

export async function createAndroidRecorder(directory) {
  out=directory;
  await mkdir(out,{recursive:true});
  const clips=[];
  let active, sequence=0;
  const manifest=path.join(out,"recording.json");
  async function saveManifest() {
    await writeFile(manifest,JSON.stringify({recording:"Android emulator screenrecord, active stages only",clips},null,2)+"\n");
  }
  async function record(state) {
    do {
      const name=String(++sequence).padStart(2,"0")+"-"+state.label+".mp4";
      const remote="/sdcard/paired-"+name;
      const startedAt=new Date();
      const proc=spawn("adb",["shell","screenrecord","--time-limit","120","--size","540x1168","--bit-rate","2000000",remote],{stdio:["ignore","ignore","inherit"]});
      state.proc=proc;
      const [code]=await once(proc,"close");
      state.proc=null;
      assert.ok(code===0 || state.stopping,"Android screenrecord exited with "+code);
      const endedAt=new Date();
      const file=path.join(out,name);
      adb("pull",remote,file);
      assert.ok((await stat(file)).size>1024,"Empty Android video "+name);
      const duration=Number(execFileSync("ffprobe",["-v","error","-show_entries","format=duration","-of","csv=p=0",file],{encoding:"utf8"}).trim());
      assert.ok(duration>0,"Unreadable Android video "+name);
      adb("shell","rm","-f",remote);
      const previous=clips.at(-1);
      clips.push({name,label:state.label,startedAt:startedAt.toISOString(),endedAt:endedAt.toISOString(),videoSeconds:duration,gapSincePreviousMs:previous?startedAt-Date.parse(previous.endedAt):0});
      await saveManifest();
    } while(!state.stopping);
  }
  async function start(label) {
    assert.ok(!active,"Stop the previous recording segment first");
    assert.match(label,/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,75}$/);
    await prepare();
    const state=active={label,stopping:false,proc:null,error:null};
    state.done=record(state).catch(e=>{state.error=e;});
    await until("emulator screen recording",()=>{if(state.error)throw state.error;return !!pid("screenrecord").length;});
    await wait(450);
  }
  async function stop() {
    if(!active)return;
    const state=active;
    state.stopping=true;
    if(state.proc && state.proc.exitCode===null) {
      // This emulator is dedicated to this journey. Signal only screenrecord.
      for(const processId of pid("screenrecord"))adb("shell","kill","-2",processId);
    }
    await state.done;
    active=null;
    if(state.error)throw state.error;
  }
  async function finish() {
    await stop();
    assert.ok(clips.length,"No Android recording segments completed");
    const list=path.join(out,"clips.ffconcat");
    await writeFile(list,"ffconcat version 1.0\n"+clips.map(c=>"file '"+c.name+"'").join("\n")+"\n");
    const video=path.join(out,"add-product-recovery.mp4");
    execFileSync("ffmpeg",["-nostdin","-v","error","-y","-f","concat","-safe","1","-i",list,"-c","copy","-movflags","+faststart",video],{timeout:90000});
    assert.ok((await stat(video)).size>1024);
    return {video,manifest,clips};
  }
  return {start,stop,finish};
}
