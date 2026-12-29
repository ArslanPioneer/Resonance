import http from "node:http";
import os from "node:os";
import {
  readFileSync,
  createReadStream,
  statSync,
  mkdirSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { resolve, sep, extname } from "node:path";
import { build } from "vite";
import QRCode from "qrcode";
const ips = Object.values(os.networkInterfaces())
  .flat()
  .filter((i) => i?.family === "IPv4" && !i.internal)
  .map((i) => i.address);
const host =
  process.env.PREVIEW_HOST ||
  ips.find((i) => i.startsWith("192.168.")) ||
  ips.find((i) => /^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(i));
if (!host || !ips.includes(host)) throw Error("請指定區域網路 PREVIEW_HOST");
const port = Number(process.env.PORT || 5186);
const url = "http://" + host + ":" + port + "/";
const base = resolve(".preview/web");
mkdirSync(".preview", { recursive: true });
let version = "";
let busy = true;
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".wav": "audio/wav",
  ".png": "image/png",
  ".jpg": "image/jpeg",
};
const server = http.createServer((req, res) => {
  const fail = (code = 404) => {
    res.writeHead(code);
    res.end();
  };
  if (
    req.headers.host !== host + ":" + port ||
    !["GET", "HEAD"].includes(req.method)
  )
    return fail(403);
  const path = req.url.split("?")[0];
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; media-src 'self' blob:; img-src 'self' blob: data:; frame-ancestors 'none'; object-src 'none'",
  );
  if (path === "/revision") {
    res.end(version);
    return;
  }
  if (!/^\/[a-zA-Z0-9._/-]*$/.test(path) || path.includes("..")) return fail();
  const f = resolve(base, path === "/" ? "index.html" : path.slice(1));
  const type = mime[extname(f)];
  if (
    !type ||
    !f.startsWith(base + sep) ||
    !existsSync(f) ||
    !statSync(f).isFile()
  )
    return fail();
  res.setHeader("Content-Type", type);
  if (path === "/" || path === "/index.html") {
    const html = readFileSync(f, "utf8");
    res.end(
      html.replace(
        "</body>",
        "<script>let v='" +
          version +
          "';setInterval(async()=>{try{const r=await fetch('/revision');if(r.ok&&v!==await r.text())location.reload()}catch{}},1800)</script></body>",
      ),
    );
    return;
  }
  const size = statSync(f).size;
  const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
  const start = range ? +range[1] : 0,
    end = range?.[2] ? Math.min(+range[2], size - 1) : size - 1;
  if (start > end) return fail(416);
  if (range)
    res.setHeader("Content-Range", "bytes " + start + "-" + end + "/" + size);
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Content-Length", end - start + 1);
  res.writeHead(range ? 206 : 200);
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  const stream = createReadStream(f, { start, end });
  stream.on("error", () => res.destroy());
  res.on("close", () => stream.destroy());
  stream.pipe(res);
});
const watcher = await build({
  build: { outDir: ".preview/web", emptyOutDir: true, watch: {}, minify: true },
});
watcher.on("event", async (e) => {
  if (e.code === "ERROR") {
    console.error(e.error);
    return;
  }
  if (e.code === "END") {
    version = String(Date.now());
    if (busy) {
      busy = false;
      await QRCode.toFile(".preview/iPhone.png", url, {
        width: 400,
        margin: 3,
        errorCorrectionLevel: "M",
      });
      server.listen(port, host, () => {
        console.log(url);
        writeFileSync(
          ".preview/server.json",
          JSON.stringify({ pid: process.pid, url }),
        );
      });
    }
  }
});
