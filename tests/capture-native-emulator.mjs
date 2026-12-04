// Capture real device framebuffer images with their observed wall-clock spacing.
import {execFileSync} from "node:child_process";
import {mkdirSync,writeFileSync,rmSync,existsSync} from "node:fs";
import path from "node:path";
import {setTimeout as delay} from "node:timers/promises";
const out=path.resolve(process.env.GYM_RECORD_OUT || "test-results/native-android");
const dir=path.join(out,"frames");
mkdirSync(dir,{recursive:true});
const frames=[];
while (!existsSync(out+"/stop-capture")) {
  const file=path.join(dir,String(frames.length).padStart(4,"0")+".png");
  writeFileSync(file,execFileSync("adb",["exec-out","screencap","-p"],{maxBuffer:16000000,timeout:15000}));
  frames.push({file,time:Date.now()});
  await delay(170);
}
if(frames.length<10)throw Error("Insufficient emulator frames");
writeFileSync(dir+"/timing.txt",frames.map((f,i)=>"file '"+f.file+"'\nduration "+Math.max(.03,((frames[i+1]?.time || Date.now())-f.time)/1000)).join("\n")+"\nfile '"+frames.at(-1).file+"'\n");
execFileSync("ffmpeg",["-hide_banner","-loglevel","error","-y","-f","concat","-safe","0","-i",dir+"/timing.txt","-vf","scale=540:-2,fps=12","-c:v","libx264","-pix_fmt","yuv420p","-movflags","+faststart",out+"/add-product-recovery.mp4"]);
rmSync(dir,{recursive:true});
