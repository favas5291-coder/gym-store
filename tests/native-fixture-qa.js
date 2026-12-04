// Injected only into disposable simulator/emulator QA bundles, before the app.
(() => {
  const media = "507f1f77bcf86cd799439012", account = "507f1f77bcf86cd799439011";
  const hostFetch = window.fetch.bind(window), key = "gym-native-test-phase";
  const timeline=[];
  const log=(label,details={})=>timeline.push({at:Date.now(),label,...details});
  window.fetch = async (resource, options) => {
    const url = new URL(typeof resource === "string" ? resource : resource.url || resource, location.href);
    if (!url.pathname.startsWith("/api/")) {
      if(url.origin !== location.origin) throw new Error("QA blocked external request");
      return hostFetch(resource, options);
    }
    log("api",{path:url.pathname});
    let body = {};
    const method = options?.method || resource?.method || "GET";
    switch (url.pathname) {
      case "/api/auth/me": body = { user:{id:account, role:"supplier", name:"Fixture supplier"} }; break;
      case "/api/auth/draft-key": body = { key:"AwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwM=" }; break;
      case "/api/marketplace/me": body = { account:{id:account,status:"active",business:{displayName:"Fixture supplier",brands:["Fixture"],categories:["Clothing"]}} }; break;
      case "/api/marketplace/media":
        if (method === "POST") {
          const input=JSON.parse(options.body);
          if(!input.base64 || !input.mime.startsWith("image/"))throw Error("Expected compressed photo bytes");
          localStorage.setItem("native-qa-uploads", String(1 + Number(localStorage.getItem("native-qa-uploads") || 0)));
          log("accepted media",{length:input.base64.length,format:input.mime});
          body = { media:{id:media,url:"/api/marketplace/media/"+media,preview:"data:"+input.mime+";base64,"+input.base64} };
        } break;
      case "/api/products": body = {products:[],total:0}; break;
    }
    return new Response(JSON.stringify({success:true, ...body}), {status:200,headers:{"Content-Type":"application/json"}});
  };
  localStorage.setItem("gymdrobe-auth-token","fixture-native-user");
  history.replaceState(null, "", "/supplier/new");
  const expected = "Black training tee native QA";
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const field = text => [...document.querySelectorAll("label")].find(label=>label.textContent===text)?.control;
  const button = text => [...document.querySelectorAll("button")].find(el=>el.textContent.trim()===text);
  async function waitFor(read, what) {
    const start = Date.now();
    while (Date.now()-start < 40000) { const match=await read(); if(match)return match; await delay(120); }
    throw Error("Timed out waiting for "+what);
  }
  function status(stage, detail="") {
    const notices=[...document.querySelectorAll('[role="status"],[role="alert"],.field-error,.notice')].map(node=>node.textContent?.slice(0,220));
    if(stage==="FAILED"){
      for(const entry of timeline)console.log("GYM_NATIVE_TRACE "+JSON.stringify(entry));
      console.log("GYM_NATIVE_NOTICES "+JSON.stringify({notices,name:field("Product name")?.value,gallery:document.querySelectorAll(".mp-gallery figure").length,pending:document.body.innerText.includes("saved on this device for upload"),resume:Boolean(button("Resume draft")),text:document.body.innerText.slice(0,1500)}));
    }
    const platform=window.Capacitor?.getPlatform?.();
    const value="GYM NATIVE "+stage;
    document.title=value;
    let panel=document.getElementById("native-qa-progress");
    if(!panel){panel=document.createElement("div");panel.id="native-qa-progress";document.body.append(panel);}
    panel.style.cssText="position:fixed;inset:auto 0 10% 0;z-index:2147483647;padding:10px;background:white;color:black;font:bold 19px sans-serif;text-align:center";
    panel.textContent=value+" "+detail;
    console.log("GYM_NATIVE_RESULT "+JSON.stringify({stage,detail,platform,uploads:localStorage.getItem("native-qa-uploads"),at:new Date().toISOString()}));
  }
  function fill(control, value) {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(control),"value").set.call(control,value);
    control.dispatchEvent(new Event("input",{bubbles:true}));
  }
  async function verify() {
    await waitFor(()=>field("Product name")?.value===expected && field("Stock quantity")?.value==="3","restored values");
    const photo=await waitFor(()=>document.querySelector('img[alt="Product photo 1"]'),"one photo");
    if(document.querySelectorAll(".mp-gallery figure").length!==1 || localStorage.getItem("native-qa-uploads")!=="1")throw Error("Expected one gallery entry and one upload");
    photo.scrollIntoView({block:"center"});
    await waitFor(()=>photo.complete && photo.naturalWidth>0,"decoded gallery photo");
  }
  async function run() {
    const observer=new MutationObserver(()=>{
      const state=Array.from(document.querySelectorAll('[role="status"],[role="alert"],.field-error,.notice')).map(n=>n.textContent).join(" ");
      if(timeline.at(-1)?.status!==state && state)log("state",{status:state.slice(0,300)});
    });
    observer.observe(document.body,{childList:true,subtree:true});
    if(!["ios","android"].includes(window.Capacitor?.getPlatform?.()))throw Error("Expected native bridge");
    if(localStorage.getItem(key)==="saved"){
      const resume=await waitFor(()=>button("Resume draft"),"Resume draft button");
      resume.scrollIntoView({block:"center"});await delay(1300);resume.click();
      await waitFor(()=>field("Product name")?.value===expected,"restored name");
      field("Product name").scrollIntoView({block:"center"});await delay(1200);
      await verify();
      status("RESTORED");
      return;
    }
    const name=await waitFor(()=>field("Product name"),"Add Product form");
    name.scrollIntoView({block:"center"});await delay(700);
    fill(name,expected);await delay(1300);
    field("Stock quantity").scrollIntoView({block:"center"});
    fill(field("Stock quantity"),"3");await delay(1200);
    field("Upload product photos").scrollIntoView({block:"center"});await delay(650);
    const blob=await (await hostFetch("/brand/gymdrobe-wordmark-green.png")).blob();
    const selection=new DataTransfer();
    selection.items.add(new File([blob],"fixture.png",{type:"image/png"}));
    field("Upload product photos").files=selection.files;
    field("Upload product photos").dispatchEvent(new Event("change",{bubbles:true}));
    await verify();
    await waitFor(()=>document.body.innerText.includes("Draft saved on this device."),"confirmed local write");
    localStorage.setItem(key,"saved");
    status("SAVED");
  }
  addEventListener("load",()=>run().catch(error=>status("FAILED",error.message)),{once:true});
})();
