// @ts-check
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { smooth, strength, estimateMetres, describeDistance, trend, clickInterval } from "../../js/signal.js";
import {
  RSSI_MIN, RSSI_MAX, TX_POWER, TREND_WINDOW_MS, TREND_DEADBAND_DB, TREND_MIN_SAMPLES,
  CLICK_SLOWEST_MS, CLICK_FASTEST_MS
} from "../../js/config.js";

/** Evenly spaced samples ending at `now`, oldest first. */
function series(/** @type {number[]} */ values, now = 10_000, stepMs = 200){
  return values.map((ema, i) => ({ t: now - (values.length - 1 - i) * stepMs, ema }));
}

it("keeps non-finite inputs out of the gauge, distance and cadence", () => {
  for(const bad of [NaN, Infinity, -Infinity]){
    assert.equal(smooth(null, bad), RSSI_MIN);
    assert.equal(smooth(-60, bad), -60);
    assert.equal(smooth(bad, -60), -60);
    assert.equal(smooth(-60, -70, bad), smooth(-60, -70));
    assert.equal(strength(bad), 0);
    assert.equal(estimateMetres(TX_POWER, bad), 1);
    assert.equal(estimateMetres(bad, null), estimateMetres(RSSI_MIN, null));
    assert.equal(clickInterval(bad), CLICK_SLOWEST_MS);
  }
});

describe("smooth", () => {
  it("seeds from the first sample", () => assert.equal(smooth(null, -70), -70));
  it("moves a fraction alpha towards the sample", () => assert.equal(smooth(-80, -60, 0.25), -75));
  it("converges on a constant input", () => {
    let v = smooth(null, -90);
    for(let i = 0; i < 100; i++) v = smooth(v, -50);
    assert.ok(Math.abs(v - -50) < 1e-6);
  });
});

describe("strength", () => {
  it("maps the gauge range onto 0..1", () => {
    assert.equal(strength(RSSI_MIN), 0);
    assert.equal(strength(RSSI_MAX), 1);
    assert.equal(strength((RSSI_MIN + RSSI_MAX) / 2), 0.5);
  });
  it("clamps readings outside the range", () => {
    assert.equal(strength(RSSI_MIN - 30), 0);
    assert.equal(strength(RSSI_MAX + 30), 1);
  });
});

describe("estimateMetres", () => {
  it("is one metre when RSSI equals the reference power", () => {
    assert.equal(estimateMetres(TX_POWER, null), 1);
  });
  it("prefers the advertised txPower over the assumed one", () => {
    assert.equal(estimateMetres(-40, -40), 1);
    assert.notEqual(estimateMetres(-40, null), 1);
  });
  it("grows tenfold per 20 dB in free space", () => {
    assert.ok(Math.abs(estimateMetres(TX_POWER - 20, null) - 10) < 1e-9);
  });
});

describe("describeDistance", () => {
  for(const [m, text] of /** @type {const} */ ([
    [0.3, "arm's length"],
    [1, "about a metre"],
    [3.14, "about 3.1 m"],
    [12.4, "about 12 m"],
    [80, "25 m or more"]
  ])){
    it(`${m} m reads "${text}"`, () => assert.equal(describeDistance(m), text));
  }
});

describe("trend", () => {
  const now = 10_000;

  it("settles until enough samples exist", () => {
    const few = series(Array(TREND_MIN_SAMPLES - 1).fill(-70), now);
    assert.deepEqual(trend(few, now), { kind: "settling" });
  });

  it("reads warmer when the line rises past the deadband", () => {
    const t = trend(series([-80, -79, -78, -76, -74, -72], now), now);
    assert.equal(t.kind, "warmer");
    assert.ok("delta" in t && t.delta > TREND_DEADBAND_DB);
  });

  it("reads colder when the line falls past the deadband", () => {
    assert.equal(trend(series([-60, -62, -64, -66, -68, -70], now), now).kind, "colder");
  });

  it("reads steady inside the deadband", () => {
    assert.equal(trend(series([-70, -70.5, -69.5, -70, -70.4, -70.6], now), now).kind, "steady");
  });

  it("measures only within the window", () => {
    // A big rise long ago, flat inside the window: steady, not warmer.
    const old = series([-95, -95, -95], now - TREND_WINDOW_MS - 5000);
    const recent = series([-60, -60, -60, -60, -60, -60], now);
    assert.equal(trend([...old, ...recent], now).kind, "steady");
  });

  it("settles when only the latest reading falls inside the window", () => {
    const slow = series(Array(TREND_MIN_SAMPLES).fill(-70), now, TREND_WINDOW_MS + 1);
    assert.deepEqual(trend(slow, now), { kind: "settling" });
  });

  it("settles when every sample is older than the window", () => {
    const stale = series(Array(8).fill(-70), now - TREND_WINDOW_MS - 1000);
    assert.deepEqual(trend(stale, now), { kind: "settling" });
  });
});

describe("clickInterval", () => {
  it("spans slowest to fastest", () => {
    assert.equal(clickInterval(0), CLICK_SLOWEST_MS);
    assert.equal(clickInterval(1), CLICK_FASTEST_MS);
  });
  it("clamps out-of-range strength", () => {
    assert.equal(clickInterval(-1), CLICK_SLOWEST_MS);
    assert.equal(clickInterval(2), CLICK_FASTEST_MS);
  });
  it("gets faster as strength rises", () => {
    assert.ok(clickInterval(0.7) < clickInterval(0.3));
  });
});
