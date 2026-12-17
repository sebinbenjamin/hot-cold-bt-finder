// @ts-check
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createSimulatedRadio, mulberry32, DEFAULT_FLEET } from "../../js/radio/simulated.js";
import { RadioError } from "../../js/radio/radio.js";
import { estimateMetres } from "../../js/signal.js";

/** @typedef {import("../../js/device-store.js").Advertisement} Advertisement */

/** Manual-tick radio, so every test is deterministic. */
const manual = (/** @type {Parameters<typeof createSimulatedRadio>[0]} */ opts = {}) =>
  createSimulatedRadio({ intervalMs: 0, now: () => 0, ...opts });

describe("mulberry32", () => {
  it("is reproducible per seed and uniform-ish in [0, 1)", () => {
    const a = mulberry32(7), b = mulberry32(7), c = mulberry32(8);
    const xs = Array.from({ length: 1000 }, a);
    assert.deepEqual(xs.slice(0, 5), Array.from({ length: 5 }, b));
    assert.notEqual(xs[0], c());
    assert.ok(xs.every(x => x >= 0 && x < 1));
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
    assert.ok(Math.abs(mean - 0.5) < 0.05);
  });
});

describe("simulated radio", () => {
  it("advertises every fleet device on each tick while scanning", async () => {
    const radio = manual();
    /** @type {Advertisement[]} */
    const seen = [];
    await radio.scan(ad => seen.push(ad));
    radio.control.tick();
    assert.deepEqual(seen.map(a => a.id).sort(), DEFAULT_FLEET.map(d => d.id).sort());
    assert.ok(seen.filter(a => a.name === null).length >= 1, "fleet includes unnamed devices");
  });

  it("is deterministic for a seed", async () => {
    const run = async () => {
      const radio = manual({ seed: 3 });
      /** @type {number[]} */
      const rssi = [];
      await radio.scan(ad => rssi.push(ad.rssi));
      for(let i = 0; i < 5; i++) radio.control.tick();
      return rssi;
    };
    assert.deepEqual(await run(), await run());
  });

  it("produces RSSI consistent with the distance model the app inverts", async () => {
    const radio = manual({ noiseDb: 0, drift: 0 });
    radio.control.setDistance("sim-keys", 5);
    /** @type {number[]} */
    const rssi = [];
    await radio.scan(ad => { if(ad.id === "sim-keys") rssi.push(ad.rssi); });
    radio.control.tick();
    assert.ok(Math.abs(estimateMetres(rssi[0], null) - 5) < 0.3);
  });

  it("gets stronger as a device is brought closer", async () => {
    const radio = manual({ noiseDb: 0 });
    /** @type {number[]} */
    const rssi = [];
    await radio.scan(ad => { if(ad.id === "sim-watch") rssi.push(ad.rssi); });
    for(const m of [20, 10, 5, 1]){ radio.control.setDistance("sim-watch", m); radio.control.tick(); }
    assert.equal(rssi.length, 4);
    for(let i = 1; i < rssi.length; i++) assert.ok(rssi[i] > rssi[i - 1]);
  });

  it("keeps readings finite after invalid control inputs", async () => {
    const radio = manual();
    radio.control.setNoise(Infinity);
    radio.control.setDistance("sim-watch", NaN);
    const seen = /** @type {number[]} */ ([]);
    await radio.scan(ad => { if(ad.id === "sim-watch") seen.push(ad.rssi); });
    radio.control.tick();
    assert.ok(Number.isFinite(seen[0]));
  });

  it("goes quiet when silenced and stops delivering after stop()", async () => {
    const radio = manual();
    let count = 0;
    const sub = await radio.scan(() => count++);
    radio.control.setSilent("sim-keys", true);
    radio.control.tick();
    assert.equal(count, DEFAULT_FLEET.length - 1);
    sub.stop();
    radio.control.tick();
    assert.equal(count, DEFAULT_FLEET.length - 1);
  });

  it("picks by case-sensitive prefix, preferring an unpicked device", async () => {
    const radio = manual();
    assert.equal((await radio.pick({ namePrefix: "Ea" })).id, "sim-buds");
    await assert.rejects(radio.pick({ namePrefix: "ea" }), e => e instanceof RadioError && e.code === "Cancelled");
    const first = await radio.pick({});
    const second = await radio.pick({});
    assert.notEqual(first.id, second.id);
  });

  it("delivers only the watched device to a watcher", async () => {
    const radio = manual();
    const picked = await radio.pick({ namePrefix: "Watch" });
    /** @type {string[]} */
    const ids = [];
    await picked.watch(ad => ids.push(ad.id));
    radio.control.tick();
    radio.control.tick();
    assert.deepEqual(ids, ["sim-watch", "sim-watch"]);
  });

  it("can mimic Chrome without the flag: no scanning, picker still works", async () => {
    const radio = manual({ canScan: false });
    assert.equal((await radio.capabilities()).canScan, false);
    await assert.rejects(radio.scan(() => {}), e => e instanceof RadioError && e.code === "NotSupportedError");
    assert.equal((await radio.pick({ namePrefix: "Keys" })).id, "sim-keys");
  });

  it("fails the next scan on request, then recovers", async () => {
    const radio = manual();
    radio.control.failNextScan("NotAllowedError");
    await assert.rejects(radio.scan(() => {}), e => e instanceof RadioError && e.code === "NotAllowedError");
    const sub = await radio.scan(() => {});
    sub.stop();
  });

  it("runs its own timer only while someone listens", async t => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    let n = 0;
    const radio = createSimulatedRadio({ intervalMs: 5 });
    const sub = await radio.scan(() => n++);
    t.mock.timers.tick(40);
    sub.stop();
    const after = n;
    assert.equal(after, 8 * DEFAULT_FLEET.length);
    t.mock.timers.tick(30);
    assert.equal(n, after);
  });
});
