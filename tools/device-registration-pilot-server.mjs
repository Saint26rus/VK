// Standalone test listener: exposes only the device registration pilot.
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { GET, POST } from "../src/app/device-registration/route.ts";

const origin = process.env.RENDER_EXTERNAL_URL;
if (
  process.env.TAPLI_DEVICE_PILOT_ISOLATED !== "1" ||
  !origin ||
  !/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(origin) ||
  (process.env.TAPLI_DEVICE_PILOT_KEY || "").length < 32
) {
  throw new Error("Missing isolated pilot configuration");
}

const host = new URL(origin).host;
const server = createServer(async (req, res) => {
  const fail = (status) => {
    res.writeHead(status, {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(status === 404 ? "Not found" : "Request failed");
  };
  try {
    if (req.method === "GET" && req.url === "/healthz") {
      res.writeHead(200, {
        "Content-Type": "text/plain",
        "Cache-Control": "no-store",
      });
      return res.end("OK");
    }
    if (
      req.headers.host !== host ||
      !req.url?.startsWith("/") ||
      req.url.startsWith("//")
    ) return fail(404);
    const url = new URL(req.url, origin);
    if (url.origin !== origin || url.pathname !== "/device-registration")
      return fail(404);
    if (req.method !== "GET" && req.method !== "POST") return fail(405);
    req.setTimeout(10000, () => req.destroy());
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      if (typeof value === "string") headers.set(name, value);
      else if (Array.isArray(value)) headers.set(name, value.join(", "));
    }
    const options = { method: req.method, headers };
    if (req.method === "POST") {
      options.body = Readable.toWeb(req);
      options.duplex = "half";
    }
    const request = new Request(url, options);
    const result = await (req.method === "GET" ? GET(request) : POST(request));
    res.writeHead(result.status, Object.fromEntries(result.headers));
    res.end(Buffer.from(await result.arrayBuffer()));
  } catch {
    // Never log a request body, cookie, device attribute or challenge.
    if (!res.headersSent) fail(500);
    else res.destroy();
  }
});
server.requestTimeout = 15000;
server.headersTimeout = 10000;
server.maxHeadersCount = 50;
server.listen(Number(process.env.PORT || 10000), "0.0.0.0", () => {
  console.log("Isolated Tapli registration pilot listening");
});
