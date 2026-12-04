const standalone = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const send = (step, detail = "") => fetch("/__simulator_result", {method: "POST", body: JSON.stringify({step, detail, standalone})});
const wait = async predicate => {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (await predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error("Timed out waiting for worker or saved draft");
};
async function check() {
  if (!standalone) {
    await send("loaded-in-safari");
    return;
  }
  await send("launched-from-icon");
  const phase = new URLSearchParams(location.search).get("deviceDraft");
  if (!phase) {
    location.replace("/supplier/new?deviceDraft=" + (localStorage.getItem("shortcut-fixture-seeded") ? "restore" : "seed"));
    return;
  }
  await import("/__driver.js");
  if (phase !== "enter") return;
  await wait(async () => (await (await fetch("/__state")).json()).events.some(e => e.step === "saved"));
  localStorage.setItem("shortcut-fixture-seeded", "1");
  await wait(() => navigator.serviceWorker.controller);
  const reg = await navigator.serviceWorker.ready;
  await fetch("/__update", {method:"POST"});
  await reg.update();
  await wait(() => reg.waiting);
  const changed = new Promise(resolve => navigator.serviceWorker.addEventListener("controllerchange", resolve, {once:true}));
  reg.waiting.postMessage({type:"SKIP_WAITING"});
  await changed;
  await send("updated-with-saved-draft");
}
check().catch(error => send("shortcut-failed", String(error)));
