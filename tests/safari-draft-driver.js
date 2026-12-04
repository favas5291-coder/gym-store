// Served only by the disposable, loopback-only simulator fixture.
const phase = new URLSearchParams(location.search).get("deviceDraft");
const title = "Black training tee – iPhone fixture";

async function wait(read, label) {
  const deadline = performance.now() + 30000;
  while (performance.now() < deadline) {
    const value = read();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error("Timed out waiting for " + label);
}
const field = label => [...document.querySelectorAll("label")].find(el => el.textContent === label)?.control;
const button = label => [...document.querySelectorAll("button")].find(el => el.textContent.trim() === label);
function fill(input, value) {
  const prototype = Object.getPrototypeOf(input);
  Object.getOwnPropertyDescriptor(prototype, "value").set.call(input, value);
  input.dispatchEvent(new Event("input", {bubbles: true}));
}
async function report(step, detail = "") {
  await fetch("/__simulator_result", {method: "POST", body: JSON.stringify({step, detail})});
}
async function verify() {
  await wait(() => field("Product name")?.value === title && field("Stock quantity")?.value === "3", "restored details");
  const photo = await wait(() => document.querySelector('img[alt="Product photo 1"]'), "restored photo");
  if (document.querySelectorAll(".mp-gallery figure").length !== 1) throw new Error("Expected one gallery entry");
  photo.scrollIntoView({block: "center"});
}
async function run() {
  if (phase === "seed") {
    localStorage.setItem("gymdrobe-auth-token", "synthetic-test-session");
    location.replace("/supplier/new?deviceDraft=enter");
    return;
  }
  if (phase === "enter") {
    fill(await wait(() => field("Product name"), "Add product"), title);
    fill(field("Stock quantity"), "3");
    const fileInput = field("Upload product photos");
    const blob = await (await fetch("/brand/gymdrobe-wordmark-green.png")).blob();
    const selection = new DataTransfer();
    selection.items.add(new File([blob], "fixture.png", {type: "image/png"}));
    fileInput.files = selection.files;
    fileInput.dispatchEvent(new Event("change", {bubbles: true}));
    await verify();
    await wait(() => document.body.innerText.includes("Draft saved on this device."), "successful draft write");
    history.replaceState(history.state, "", "/supplier/new");
    await report("saved");
    return;
  }
  if (phase === "restore") {
    (await wait(() => button("Resume draft"), "Resume draft")).click();
    await verify();
    await report("restored");
    let hidden = false;
    document.addEventListener("visibilitychange", async () => {
      if (document.hidden) { hidden = true; return; }
      if (hidden) {
        hidden = false;
        try { await verify(); await report("resumed"); }
        catch (error) { await report("failed", error.message); }
      }
    });
  }
}
if (phase) run().catch(error => report("failed", error.message));
