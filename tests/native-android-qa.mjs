import {execFileSync,spawn} from "node:child_process";
import fs from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
const out=process.env.GYM_RECORD_OUT || "test-results/native-android", pkg="com.gymdrobe.app", events=[];
fs.mkdirSync(out,{recursive:true});
const adb=(...args)=>execFileSync("adb",args,{encoding:"utf8",timeout:20000}).trim();
const shot=name=>fs.writeFileSync(out+"/"+name+".png",execFileSync("adb",["exec-out","screencap","-p"],{maxBuffer:16000000}));
async function stage(word) {
  for(let i=0;i<75;i++){
    const pid=adb("shell","pidof",pkg);
    try {
      adb("forward","tcp:9335","localabstract:webview_devtools_remote_"+pid);
      const tabs=await (await fetch("http://127.0.0.1:9335/json")).json();
      const result=tabs.find(tab=>tab.type==="page");
      if(result?.title?.includes("GYM NATIVE FAILED"))throw new Error("Fixture failed; consult device logs");
      if(result?.title?.includes("GYM NATIVE "+word)){
        events.push({stage:word,pid,at:new Date().toISOString(),origin:new URL(result.url).origin});
        console.log(events.at(-1));
        shot(word.toLowerCase()); return;
      }
      const logs=adb("logcat","-d","-t","700","-v","brief");
      if(logs.includes('"stage":"FAILED"'))throw new Error(logs.split("\n").findLast(line=>line.includes('"stage":"FAILED"')));
      if(logs.includes('"stage":"'+word+'"')){
        events.push({stage:word,pid,at:new Date().toISOString(),line:logs.split("\n").findLast(line=>line.includes('"stage":"'+word+'"'))});shot(word.toLowerCase()); return;
      }
    } catch(e){if(e.message.includes("Fixture failed")||e.message.includes('"stage":"FAILED"'))throw e;}
    await delay(750);
  }
  throw new Error("Timed out waiting for "+word);
}
let capture;
try{
  adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk");
  adb("shell","pm","clear",pkg);
  adb("logcat","-c");
  capture=spawn(process.execPath,["tests/capture-native-emulator.mjs"],{stdio:"inherit"});
  await delay(600);
  adb("shell","am","start","-W","-n",pkg+"/.MainActivity");
  await stage("SAVED");
  await delay(2500);
  adb("shell","am","force-stop",pkg);
  adb("shell","am","start","-W","-n",pkg+"/.MainActivity");
  await stage("RESTORED");
  if(events[0].pid===events[1].pid)throw Error("Expected a new process");
  fs.writeFileSync(out+"/result.json",JSON.stringify({platform:"Pixel 6 API35 native Android WebView",candidate:"ce73cd4f8c3ac2b2f7bc9e76300e922ba472175e",build:"QA-only marketplace-enabled Capacitor debug APK, bundled synthetic supplier fixture",uploads:1,events},null,2));
}finally{
  fs.writeFileSync(out+"/logcat.txt",adb("logcat","-d","-t","1300","-v","brief"));
  shot("last");
  if(capture){
    await delay(1600);
    const exit=capture.exitCode===null?new Promise(resolve=>capture.once("exit",resolve)):capture.exitCode;
    fs.writeFileSync(out+"/stop-capture","done");
    if(await exit!==0 || !fs.existsSync(out+"/add-product-recovery.mp4"))throw Error("Native screen recording unavailable");
  }
}
