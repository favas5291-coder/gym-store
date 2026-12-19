"""Prepare or launch the real bundled app. Does not authenticate or place orders."""
import json
from pathlib import Path
import subprocess
import sys
import time

OUTPUT = Path("test-results/ios")
OUTPUT.mkdir(parents=True, exist_ok=True)

def command(*args):
    return subprocess.check_output(args, text=True, timeout=120).strip()

devices = json.loads(command("xcrun", "simctl", "list", "devices", "available", "--json"))
phones = [(runtime, device) for runtime, rows in devices["devices"].items()
          for device in rows if "iPhone" in device["name"]]
if not phones:
    raise SystemExit("No iPhone simulator runtime is installed.")
# Use a regular phone rather than the largest Pro Max on shared CI hosts.
# Create our own device: recovery must never erase a developer's simulator.
runtime, phone = sorted(phones, key=lambda pair: (pair[0], not any(size in pair[1]["name"] for size in ("Max", "Plus", "Pro")), pair[1]["name"]), reverse=True)[0]
types = json.loads(command("xcrun", "simctl", "list", "devicetypes", "--json"))["devicetypes"]
device_type = next(row["identifier"] for row in types if row["name"] == phone["name"])
udid = command("xcrun", "simctl", "create", "GymDrobe shopping tests", device_type, runtime)
app = "ios/DerivedData/Build/Products/Debug-iphonesimulator/App.app"
def installed_on_test_phone():
    # This device was created above and has never held a different build.
    try:
        path = subprocess.check_output(
            ["xcrun", "simctl", "get_app_container", udid, "com.gymdrobe.app", "app"],
            text=True, timeout=20).strip()
        return bool(path) and (Path(path) / "Info.plist").is_file()
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
        return False

for attempt in range(2):
    try:
        subprocess.run(["xcrun", "simctl", "boot", udid], check=True, timeout=90)
        subprocess.run(["xcrun", "simctl", "bootstatus", udid, "-b"], check=True, timeout=240)
        try:
            subprocess.run(["xcrun", "simctl", "install", udid, app], check=True, timeout=150)
        except subprocess.TimeoutExpired:
            # simctl can lose its reply while installation completes. Require
            # the private test phone to confirm the app before proceeding.
            if not installed_on_test_phone():
                raise
            print("Installation confirmed on the new simulator after a timeout.", flush=True)
        break
    except (subprocess.TimeoutExpired, subprocess.CalledProcessError):
        try:
            with (OUTPUT / f"simulator-prepare-{attempt + 1}.json").open("w") as report:
                subprocess.run(["xcrun", "simctl", "list", "devices", "--json"], stdout=report, timeout=20, check=False)
        except subprocess.TimeoutExpired:
            print("Simulator diagnostics timed out.", flush=True)
        if attempt:
            raise
        print("Simulator preparation failed; retrying once with a clean test-owned device.", flush=True)
        subprocess.run(["xcrun", "simctl", "shutdown", udid], check=False, timeout=30)
        subprocess.run(["xcrun", "simctl", "erase", udid], check=True, timeout=60)
metadata = {"udid": udid, "device": phone["name"], "runtime": runtime}
if "--prepare-only" in sys.argv[1:]:
    metadata["note"] = "Installed for XCTest, which launches the real app and asserts visible shopping controls. Installation alone is not a launch pass."
    (OUTPUT / "simulator.json").write_text(json.dumps(metadata, indent=2))
    print("iPhone simulator application installed. Native launch and navigation must pass XCTest next.")
    raise SystemExit(0)
start = time.monotonic()
launch = command("xcrun", "simctl", "launch", "--stdout=" + str((OUTPUT / "runtime.log").resolve()), "--stderr=" + str((OUTPUT / "runtime-errors.log").resolve()), udid, "com.gymdrobe.app")
elapsed = round((time.monotonic() - start) * 1000)
time.sleep(18)
subprocess.run(["xcrun", "simctl", "io", udid, "screenshot", str(OUTPUT / "iphone-home.png")], check=True)
metadata.update({"launch": launch, "launchCommandMs": elapsed, "note": "Launch command timing is not WebView FCP/LCP. Screenshot requires visual review; no real login or transaction performed. Native tab tests run in a separate step."})
(OUTPUT / "simulator.json").write_text(json.dumps(metadata, indent=2))
print("iPhone simulator application installed, launched and captured.")
