"""Serve the compiled frontend and an isolated supplier API to the local iOS simulator."""
import base64
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

output = Path("evidence")
state = {"uploads": 0, "workerVersion": 1, "events": []}
account = "507f1f77bcf86cd799439011"
photo = "507f1f77bcf86cd799439012"
class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory="dist", **kwargs)
    def reply(self, data, mime="application/json"):
        data = json.dumps(data).encode() if mime == "application/json" else data
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)
    def do_GET(self):
        route = urlsplit(self.path).path
        if route == "/__state":
            return self.reply(state)
        if route.startswith("/api/"):
            records = {"/api/auth/me": {"user": {"id": account, "role": "supplier", "name": "Fixture supplier"}},
                       "/api/products": {"products": [], "total": 0},
                       "/api/auth/draft-key": {"key": base64.b64encode(bytes([3]) * 32).decode()},
                       "/api/marketplace/me": {"account": {"id": account, "status": "active", "business": {"displayName":"Fixture supplier","brands":["Fixture"],"categories":["Clothing"]}}}}
            return self.reply({"success": True, **records.get(route, {})})
        if route == "/sw.js":
            worker = Path("dist/sw.js").read_text()
            if state["workerVersion"] == 2:
                worker = worker.replace("gymdrobe-offline-", "gymdrobe-offline-shortcut-test-")
            return self.reply(worker.encode(), "application/javascript")
        if route == "/__shortcut.js":
            return self.reply(Path(".qa-safari/shortcut.js").read_bytes(), "application/javascript")
        if route == "/__driver.js":
            return self.reply(Path("tests/safari-draft-driver.js").read_bytes(), "application/javascript")
        if route in ("/", "/supplier/new"):
            data = Path("dist/index.html").read_text().replace("</body>", '<script type="module" src="/__shortcut.js"></script></body>')
            return self.reply(data.encode(), "text/html")
        return super().do_GET()
    def do_POST(self):
        route = urlsplit(self.path).path
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        if route == "/api/marketplace/media":
            state["uploads"] += 1
            response = {"success": True, "media":{"id":photo, "url":"/api/marketplace/media/"+photo, "preview":"/brand/gymdrobe-wordmark-green.png"}}
        elif route == "/__simulator_result":
            state["events"].append(json.loads(body))
            response = {"ok": True}
        elif route == "/__update":
            state["workerVersion"] = 2
            response = {"ok": True}
        else:
            response = {"success": True}
        (output / "shortcut-state.json").write_text(json.dumps(state, indent=2))
        self.reply(response)
ThreadingHTTPServer(("127.0.0.1", 4268), Handler).serve_forever()
