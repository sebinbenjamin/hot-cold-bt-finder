// @ts-check
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createWakeLock } from "../../js/wake-lock.js";

/** A fake Navigator whose wake-lock requests resolve only when the test says so. */
function fakeNav(){
  /** @type {Array<{ released: boolean, releases: number, release(): Promise<void> }>} */
  const sentinels = [];
  /** @type {Array<() => void>} */
  const resolvers = [];
  const nav = {
    wakeLock: {
      request(){
        return new Promise(resolve => {
          resolvers.push(() => {
            const s = { released: false, releases: 0, async release(){ this.released = true; this.releases++; } };
            sentinels.push(s);
            resolve(s);
          });
        });
      }
    }
  };
  const settleAll = async () => { resolvers.splice(0).forEach(r => r()); await new Promise(r => setImmediate(r)); };
  return { nav: /** @type {Navigator} */ (/** @type {unknown} */ (nav)), sentinels, resolvers, settleAll };
}

describe("wake lock", () => {
  it("clears a rejected request so another acquire can succeed", async t => {
    const f = fakeNav();
    const request = t.mock.method(f.nav.wakeLock, "request");
    request.mock.mockImplementationOnce(async () => { throw new Error("denied"); });
    const lock = createWakeLock(f.nav);
    await lock.acquire();
    assert.equal(request.mock.callCount(), 1);
    const next = lock.acquire();
    await f.settleAll();
    await next;
    assert.equal(f.sentinels.length, 1);
  });

  it("retries once when visibility returns before the pending request rejects", async t => {
    const f = fakeNav();
    const request = t.mock.method(f.nav.wakeLock, "request", async () => { throw new Error("hidden"); });
    const lock = createWakeLock(f.nav);
    const first = lock.acquire();
    await Promise.all([first, lock.reacquire(), lock.reacquire()]);
    assert.equal(request.mock.callCount(), 2);
  });

  it("holds one lock while wanted", async () => {
    const f = fakeNav();
    const lock = createWakeLock(f.nav);
    const p = lock.acquire();
    await f.settleAll();
    await p;
    assert.equal(f.sentinels.length, 1);
    assert.equal(f.sentinels[0].released, false);
    lock.release();
    assert.equal(f.sentinels[0].released, true);
  });

  it("shares one request between overlapping acquires", async () => {
    const f = fakeNav();
    const lock = createWakeLock(f.nav);
    void lock.acquire();
    void lock.acquire();
    assert.equal(f.resolvers.length, 1);
    await f.settleAll();
    lock.release();
    assert.ok(f.sentinels.every(s => s.released), "no sentinel is left holding the screen on");
  });

  it("releases a lock that arrives after release()", async () => {
    const f = fakeNav();
    const lock = createWakeLock(f.nav);
    void lock.acquire();
    lock.release();
    await f.settleAll();
    assert.equal(f.sentinels[0].released, true);
  });

  it("keeps a late lock when wanted again before it arrived", async () => {
    const f = fakeNav();
    const lock = createWakeLock(f.nav);
    void lock.acquire();
    lock.release();
    void lock.acquire();
    await f.settleAll();
    assert.equal(f.sentinels.length, 1);
    assert.equal(f.sentinels[0].released, false);
  });

  it("reacquires only when wanted, after the browser dropped the lock", async () => {
    const f = fakeNav();
    const lock = createWakeLock(f.nav);
    await lock.reacquire();
    assert.equal(f.resolvers.length, 0);

    void lock.acquire();
    await f.settleAll();
    f.sentinels[0].released = true;           // the browser drops it when the page is hidden
    void lock.reacquire();
    await f.settleAll();
    assert.equal(f.sentinels.length, 2);
  });

  it("reacquires cleanly if called right as a released request settles", async () => {
    const f = fakeNav();
    const lock = createWakeLock(f.nav);
    const first = lock.acquire();
    lock.release();
    const retry = first.then(() => lock.acquire());
    f.resolvers.splice(0).forEach(r => r());
    await first;
    assert.equal(f.resolvers.length, 1, "starts a new request instead of reusing the settled one");
    await f.settleAll();
    await retry;
    assert.equal(f.sentinels.length, 2);
    assert.equal(f.sentinels[0].released, true);
    assert.equal(f.sentinels[1].released, false);
  });

  it("does nothing where the API is missing", async () => {
    const lock = createWakeLock(/** @type {Navigator} */ ({}));
    await lock.acquire();
    lock.release();
  });
});
