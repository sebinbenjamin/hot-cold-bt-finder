// @ts-check
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DeviceStore, isSilent } from "../../js/device-store.js";
import { DEVICE_TTL_MS, MAX_DEVICES } from "../../js/config.js";

/**
 * @param {string} id
 * @param {number} rssi
 * @param {number} at
 * @param {Partial<import("../../js/device-store.js").Advertisement>} [extra]
 */
const ad = (id, rssi, at, extra = {}) => ({ id, rssi, at, ...extra });

describe("DeviceStore.observe", () => {
  it("ignores invalid readings and preserves the last finite transmit power", () => {
    const s = new DeviceStore();
    s.observe(ad("bad", NaN, 1));
    assert.equal(s.size, 0);
    const d = s.observe(ad("a", -60, 1, { txPower: -55 }));
    const before = { ...d };
    s.observe(ad("a", Infinity, 2, { txPower: -40 }));
    assert.deepEqual(d, before);
    s.observe(ad("a", -70, 3, { txPower: NaN }));
    assert.equal(d.txPower, -55);
  });

  it("bounds a flood even when the prune timer is throttled", () => {
    const s = new DeviceStore();
    for(let i = 0; i <= 2 * MAX_DEVICES; i++) s.observe(ad(String(i), -60, i));
    assert.equal(s.size, MAX_DEVICES);
    assert.ok(s.get(String(2 * MAX_DEVICES)));
  });

  it("creates a record on first sight", () => {
    const s = new DeviceStore();
    const d = s.observe(ad("a", -60, 1, { name: "Tag", txPower: -50 }));
    assert.deepEqual(d, { id: "a", name: "Tag", rssi: -60, ema: -60, txPower: -50, lastSeen: 1, pinned: false });
    assert.equal(s.size, 1);
  });

  it("smooths repeated readings and tracks the latest raw one", () => {
    const s = new DeviceStore();
    s.observe(ad("a", -80, 1));
    const d = s.observe(ad("a", -60, 2));
    assert.equal(d.rssi, -60);
    assert.equal(d.ema, -75);
    assert.equal(d.lastSeen, 2);
  });

  it("back-fills a name that arrives later but never overwrites one", () => {
    const s = new DeviceStore();
    s.observe(ad("a", -60, 1));
    assert.equal(s.observe(ad("a", -60, 2, { name: "First" })).name, "First");
    assert.equal(s.observe(ad("a", -60, 3, { name: "Second" })).name, "First");
  });

  it("keeps the last advertised txPower when an advert omits it", () => {
    const s = new DeviceStore();
    s.observe(ad("a", -60, 1, { txPower: -55 }));
    assert.equal(s.observe(ad("a", -60, 2, { txPower: null })).txPower, -55);
  });
});

describe("DeviceStore.pin / forget", () => {
  it("unpins without losing the reading and tolerates missing ids", () => {
    const s = new DeviceStore();
    s.observe(ad("a", -60, 1));
    s.pin("a", "Tag");
    s.unpin("a");
    s.unpin("missing");
    assert.equal(s.get("a")?.pinned, false);
    assert.equal(s.get("a")?.ema, -60);
  });

  it("pins a device that has not been heard yet", () => {
    const s = new DeviceStore();
    const d = s.pin("p", "Picked");
    assert.equal(d.pinned, true);
    assert.equal(d.ema, null);
    assert.equal(d.name, "Picked");
  });

  it("pins an already-scanned device without losing its signal", () => {
    const s = new DeviceStore();
    s.observe(ad("a", -60, 1));
    const d = s.pin("a", "Name");
    assert.equal(d.ema, -60);
    assert.equal(d.pinned, true);
  });

  it("forgets", () => {
    const s = new DeviceStore();
    s.pin("p", "");
    assert.equal(s.forget("p"), true);
    assert.equal(s.get("p"), undefined);
  });
});

describe("DeviceStore.prune", () => {
  it("drops unpinned devices silent past the TTL", () => {
    const s = new DeviceStore();
    s.observe(ad("old", -60, 0));
    s.observe(ad("fresh", -60, DEVICE_TTL_MS));
    assert.deepEqual(s.prune(DEVICE_TTL_MS + 1), ["old"]);
    assert.equal(s.size, 1);
  });

  it("keeps pinned devices and the named keeper", () => {
    const s = new DeviceStore();
    s.pin("pinned", "");
    s.observe(ad("target", -60, 0));
    assert.deepEqual(s.prune(DEVICE_TTL_MS * 10, "target"), []);
    assert.equal(s.size, 2);
  });
});

describe("DeviceStore.prune under a flood of addresses", () => {
  it("keeps the most recently heard MAX_DEVICES, plus pinned devices and the target", () => {
    const s = new DeviceStore();
    s.pin("pinned", "");
    s.observe(ad("target", -60, 0));
    for(let i = 0; i < MAX_DEVICES + 50; i++) s.observe(ad(`flood-${i}`, -60, 1 + i));
    const removed = s.prune(MAX_DEVICES + 51, "target");
    assert.deepEqual(removed, Array.from({ length: 50 }, (_, i) => `flood-${i}`));
    assert.equal(s.size, MAX_DEVICES + 2);
    assert.ok(s.get("pinned") && s.get("target"));
  });
});

describe("DeviceStore.view", () => {
  const build = () => {
    const s = new DeviceStore();
    s.observe(ad("id-weak", -90, 1, { name: "Weak tag" }));
    s.observe(ad("id-strong", -40, 1, { name: "Strong Watch" }));
    s.observe(ad("id-anon", -60, 1));
    s.pin("id-picked", "Picked");                         // never heard: sorts last
    return s;
  };

  it("sorts strongest first with unheard devices last", () => {
    assert.deepEqual(build().view().rows.map(d => d.id), ["id-strong", "id-anon", "id-weak", "id-picked"]);
  });

  it("filters by case-insensitive name or id substring", () => {
    const s = build();
    assert.deepEqual(s.view({ query: "watch" }).rows.map(d => d.id), ["id-strong"]);
    assert.deepEqual(s.view({ query: "ANON" }).rows.map(d => d.id), ["id-anon"]);
    assert.equal(s.view({ query: "  " }).rows.length, 4);
  });

  it("hides unnamed devices when asked", () => {
    assert.ok(!build().view({ namedOnly: true }).rows.some(d => d.id === "id-anon"));
  });

  it("reports the unfiltered total", () => {
    const v = build().view({ query: "zzz" });
    assert.equal(v.rows.length, 0);
    assert.equal(v.total, 4);
  });
});

describe("isSilent", () => {
  it("is silent before the first reading and after the TTL", () => {
    const s = new DeviceStore();
    assert.equal(isSilent(s.pin("p", ""), 0), true);
    const d = s.observe(ad("a", -60, 1000));
    assert.equal(isSilent(d, 1000 + DEVICE_TTL_MS), false);
    assert.equal(isSilent(d, 1001 + DEVICE_TTL_MS), true);
  });
});
