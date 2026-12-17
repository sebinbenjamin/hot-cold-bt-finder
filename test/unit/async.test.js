// @ts-check
import { describe, it, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { withTimeout } from "../../js/async.js";

/** A promise with its settle functions exposed. */
function deferred(){
  /** @type {(v: string) => void} */ let resolve = () => {};
  /** @type {(e: unknown) => void} */ let reject = () => {};
  /** @type {Promise<string>} */
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const flush = () => new Promise(r => setImmediate(r));

describe("withTimeout", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
  afterEach(() => mock.timers.reset());

  it("resolves with the value when the promise wins", async () => {
    const d = deferred();
    const p = withTimeout(d.promise, 1000, () => new Error("late"));
    d.resolve("ok");
    assert.equal(await p, "ok");
  });

  it("passes the promise's own rejection through", async () => {
    const d = deferred();
    const p = withTimeout(d.promise, 1000, () => new Error("late"));
    d.reject(new Error("boom"));
    await assert.rejects(p, /boom/);
  });

  it("rejects with the timeout error when the deadline wins", async () => {
    const d = deferred();
    const p = withTimeout(d.promise, 1000, () => new Error("too slow"));
    mock.timers.tick(1000);
    await assert.rejects(p, /too slow/);
  });

  it("handles a late rejection after reporting the timeout", async () => {
    const d = deferred();
    const dispose = mock.fn();
    const p = withTimeout(d.promise, 1000, () => new Error("too slow"), dispose);
    mock.timers.tick(1000);
    await assert.rejects(p, /too slow/);
    d.reject(new Error("late rejection"));
    await flush();
    assert.equal(dispose.mock.callCount(), 0);
  });

  it("disposes a value that arrives after the deadline", async () => {
    const d = deferred();
    const dispose = mock.fn();
    const p = withTimeout(d.promise, 1000, () => new Error("too slow"), dispose);
    mock.timers.tick(1000);
    await assert.rejects(p);
    d.resolve("late handle");
    await flush();
    assert.deepEqual(dispose.mock.calls.map(c => c.arguments), [["late handle"]]);
  });

  it("does not dispose a value that arrived in time", async () => {
    const d = deferred();
    const dispose = mock.fn();
    const p = withTimeout(d.promise, 1000, () => new Error("x"), dispose);
    d.resolve("ok");
    await p;
    mock.timers.tick(5000);
    assert.equal(dispose.mock.callCount(), 0);
  });
});
