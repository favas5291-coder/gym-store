// WebKitGTK has no CDP network throttle. Pace encrypted tunnels without altering TLS,
// selected image URLs or browser caching. All connections share one quota per direction.
import http from "node:http";
import net from "node:net";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

export async function createWebKitLink(hosts) {
  const totals = new Map(),
    sockets = new Set(),
    queues = { up: 0, down: 0 };
  const proxy = http.createServer((_req, res) => {
    res.writeHead(405);
    res.end();
  });
  function track(socket) {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
    return socket;
  }
  async function toOrigin(host, port) {
    if (["127.0.0.1", "localhost"].includes(host) || !process.env.HTTPS_PROXY) {
      const socket = track(net.connect(port, host));
      await once(socket, "connect");
      return socket;
    }
    const upstream = new URL(process.env.HTTPS_PROXY);
    if (upstream.protocol !== "http:")
      throw new Error("HTTPS_PROXY must use a CONNECT-capable HTTP proxy");
    return new Promise((resolve, reject) => {
      const headers = upstream.username
        ? {
            "Proxy-Authorization":
              "Basic " +
              Buffer.from(
                decodeURIComponent(upstream.username) +
                  ":" +
                  decodeURIComponent(upstream.password),
              ).toString("base64"),
          }
        : {};
      const req = http.request({
        hostname: upstream.hostname,
        port: upstream.port || 80,
        method: "CONNECT",
        path: host + ":" + port,
        headers,
      });
      req.on("error", reject);
      req.on("connect", (res, socket, head) => {
        if (res.statusCode !== 200) {
          socket.destroy();
          reject(new Error("Image origin inaccessible"));
          return;
        }
        if (head.length) socket.unshift(head);
        resolve(track(socket));
      });
      req.end();
    });
  }
  async function pump(source, dest, direction, host) {
    const rate = direction === "down" ? 200000 : 93750;
    try {
      for await (const chunk of source) {
        for (let offset = 0; offset < chunk.length; offset += 8192) {
          const bytes = chunk.subarray(offset, offset + 8192);
          const now = performance.now();
          // A new transmission after idle includes half of the configured round trip.
          const start =
            queues[direction] < now - 75
              ? now + 75
              : Math.max(now, queues[direction]);
          queues[direction] = start + (bytes.length * 1000) / rate;
          await delay(Math.max(0, queues[direction] - now));
          if (!dest.write(bytes)) await once(dest, "drain");
          if (direction === "down")
            totals.set(host, (totals.get(host) || 0) + bytes.length);
        }
      }
      dest.end();
    } catch {
      dest.destroy();
    }
  }
  proxy.on("connect", async (req, client, head) => {
    track(client);
    try {
      const url = new URL("https://" + req.url);
      if (!hosts.has(url.hostname)) {
        client.end("HTTP/1.1 403 Forbidden\r\n\r\n");
        return;
      }
      const origin = await toOrigin(url.hostname, Number(url.port) || 443);
      client.write("HTTP/1.1 200 Connection established\r\n\r\n");
      if (head.length) client.unshift(head);
      client.on("close", () => origin.destroy());
      origin.on("close", () => client.destroy());
      void pump(client, origin, "up", url.host);
      void pump(origin, client, "down", url.host);
    } catch {
      client.destroy();
    }
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  return {
    url: "http://127.0.0.1:" + proxy.address().port,
    totals,
    close: () => {
      for (const s of sockets) s.destroy();
      proxy.close();
    },
  };
}
