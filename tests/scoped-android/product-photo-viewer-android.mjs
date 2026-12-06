// Run in an Android Chrome CDP session after opening the paired storefront.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

export async function driveViewer(page, origin, outputDir) {
  await mkdir(outputDir, {recursive:true});
  await page.goto(origin + "/product/6ad2351ed8f991271e3d1a8b?colour=BLACK&size=M&photo=2");
  const button = page.locator(".gd-color-gallery > button.main-photo");
  await button.waitFor();
  const main = button.locator(":scope > img");
  await main.evaluate(img => img.decode());
  await button.scrollIntoViewIfNeeded();
  const saved = await main.evaluate(img => ({src:img.currentSrc,scroll:scrollY,query:location.search}));
  const cdp=await page.context().newCDPSession(page);
  async function tapControl(element) {
    await element.scrollIntoViewIfNeeded();
    const bounds=await element.boundingBox();
    await send("touchStart",[[0,bounds.x + bounds.width/2,bounds.y + bounds.height/2]]);
    await send("touchEnd",[]);
  }
  await page.screenshot({path:path.join(outputDir,"product-detail.png")});
  await tapControl(button);
  const dialog=page.getByRole("dialog"), stage=dialog.locator(".gd-viewer-stage"), img=stage.locator("img");
  await img.evaluate(image=>image.decode());
  assert.equal(await img.evaluate(image=>image.currentSrc),saved.src);
  const box=await stage.boundingBox(), x=box.x+box.width/2, y=box.y+box.height/2;
  const count=await dialog.getByRole("status").innerText();
  assert.match(count,/Photo 2 of [3-9]/);
  async function send(type,points) {
    await cdp.send("Input.dispatchTouchEvent",{type,touchPoints:points.map(([id,x,y])=>({id,x,y}))});
  }
  await page.screenshot({path:path.join(outputDir,"fullscreen-before-zoom.png")});
  await send("touchStart",[[0,x-24,y],[1,x+24,y]]);
  await send("touchMove",[[0,x-72,y],[1,x+72,y]]);
  await send("touchEnd",[]);
  assert.equal(await stage.getAttribute("data-zoomed"),"true");
  const original=await img.evaluate(el=>el.style.transform);
  await send("touchStart",[[0,x,y]]);
  await send("touchMove",[[0,x+50,y+42]]);
  await send("touchEnd",[]);
  assert.notEqual(await img.evaluate(el=>el.style.transform),original);
  await page.screenshot({path:path.join(outputDir,"pinch-and-pan.png")});
  for (let step=0; step<4 && await stage.getAttribute("data-zoomed")==="true"; step++) {
    await tapControl(dialog.getByRole("button",{name:"Zoom out"}));
  }
  assert.equal(await stage.getAttribute("data-zoomed"),"false","Zoom out controls restore the fitted photo");
  await send("touchStart",[[0,x+70,y]]);
  await send("touchMove",[[0,x-70,y]]);
  await send("touchEnd",[]);
  await dialog.getByText(count.replace("Photo 2","Photo 3")).waitFor();
  await page.evaluate(() => {
    window.closeEvents = [];
    for (const type of ["touchstart","touchend","pointerdown","pointerup","click","popstate"]) {
      window.addEventListener(type,event=>window.closeEvents.push({type,tag:event.target?.tagName,
        label:event.target?.closest?.("button")?.getAttribute("aria-label"), trusted:event.isTrusted,
        x:event.clientX,y:event.clientY,historyIndex:history.state?.idx,
        viewer:!!history.state?.usr?.gymdrobePhotoViewer}),true);
    }
  });
  const close=dialog.getByRole("button",{name:"Close dialog"});
  const beforeClose=await close.evaluate(button=>{
    const rect=button.getBoundingClientRect(), vv=window.visualViewport;
    return {rect:rect.toJSON(),target:document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)?.outerHTML.slice(0,280),
      scroll:[scrollX,scrollY],viewport:[vv.width,vv.height,vv.offsetLeft,vv.offsetTop,vv.scale],
      historyState:history.state};
  });
  try {
    await tapControl(close);
    await dialog.waitFor({state:"detached", timeout:7500});
  } finally {
    const afterClose=await page.evaluate(()=>({events:window.closeEvents,state:history.state,href:location.href}));
    await writeFile(path.join(outputDir,"close-diagnostic.json"),JSON.stringify({beforeClose,afterClose},null,2));
  }
  await page.waitForFunction(({src,scroll,query})=>location.search===query &&
    Math.abs(scrollY-scroll)<2 && document.querySelector(".main-photo > img")?.currentSrc===src,saved);
  await tapControl(button);
  await page.goBack();
  await dialog.waitFor({state:"detached"});
  await page.screenshot({path:path.join(outputDir,"detail-after-close.png")});
  await cdp.detach();
  return {ok:true,source:saved.src,scope:"actual Android Chrome emulator touch via CDP",checked:["fullscreen","decoded source reuse","two-finger pinch","pan","swipe","close","Back","same variant/photo/scroll"]};
}
