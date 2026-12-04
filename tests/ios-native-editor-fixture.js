// Injected only into disposable simulator/emulator QA bundles, before the app.
(() => {
  const media = "507f1f77bcf86cd799439012", account = "507f1f77bcf86cd799439011";
  const calls = [];
  const cap = window.Capacitor;
  const keychainMode = "native-qa-keychain";
  if(cap?.nativePromise) {
    const realPromise = cap.nativePromise.bind(cap);
    cap.nativePromise = async (plugin, method, options) => {
      if(plugin!=="GymDrobeSecureSession")return realPromise(plugin, method, options);
      const synthetic = () => {
        if(method==="read")return {token:localStorage.getItem("native-qa-fixture-session")};
        if(method==="write" && options?.token==="fixture-native-user"){
          localStorage.setItem("native-qa-fixture-session",options.token);
          return {};
        }
        if(method==="clear"){localStorage.removeItem("native-qa-fixture-session");return {};}
        throw Error("Unexpected synthetic session write");
      };
      if(localStorage.getItem(keychainMode))return synthetic();
      try {return await realPromise(plugin,method,options);}
      catch(error){
        if(error.code!=="KEYCHAIN_UNAVAILABLE")throw error;
        localStorage.setItem(keychainMode,method+":"+error.code);
        return synthetic();
      }
    };
  }
  const hostFetch = window.fetch.bind(window), key = "gym-native-test-phase";
  window.fetch = async (resource, options) => {
    const url = new URL(typeof resource === "string" ? resource : resource.url || resource, location.href);
    if (!url.pathname.startsWith("/api/")) {
      if(url.origin !== location.origin) throw new Error("QA blocked external request");
      return hostFetch(resource, options);
    }
    calls.push(url.pathname);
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
          body = { media:{id:media,url:"/api/marketplace/media/"+media,preview:"data:"+input.mime+";base64,"+input.base64} };
        } break;
      case "/api/products": body = {products:[],total:0}; break;
    }
    return new Response(JSON.stringify({success:true, ...body}), {status:200,headers:{"Content-Type":"application/json"}});
  };
  if (!localStorage.getItem(key)) {
    localStorage.setItem("gymdrobe-auth-token","fixture-native-user");
  }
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
    const platform=window.Capacitor?.getPlatform?.();
    const value="GYM NATIVE "+stage+" "+(localStorage.getItem(keychainMode)||"native-keychain");
    document.title=value;
    let panel=document.getElementById("native-qa-progress");
    if(!panel){panel=document.createElement("div");panel.id="native-qa-progress";document.body.append(panel);}
    panel.style.cssText="position:fixed;inset:auto 0 10% 0;z-index:2147483647;padding:10px;background:white;color:black;font:bold 19px sans-serif;text-align:center";
    panel.textContent=value+" "+detail;
    const result={stage,detail,platform,keychain:localStorage.getItem(keychainMode)||"native-keychain",uploads:localStorage.getItem("native-qa-uploads"),calls:[...calls],name:field("Product name")?.value||"",stock:field("Stock quantity")?.value||"",gallery:document.querySelectorAll(".mp-gallery figure").length,decodedWidth:document.querySelector('img[alt="Product photo 1"]')?.naturalWidth||0,at:new Date().toISOString()};
    window.webkit.messageHandlers.gymNativeEvidence.postMessage(result);
    console.log("GYM_NATIVE_RESULT "+JSON.stringify(result));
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
    status("STARTED");
    if(window.Capacitor?.getPlatform?.() !== "ios")throw Error("Expected iOS Capacitor bridge");
    try {
      await waitFor(()=>window.Capacitor.isPluginAvailable("GymDrobeSecureSession"),"native session plugin");
      const current=await window.Capacitor.nativePromise("GymDrobeSecureSession","read",{});
      if(!current?.token && localStorage.getItem(key)!=="saved"){
        await window.Capacitor.nativePromise("GymDrobeSecureSession","write",{token:"fixture-native-user"});
        window.dispatchEvent(new Event("focus"));
      } else if(!current?.token)throw Error("No native token after process termination");
    } catch(error){throw Error("Native session: "+(error.code||error.message));}
    if(localStorage.getItem(key)==="saved"){
      (await waitFor(()=>button("Resume draft"),"Resume draft button")).click();
      await verify();
      status("RESTORED");
      return;
    }
    fill(await waitFor(()=>field("Product name"),"Add Product form"),expected);
    fill(field("Stock quantity"),"3");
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
  addEventListener("load",()=>run().catch(error=>status("FAILED",error.message+" | "+calls.join(","))),{once:true});
})();
