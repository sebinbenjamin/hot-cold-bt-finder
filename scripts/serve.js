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
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8"
};

// Only loopback names. A page elsewhere that rebinds its own DNS name to 127.0.0.1 still sends
// that name as Host, so this stops it reading the working copy through the browser.
const LOCAL_HOST = /^(localhost|127\.0\.0\.1)(:\d+)?$/i;

/** @param {string} root @param {string} file */
function insideRoot(root, file){
  const path = relative(root, file);
  return !isAbsolute(path) && !path.split(sep).some(part => part.startsWith("."));
}

/**
 * @param {string} rootDir directory to serve
 * @returns {import("node:http").Server}
 */
export function createStaticServer(rootDir){
  // Let the loopback check handle missing Host headers too.
  return createServer({ requireHostHeader: false }, async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    /** @param {number} status @param {string} text */
    const refuse = (status, text) => {
      res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" }).end(text);
    };
    if(!LOCAL_HOST.test(req.headers.host ?? "")) return refuse(403, "Forbidden");
    if(req.method !== "GET" && req.method !== "HEAD"){
      res.setHeader("Allow", "GET, HEAD");
      return refuse(405, "Method not allowed");
    }
    let path;
    try{
      path = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname);
    }catch{
      return refuse(400, "Bad Request");
    }
    if(path.includes("\0")) return refuse(400, "Bad Request");
    try{
      const root = await realpath(rootDir);
      // Judge the resolved path, not the requested one, so encodings, symlinks and Windows short
      // names can't reach outside the root or into .git and other dotfiles.
      let file = await realpath(join(root, path));
      if(!insideRoot(root, file)) return refuse(404, "Not found");
      let info = await stat(file);
      if(info.isDirectory()){
        file = await realpath(join(file, "index.html"));
        if(!insideRoot(root, file)) return refuse(404, "Not found");
        info = await stat(file);
      }
      if(!info.isFile()) return refuse(404, "Not found");
      const body = req.method === "HEAD" ? undefined : await readFile(file);
      res.writeHead(200, {
        "Content-Type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
        "Content-Length": body?.length ?? info.size
      }).end(body);
    }catch{
      refuse(404, "Not found");
    }
  });
}

if(import.meta.main){
  const root = fileURLToPath(new URL("..", import.meta.url));
  const input = process.argv[2] ?? process.env.PORT ?? "8000";
  const port = Number(input);
  if(!/^\d+$/.test(input) || port > 65535){
    console.error("Port must be an integer from 0 to 65535.");
    process.exit(1);
  }
  const server = createStaticServer(root);
  server.listen(port, "127.0.0.1", () => {
    const address = server.address();
    if(address && typeof address !== "string") console.log(`Serving ${root} at http://localhost:${address.port}/`);
  });
}
