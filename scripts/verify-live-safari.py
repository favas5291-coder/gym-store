"""Read-only production observations from a disposable GitHub macOS runner."""
import base64
import json
import os
from pathlib import Path
import platform
import re
import socket
import subprocess
import sys
import tempfile
import time
from urllib import request

HOSTS = ("www.gymdrobe.com", "gymdrobe.com")
HOME = "https://www.gymdrobe.com/"
OUT = Path("test-results/ios/live-safari")
LOCAL = request.build_opener(request.ProxyHandler({}))


def run(*args, timeout=25, stdin=None):
    return subprocess.run(args, input=stdin, text=True, capture_output=True, check=True, timeout=timeout).stdout


def check_trust(host):
    # Check the first hop and every redirect with the system curl. Never use a
    # browser session after an invalid certificate or an unexpected final URL.
    headers = OUT / (host + "-headers.txt")
    result = run("/usr/bin/curl", "-q", "--silent", "--show-error", "--fail", "--head",
                 "--location", "--max-redirs", "4", "--proto", "=https", "--proto-redir", "=https",
                 "--noproxy", "*", "--max-time", "20", "--dump-header", str(headers), "--output",
                 "/dev/null", "--write-out", "%{http_code} %{url_effective}", "https://" + host + "/")
    if result != "200 " + HOME:
        raise ValueError("Unexpected HTTPS destination or status: " + result)
    with tempfile.TemporaryDirectory() as folder:
        # The peer chain is separately evaluated by Apple's trust service against
        # the original hostname. The leaf and intermediate certificates are public.
        roots = Path(folder) / "system-roots.pem"
        roots.write_text(run("/usr/bin/security", "find-certificate", "-a", "-p",
                             "/System/Library/Keychains/SystemRootCertificates.keychain"))
        handshake = run("/usr/bin/openssl", "s_client", "-connect", host + ":443", "-servername",
                        host, "-showcerts", "-verify_return_error", "-CAfile", str(roots), stdin="")
        certs = re.findall(r"-----BEGIN CERTIFICATE-----.*?-----END CERTIFICATE-----", handshake, re.S)
        if not certs:
            raise ValueError("No peer certificate received for " + host)
        chain = []
        for index, cert in enumerate(certs):
            path = Path(folder) / f"peer-{index}.pem"
            path.write_text(cert + "\n")
            chain.extend(["-c", str(path)])
        run("/usr/bin/security", "verify-cert", "-p", "ssl", "-s", host, *chain)
        leaf = run("/usr/bin/openssl", "x509", "-noout", "-subject", "-issuer", "-dates",
                   "-text", stdin=certs[0])
        (OUT / (host + "-leaf.txt")).write_text(leaf)
        def cert_field(key):
            return next((line.partition("=")[2].strip() for line in leaf.splitlines() if line.startswith(key + "=")),
                        "not reported")
        sans = re.search(r"Subject Alternative Name:[^\n]*\n\s*([^\n]+)", leaf)
        return {"status": 200, "finalURL": HOME, "appleSSLTrustVerified": True, "peerChainLength": len(certs),
                "issuer": cert_field("issuer"), "expires": cert_field("notAfter"),
                "subjectAltNames": sans.group(1).strip() if sans else "not reported"}


def desktop():
    run("/usr/bin/sudo", "-n", "/usr/bin/safaridriver", "--enable")
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    endpoint = f"http://127.0.0.1:{port}"
    def command(method, route, body=None, timeout=30):
        data = json.dumps(body).encode() if body is not None else None
        req = request.Request(endpoint + route, data=data, method=method, headers={"Content-Type": "application/json"})
        with LOCAL.open(req, timeout=timeout) as reply:
            value = json.load(reply)["value"]
        if isinstance(value, dict) and "error" in value:
            raise RuntimeError(value.get("message", value["error"]))
        return value

    with (OUT / "safaridriver.log").open("w") as log:
        driver = subprocess.Popen(["/usr/bin/safaridriver", "-p", str(port)], stdout=log, stderr=log)
        session = None
        try:
            for _ in range(20):
                try:
                    command("GET", "/status", timeout=2)
                    break
                except OSError:
                    if driver.poll() is not None:
                        raise RuntimeError("SafariDriver exited before opening a session.")
                    time.sleep(0.5)
            session = command("POST", "/session", {"capabilities": {"alwaysMatch": {
                "browserName": "safari", "acceptInsecureCerts": False, "pageLoadStrategy": "eager"}}})
            base = "/session/" + session["sessionId"]
            capabilities = session["capabilities"]
            if capabilities.get("acceptInsecureCerts") is True:
                raise RuntimeError("Safari session did not enforce certificate checks.")
            command("POST", base + "/url", {"url": "https://gymdrobe.com/"})
            script = """return {url: location.href, title: document.title, secureContext: isSecureContext,
            canonical: document.querySelector('link[rel=canonical]')?.href, shop: !!document.querySelector('a[href^="/shop"]'),
            icons: Array.from(document.querySelectorAll('link[rel~="icon"]'), l=>({href:l.href,sizes:l.sizes.value}))};"""
            for _ in range(20):
                page = command("POST", base + "/execute/sync", {"script": script, "args": []})
                if page["url"] == HOME and page["secureContext"] and "gymdrobe" in page["title"].lower() and page["shop"]:
                    break
                time.sleep(0.5)
            raw = command("GET", base + "/screenshot")
            (OUT / "desktop-safari-viewport.png").write_bytes(base64.b64decode(raw, validate=True))
            if (page["url"] != HOME or not page["secureContext"] or "gymdrobe" not in page["title"].lower()
                    or not page["shop"] or page.get("canonical") != HOME or not page["icons"]):
                raise ValueError("Safari did not show the expected secure canonical storefront and icon declarations: " + str(page))
            return {"version": capabilities.get("browserVersion"), **page}
        finally:
            try:
                if session:
                    command("DELETE", "/session/" + session["sessionId"], timeout=5)
            finally:
                driver.terminate()
                try:
                    driver.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    driver.kill()
                    driver.wait()


def storefront_visible(text):
    # A URL can also appear in an error dialog. Require a complete hostname
    # and visible shopping content, including on the saved catalogue route.
    if not re.search(r"(?<![\w.@-])(?:www\s*\.\s*)?gymdrobe\s*\.\s*com(?![\w.@-])", text, re.I):
        return False
    rows = text.splitlines()
    if re.search(r"\b(women|men|accessories|collections|wishlist|gym clothing|shopping bag)\b", text, re.I):
        return True
    if (any(re.search(r"\bgymdrobe\b(?!\s*\.)", row, re.I) for row in rows)
            and re.search(r"\bsearch for\b", text, re.I)):
        return True
    copy = " ".join(text.lower().split())
    catalogue = "explore the catalogue" in copy and "saved products" in copy
    campaign = any(phrase in copy for phrase in ("the workout edit", "studio collection", "move freely"))
    navigation = ("search products and brands" in copy or "all products" in copy or
                  ("categories" in copy and "brands" in copy) or
                  ("offers" in copy and "account" in copy))
    return catalogue or (campaign and navigation)


def mobile():
    device = json.loads(Path("test-results/ios/simulator.json").read_text())
    udid = device["udid"]
    devices = json.loads(run("xcrun", "simctl", "list", "devices", "booted", "--json"))["devices"]
    if not any(d["udid"] == udid and d["name"] == "GymDrobe shopping tests"
               for rows in devices.values() for d in rows):
        raise ValueError("Expected the disposable iPhone prepared by this job.")
    with tempfile.TemporaryDirectory() as folder:
        # Stock Vision OCR lets us distinguish storefront content from an
        # interstitial without allowing the script to click or dismiss anything.
        # Save a real frame before OCR, even on a runner with a cold SDK cache.
        run("xcrun", "simctl", "launch", udid, "com.apple.mobilesafari", timeout=40)
        run("xcrun", "simctl", "openurl", udid, HOME, timeout=35)
        screen = str(OUT / "iphone-safari-screen.png")
        time.sleep(4)
        run("xcrun", "simctl", "io", udid, "screenshot", screen, timeout=35)
        # Vision has a native Objective-C interface. Compile one small file
        # without building the Swift module graph inside the simulator job.
        source = Path(folder) / "ReadScreen.m"
        source.write_text(r"""
#import <Foundation/Foundation.h>
#import <Vision/Vision.h>
#include <stdio.h>

int main(int argc, char **argv) {
    @autoreleasepool {
        if (argc != 2) return 2;
        NSURL *file = [NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[1]]];
        VNRecognizeTextRequest *request = [[VNRecognizeTextRequest alloc] init];
        request.recognitionLevel = VNRequestTextRecognitionLevelAccurate;
        request.recognitionLanguages = @[@"en-US"];
        request.usesLanguageCorrection = NO;
        VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithURL:file options:@{}];
        NSError *error = nil;
        if (![handler performRequests:@[request] error:&error]) {
            fprintf(stderr, "Vision read failed (%ld)\n", (long)error.code);
            return 1;
        }
        for (VNRecognizedTextObservation *line in request.results) {
            VNRecognizedText *candidate = [line topCandidates:1].firstObject;
            if (candidate.string.length) puts(candidate.string.UTF8String);
        }
        return 0;
    }
}
""")
        reader = str(Path(folder) / "read-screen")
        run("xcrun", "--sdk", "macosx", "clang", "-fobjc-arc", "-fno-modules",
            str(source), "-framework", "Foundation", "-framework", "Vision", "-o", reader, timeout=65)
        for attempt in range(6):
            if attempt:
                time.sleep(4)
                run("xcrun", "simctl", "io", udid, "screenshot", screen, timeout=35)
            text = run(reader, screen, timeout=65)
            (OUT / "iphone-visible-text.txt").write_text(text)
            if re.search(r"not private|not secure|isn.t private|certificate|impersonat|deceptive|fraudulent|"
                         r"privacy error|phishing|unsafe (?:site|website)|dangerous (?:site|website)", text, re.I):
                raise ValueError("Mobile Safari displayed a security warning. See the saved screenshot.")
            print(f"iPhone Safari frame {attempt + 1}: {len(text.splitlines())} OCR lines, "
                  f"host visible={'gymdrobe.com' in text.lower()}, campaign={'workout edit' in text.lower()}")
            if storefront_visible(text):
                return {"runtime": device["runtime"], "device": device["device"], "requestedURL": HOME,
                        "addressAndStorefrontVisible": True}
        raise ValueError("Storefront content was not identified on the iPhone. Inspect the screenshot for setup or loading UI.")


def main():
    if (platform.system() != "Darwin" or os.environ.get("GITHUB_ACTIONS") != "true"
            or os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted"):
        raise SystemExit("Run only in the existing GitHub-hosted Mac simulator job.")
    OUT.mkdir(parents=True, exist_ok=True)
    report = {"scope": "Live production at observation time; independent of the candidate build.",
              "iconEvidence": "Desktop DOM declarations. The WebDriver viewport excludes Safari tab chrome.",
              "observedUTC": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "checks": {}}
    def observe(name, action):
        try:
            report["checks"][name] = {"passed": True, "evidence": action()}
        except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as exc:
            # TimeoutExpired can carry bytes even when run(text=True) was used.
            detail = getattr(exc, "stderr", None)
            if isinstance(detail, bytes):
                detail = detail.decode("utf-8", errors="replace")
            message = str(exc) + (" — " + detail.strip() if detail else "")
            report["checks"][name] = {"passed": False, "detail": message.strip()[:1200]}
            if name in HOSTS:
                report["checks"][name]["peerCertificate"] = "Verified certificate details unavailable"
        check = report["checks"][name]
        summary = check if name != "Desktop Safari" or not check["passed"] else {
            "passed": True, "version": check["evidence"]["version"], "url": check["evidence"]["url"],
            "secureContext": check["evidence"]["secureContext"], "iconCount": len(check["evidence"]["icons"])}
        print(f"LIVE SAFARI {name} {json.dumps(summary)}", flush=True)
        if not check["passed"]:
            print(f"::warning::Live Safari verification for {name} failed. See the preceding result.", flush=True)
        return check["passed"]

    for host in HOSTS:
        observe(host, lambda h=host: check_trust(h))
    if all(check["passed"] for check in report["checks"].values()):
        observe("Desktop Safari", desktop)
        observe("iPhone Safari", mobile)
    else:
        report["browserChecksSkipped"] = "OS HTTPS trust or redirect check failed."
        for name in ("Desktop Safari", "iPhone Safari"):
            print(f'LIVE SAFARI {name} SKIPPED: {report["browserChecksSkipped"]}', flush=True)
    (OUT / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    summary = ["### Live production Safari evidence", "", report["observedUTC"], ""]
    for name, result in report["checks"].items():
        summary.append(f"- {name} — {'passed' if result['passed'] else 'unverified or failed; inspect report.json'}")
    if "browserChecksSkipped" in report:
        summary.append("- " + report["browserChecksSkipped"])
    summary.append("\nArtifacts are under live-safari in the iPhone simulator download.\n")
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as output:
        output.write("\n".join(summary))
    return 0 if all(check["passed"] for check in report["checks"].values()) else 1


if __name__ == "__main__":
    sys.exit(main())
