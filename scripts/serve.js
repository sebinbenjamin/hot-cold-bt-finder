// @ts-check
/* Zero-dependency static server for local development and the end-to-end suite. Serves the repo
   root the way GitHub Pages does. localhost is a secure context, which Web Bluetooth requires.

   Usage: node scripts/serve.js [port]   (default 8000, or $PORT) */

import { createServer } from "node:http";
import { readFile, realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** @type {Record<string, string>} */
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8"
};

// Only loopback names. A page elsewhere that rebinds its own DNS name to 127.0.0.1 still sends
// that name as Host, so this stops it reading the working copy through the browser.
const LOCAL_HOST = /^(localhost|127\.0\.0\.1)(:\d+)?$/i;

/**
 * @param {string} rootDir directory to serve
 * @returns {import("node:http").Server}
 */
export function createStaticServer(rootDir){
  return createServer(async (req, res) => {
    /** @param {number} status @param {string} text */
    const refuse = (status, text) => {
      res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" }).end(text);
    };
    if(!LOCAL_HOST.test(req.headers.host ?? "")) return refuse(403, "Forbidden");
    if(req.method !== "GET" && req.method !== "HEAD") return refuse(405, "Method not allowed");
    try{
      const root = await realpath(rootDir);
      const path = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname);
      // Judge the resolved path, not the requested one, so encodings, symlinks and Windows short
      // names can't reach outside the root or into .git and other dotfiles.
      let file = await realpath(join(root, path));
      if((await stat(file)).isDirectory()) file = await realpath(join(file, "index.html"));
      const inside = relative(root, file);
      if(isAbsolute(inside) || inside.split(sep).some(part => part.startsWith("."))) return refuse(404, "Not found");
      const body = await readFile(file);
      res.writeHead(200, {
        "Content-Type": TYPES[extname(file)] ?? "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store"
      }).end(body);
    }catch{
      refuse(404, "Not found");
    }
  });
}

if(import.meta.main){
  const root = fileURLToPath(new URL("..", import.meta.url));
  const port = Number(process.argv[2] ?? process.env.PORT ?? 8000);
  createStaticServer(root).listen(port, "127.0.0.1", () => {
    console.log(`Serving ${root} at http://localhost:${port}/`);
  });
}
