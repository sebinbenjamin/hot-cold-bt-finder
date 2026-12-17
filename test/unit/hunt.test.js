// @ts-check
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { HuntSession } from "../../js/hunt.js";
import { HISTORY_MAX_SAMPLES, HISTORY_SPAN_MS, TARGET_LOST_MS } from "../../js/config.js";

describe("HuntSession", () => {
  it("waits for a first reading", () => {
    const r = new HuntSession("x").readout(0);
    assert.equal(r.state, "waiting");
    assert.equal(r.rssi, "--");
    assert.equal(r.p, 0);
  });

  it("asks the user to hold still while building a baseline", () => {
    const h = new HuntSession("x");
    h.feed(-70, null, 0);
    const r = h.readout(0);
    assert.equal(r.state, "live");
    assert.equal(r.word, "Hold still");
    assert.equal(r.rssi, "-70");
  });

  it("calls warmer as the signal climbs", () => {
    const h = new HuntSession("x");
    [-80, -78, -76, -74, -72, -70].forEach((v, i) => h.feed(v, null, i * 200));
    const r = h.readout(1000);
    assert.equal(r.tone, "warmer");
    assert.equal(r.word, "Warmer");
    assert.deepEqual(h.readout(1000 + TARGET_LOST_MS - 1), r);
    assert.match(r.why, /^Up 10\.0 dB/);
  });

  it("calls colder as the signal falls", () => {
    const h = new HuntSession("x");
    [-60, -62, -64, -66, -68, -70].forEach((v, i) => h.feed(v, null, i * 200));
    assert.equal(h.readout(1000).word, "Colder");
    assert.deepEqual(h.readout(1000 + TARGET_LOST_MS - 1), h.readout(1000));
  });

  it("is lost after the silence threshold, and paces at zero", () => {
    const h = new HuntSession("x");
    h.feed(-50, null, 0);
    assert.equal(h.isLost(TARGET_LOST_MS), false);
    assert.ok(h.pace(TARGET_LOST_MS) > 0);
    assert.equal(h.isLost(TARGET_LOST_MS + 1), true);
    assert.equal(h.pace(TARGET_LOST_MS + 1), 0);
    const r = h.readout(TARGET_LOST_MS + 1);
    assert.equal(r.state, "lost");
    assert.equal(r.word, "Lost it");
    assert.equal(r.p, 0);
  });

  it("is live only between the first reading and going lost", () => {
    const h = new HuntSession("x");
    assert.equal(h.isLive(0), false);
    assert.equal(h.pace(0), 0);
    h.feed(-60, null, 0);
    assert.equal(h.isLive(TARGET_LOST_MS), true);
    assert.equal(h.isLive(TARGET_LOST_MS + 1), false);
  });

  it("uses the advertised txPower for distance", () => {
    const h = new HuntSession("x");
    h.feed(-40, -40, 0);
    assert.equal(h.readout(0).distance, "about a metre away");
  });

  it("retains only the newest readings during a burst", () => {
    const h = new HuntSession("x");
    for(let t = 0; t < HISTORY_MAX_SAMPLES + 10; t++) h.feed(-60, null, t);
    assert.equal(h.history.length, HISTORY_MAX_SAMPLES);
    assert.equal(h.history[0].t, 10);
  });

  it("trims history by age below the sample cap", () => {
    const h = new HuntSession("x");
    for(let t = 0; t <= HISTORY_SPAN_MS * 2; t += 1000) h.feed(-60, null, t);
    const first = h.history[0].t, last = h.history[h.history.length - 1].t;
    assert.equal(last - first, HISTORY_SPAN_MS);
  });
});
