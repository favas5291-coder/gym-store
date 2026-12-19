import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Exercise only the preparation logic. Successful preparation is never a
// substitute for the independent XCTest launch and navigation checks.
test("iPhone installation reconciles a lost reply, retries only a disposable phone and fails closed", () => {
  const script = fileURLToPath(new URL("../scripts/smoke-ios.py", import.meta.url));
  const result = spawnSync("python3", ["-B", "-c", String.raw`
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import sys, subprocess, os, json, runpy
script = sys.argv[1]
sys.argv = [script, "--prepare-only"]
for mode in ["ok", "confirmed", "retry", "failed"]:
    calls = []
    def run(cmd, **kw):
        calls.append(cmd[2])
        if cmd[2] in ["erase", "shutdown", "install", "boot", "bootstatus", "get_app_container"]:
            assert cmd[3] == "test-only"
        if cmd[2] == "install" and (mode == "failed" or (mode != "ok" and calls.count("install") == 1)):
            raise subprocess.TimeoutExpired(cmd, 150)
        if cmd[2] == "list" and cmd[3] == "devices":
            return json.dumps({"devices":{"ios":[{"name":"iPhone", "udid":"existing"}]}})
        if cmd[2] == "list":
            return json.dumps({"devicetypes":[{"name":"iPhone","identifier":"test"}]})
        if cmd[2] == "create": return "test-only"
        if cmd[2] == "get_app_container": return str(Path.cwd()) if mode == "confirmed" else ""
    with TemporaryDirectory() as tmp, patch("subprocess.run", run), patch("subprocess.check_output", run):
        before = os.getcwd()
        os.chdir(tmp)
        try:
            Path("Info.plist").touch()
            try:
                runpy.run_path(script)
            except SystemExit as status:
                assert status.code == 0 and mode != "failed"
            except subprocess.TimeoutExpired:
                assert mode == "failed"
            assert Path("test-results/ios/simulator.json").exists() == (mode != "failed")
            assert calls.count("erase") == int(mode in ("retry", "failed"))
            assert calls.count("install") == 1 + int(mode in ("retry", "failed"))
        finally:
            os.chdir(before)
`, script], {encoding:"utf8"});
  assert.equal(result.status, 0, result.stderr);
});
