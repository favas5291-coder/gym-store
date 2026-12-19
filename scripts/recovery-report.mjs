import fs from "node:fs/promises";
import {checkStore} from "../src/utils/storeRecovery.js";
const result = await checkStore("https://www.gymdrobe.com","https://gym-drobe-backend.onrender.com/api");
let previous;
try { previous = JSON.parse(await fs.readFile("previous/recovery.json","utf8")); } catch {}
const stamp = date=>date? new Date(date).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})+" IST":"Unknown";
const state = {
  lastSuccess:result.healthy?result.at:previous?.lastSuccess,
  firstFailure:result.healthy?null:previous?.firstFailure||result.at,
  lastAttempt:result.at,
};
const label=result.healthy ? previous?.firstFailure?"Recovered":"Operational" :
  previous?.firstFailure?"Ongoing incident":"Check failed";
const report=[
  "## Store recovery · "+label,
  "Checked "+stamp(result.at)+" · Last successful run "+stamp(state.lastSuccess),
  state.firstFailure?"First observed failure "+stamp(state.firstFailure):"",
  "Next planned check "+stamp(Math.ceil((Date.now()-120000)/1800000)*1800000+120000),
  "", "| Probe | Result | HTTP | Time |","|---|---|---|---|",
  ...result.rows.map(r=>"| "+r.name+" | "+r.result+" | "+(r.status||"—")+" | "+(r.ms==null?"—":r.ms+" ms")+" |"),
  "", "Quote only. No reservation, payment or supplier order. Check provider status separately.",
].join("\n");
console.log(report);
if(process.env.GITHUB_STEP_SUMMARY)await fs.appendFile(process.env.GITHUB_STEP_SUMMARY,report+"\n");
await fs.writeFile("recovery.json",JSON.stringify(state));
if(!result.healthy)process.exitCode=1;
