// This script runs only on the disposable, loopback origin inside the installed test app.
if (location.hostname === "127.0.0.1" && matchMedia("(display-mode: standalone)").matches) {
  const expected = "Black training tee installed PWA test";
  const phaseKey = "installed-pwa-test-phase";
  const field = text => [...document.querySelectorAll("label")].find(label => label.textContent === text)?.control;
  const button = text => [...document.querySelectorAll("button")].find(item => item.textContent.trim() === text);
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function waitFor(read, description) {
    const end = Date.now() + 35000;
    while (Date.now() < end) {
      const value = await read();
      if (value) return value;
      await delay(100);
    }
    throw new Error("Timed out waiting for " + description);
  }
  function fill(input, value) {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value").set.call(input, value);
    input.dispatchEvent(new Event("input", {bubbles: true}));
  }
  async function report(stage, detail = "") {
    await fetch("/__installed_event", {method:"POST", body:JSON.stringify({stage, detail, standalone:matchMedia("(display-mode: standalone)").matches, path:location.pathname, at:new Date().toISOString()})});
  }
  async function verify() {
    await waitFor(() => field("Product name")?.value === expected && field("Stock quantity")?.value === "3", "restored values");
    await waitFor(() => document.querySelector('img[alt="Product photo 1"]') && document.querySelectorAll(".mp-gallery figure").length === 1, "one restored gallery entry");
  }
  async function run() {
    const phase = localStorage.getItem(phaseKey);
    if (!phase) {
      await report("launched");
      localStorage.setItem("gymdrobe-auth-token", "fixture-install-user");
      localStorage.setItem(phaseKey, "fill");
      location.assign("/supplier/new");
    } else if (phase === "fill") {
      fill(await waitFor(() => field("Product name"), "product form"), expected);
      fill(field("Stock quantity"), "3");
      const selection = new DataTransfer();
      const blob = await (await fetch("/brand/gymdrobe-wordmark-green.png")).blob();
      selection.items.add(new File([blob], "fixture.png", {type:"image/png"}));
      field("Upload product photos").files = selection.files;
      field("Upload product photos").dispatchEvent(new Event("change", {bubbles:true}));
      await verify();
      await waitFor(() => document.body.innerText.includes("Draft saved on this device."), "durable draft");
      localStorage.setItem(phaseKey, "update");
      await report("saved");
      location.assign("/install");
    } else if (phase === "update") {
      await waitFor(() => document.getElementById("install-title"), "install page");
      const registration = await navigator.serviceWorker.ready;
      await registration.update();
      await waitFor(() => registration.waiting, "updated worker waiting");
      const control = await waitFor(() => button("Update GymDrobe"), "app update button");
      localStorage.setItem(phaseKey, "updated");
      await report("update-button");
      control.click();
    } else if (phase === "updated") {
      await waitFor(async () => (await caches.keys()).some(key => key.endsWith("-android-update-test")), "replacement worker cache");
      await report("updated");
      localStorage.setItem(phaseKey, "resume");
      location.assign("/supplier/new");
    } else if (phase === "resume") {
      (await waitFor(() => button("Resume draft"), "resumable draft")).click();
      await verify();
      localStorage.setItem(phaseKey, "done");
      await report("restored");
    }
  }
  run().catch(error => report("failed", error.message));
}
