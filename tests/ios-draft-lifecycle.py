"""Run the actual bundled WKWebView, using a QA-only native observation channel."""
import json
from pathlib import Path
import subprocess
import time

out = Path("test-results/ios")
device = json.loads((out / "simulator.json").read_text())["udid"]
bundle = "com.gymdrobe.app"

def sim(*args, timeout=70):
    return subprocess.check_output(["xcrun", "simctl", *args], text=True, timeout=timeout).strip()

container = Path(sim("get_app_container", device, bundle, "data"))
record = container / "Documents" / "native-qa-progress.json"
for phase in ("SAVED", "RESTORED"):
    record.unlink(missing_ok=True)
    pid = sim("launch", "--stdout=" + str((out / (phase + "-stdout.log")).resolve()),
              "--stderr=" + str((out / (phase + "-stderr.log")).resolve()), device, bundle)
    print(phase, pid, flush=True)
    deadline = time.monotonic() + 145
    result = {}
    while time.monotonic() < deadline:
        if record.exists():
            result = json.loads(record.read_text())
            if result.get("stage") in (phase, "FAILED"):
                break
        time.sleep(1)
    (out / (phase + ".json")).write_text(json.dumps(result, indent=2))
    sim("io", device, "screenshot", str(out / (phase + ".png")))
    print(result, flush=True)
    if not (result.get("stage")==phase and result.get("platform")=="ios"
        and result.get("name")=="Black training tee native QA" and result.get("stock")=="3"
        and result.get("uploads")=="1" and result.get("gallery")==1 and result.get("decodedWidth",0)>0):
        raise SystemExit("Expected native editor, one decoded image and one upload")
    if phase == "SAVED":
        time.sleep(2)
        sim("terminate", device, bundle)
        time.sleep(2)
