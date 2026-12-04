import http from "node:http";
import fs from "node:fs";
import path from "node:path";
const results=[], recorded="evidence/viewer-events.json",driver=fs.readFileSync(".qa-viewer/probe.js");
http.createServer(async (req,res)=>{
  const pathname=new URL(req.url,"http://localhost").pathname;
  if(pathname==="/__viewer_state"){
    if(req.method==="POST"){let text="";for await(const chunk of req)text+=chunk;
      results.push(JSON.parse(text)); fs.writeFileSync(recorded,JSON.stringify(results,null,2));}
    res.setHeader("Content-Type","application/json");res.setHeader("Cache-Control","no-store");
    res.end(JSON.stringify(results));return;
  }
  if(pathname==="/__viewer_probe.js"){res.setHeader("Content-Type","application/javascript");res.end(driver);return;}
  const upstream=await fetch("http://127.0.0.1:4475"+req.url,{headers:{Accept:req.headers.accept||"*/*"}});
  const type=upstream.headers.get("Content-Type")||"application/octet-stream";res.writeHead(upstream.status,{"Content-Type":type,"Cache-Control":upstream.headers.get("Cache-Control")||"no-store"});
  if(type.includes("text/html")){res.end((await upstream.text()).replace("</body>",'<script defer src="/__viewer_probe.js"></script></body>'));}
  else res.end(Buffer.from(await upstream.arrayBuffer()));
}).listen(4476,"127.0.0.1");
