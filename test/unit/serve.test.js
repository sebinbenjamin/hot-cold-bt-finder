// @ts-check
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStaticServer } from "../../scripts/serve.js";

/** @type {string} */ let dir;
/** @type {string} */ let root;
/** @type {import("node:http").Server} */ let server;
/** @type {number} */ let port;

/**
 * Raw request: fetch() would normalise the path and forbid setting Host.
 * @param {string} path
 * @param {{ host?: string | null, method?: string }} [opts]
 * @returns {Promise<{ status: number | undefined, headers: import("node:http").IncomingHttpHeaders, body: string }>}
 */
const get = (path, { host = `localhost:${port}`, method = "GET" } = {}) =>
  new Promise((resolve, reject) => {
    const headers = host === null ? {} : { host };
    request({ host: "127.0.0.1", port, path, method, setHost: false, headers }, res => {
      let body = "";
      res.on("data", c => { body += c; });
      res.on("end", () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body
      }));
    }).on("error", reject).end();
  });

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "serve-test-"));
  root = join(dir, "root");
  await mkdir(join(root, ".git"), { recursive: true });
  await mkdir(join(root, "js"));
  await mkdir(join(root, "fonts"));
  await writeFile(join(root, "index.html"), "home");
  await writeFile(join(root, "js", "a.js"), "export {};");
  await writeFile(join(root, "fonts", "a.woff2"), "wOF2");
  await writeFile(join(root, "fonts", "LICENSE.TXT"), "©");
  await writeFile(join(root, ".git", "config"), "private");
  await writeFile(join(dir, "outside.txt"), "private");
  server = createStaticServer(root);
  await new Promise(r => server.listen(0, "127.0.0.1", () => r(undefined)));
  port = /** @type {import("node:net").AddressInfo} */ (server.address()).port;
});

after(async () => {
  await new Promise(r => server.close(r));
  await rm(dir, { recursive: true, force: true });
});

describe("dev server", () => {
  it("serves the index, modules and fonts with MIME types and nosniff", async () => {
    const index = await get("/");
    assert.equal(index.body, "home");
    assert.equal(index.headers["x-content-type-options"], "nosniff");
    assert.match((await get("/js/a.js")).headers["content-type"] ?? "", /^text\/javascript/);
    assert.equal((await get("/fonts/a.woff2")).headers["content-type"], "font/woff2");
    const license = await get("/fonts/LICENSE.TXT");
    assert.equal(license.headers["content-type"], "text/plain; charset=utf-8");
    assert.equal(license.headers["content-length"], "2");
  });

  it("answers HEAD without a body", async () => {
    const r = await get("/", { method: "HEAD" });
    assert.equal(r.status, 200);
    assert.equal(r.headers["content-length"], "4");
    assert.equal(r.body, "");
  });

  for(const path of ["/%", "/%00"]){
    it(`rejects invalid path ${path} before file lookup`, async () => {
      const r = await get(path);
      assert.equal(r.status, 400);
      assert.equal(r.headers["x-content-type-options"], "nosniff");
      assert.equal(r.headers["cache-control"], "no-store");
    });
  }

  it("returns 404 for a directory without an index", async () => {
    assert.equal((await get("/js/")).status, 404);
  });

  for(const path of ["/.git/config", "/%2egit/config", "/js/../.git/config", "/js/..%2f.git%2fconfig",
                     "/../outside.txt", "/..%2foutside.txt", "/..%5coutside.txt"]){
    it(`does not serve ${path}`, async () => {
      const r = await get(path);
      assert.equal(r.status, 404);
      assert.doesNotMatch(r.body, /private/);
    });
  }

  it("does not follow symlinks outside the root or into dotfiles", async t => {
    try{
      await symlink(join(dir, "outside.txt"), join(root, "escape.txt"));
      await symlink(join(root, ".git", "config"), join(root, "dotlink.txt"));
      await symlink(join(dir, "outside.txt"), join(root, "fonts", "index.html"));
    }catch(err){
      if(/** @type {{ code?: string }} */ (err)?.code === "EPERM") return t.skip("OS forbids unprivileged symlinks");
      throw err;
    }
    for(const path of ["/escape.txt", "/dotlink.txt", "/fonts/"]){
      const r = await get(path);
      assert.equal(r.status, 404);
      assert.doesNotMatch(r.body, /private/);
    }
  });

  it("refuses a Host that is not loopback, so DNS rebinding reads nothing", async () => {
    assert.equal((await get("/", { host: `evil.example:${port}` })).status, 403);
    assert.equal((await get("/", { host: `localhost.evil.example:${port}` })).status, 403);
  });

  it("requires Host and accepts the loopback IP", async () => {
    assert.equal((await get("/", { host: null })).status, 403);
    assert.equal((await get("/", { host: "127.0.0.1" })).status, 200);
  });

  it("only answers reads and advertises the allowed methods", async () => {
    const r = await get("/", { method: "POST" });
    assert.equal(r.status, 405);
    assert.equal(r.headers.allow, "GET, HEAD");
  });
});
