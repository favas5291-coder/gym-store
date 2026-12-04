// The loopback harness observes the real built UI without generating interactions.
const events=[];
let prior="",opened=null;
function send(payload) {
  void fetch("/__viewer_state", {method:"POST",body:JSON.stringify({at:Date.now(),...payload})}).catch(()=>{});
}
function state(){
  const main=document.querySelector(".gd-color-gallery > .main-photo > img");
  const dialog=document.querySelector("dialog.gd-photo-viewer[open]");
  const stage=dialog?.querySelector(".gd-viewer-stage");
  const image=stage?.querySelector("img");
  const matrix=image && new DOMMatrixReadOnly(getComputedStyle(image).transform);
  const current={route:location.pathname,query:location.search,scroll:Math.round(scrollY),
    currentSrc:main?.complete&&main.naturalWidth?main.currentSrc:"",
    viewer:!!dialog,src:image?.complete&&image.naturalWidth?image.currentSrc:"",
    count:dialog?.querySelector('[role="status"]')?.textContent||"",
    scale:matrix?.a||1,panX:Math.round(matrix?.e||0),panY:Math.round(matrix?.f||0),ww:innerWidth,wh:innerHeight};
  const key=JSON.stringify(current);
  if(key!==prior){prior=key;send(current);}
}
addEventListener("click",e=>{
  if(e.target.closest(".gd-color-gallery > .main-photo")){
    const img=document.querySelector(".gd-color-gallery > .main-photo > img");
    send({step:"tap",trusted:e.isTrusted,currentSrc:img?.currentSrc,query:location.search,scroll:scrollY});
  }
},true);
setInterval(state,130);
