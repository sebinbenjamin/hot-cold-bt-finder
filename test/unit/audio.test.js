// @ts-check
import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { ClickTrack, Metronome } from "../../js/audio.js";
import { CLICK_FASTEST_MS, CLICK_SLOWEST_MS } from "../../js/config.js";

/** @param {import("node:test").TestContext} t @param {object} target @param {string} key @param {unknown} value */
function stub(t, target, key, value){
  const original = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { configurable: true, value });
  t.after(() => {
    if(original) Object.defineProperty(target, key, original);
    else Reflect.deleteProperty(target, key);
  });
}

describe("ClickTrack", () => {
  it("only schedules running audio and respects independent sound and buzz switches", t => {
    const vibrate = mock.fn();
    stub(t, navigator, "vibrate", vibrate);
    const frequency = { value: 0 };
    const start = mock.fn();
    const createOscillator = mock.fn(() => ({
      frequency, start, stop(){}, connect(){ return { connect(){} }; }
    }));
    const ctx = {
      state: "suspended", currentTime: 1, resume: mock.fn(async () => {}),
      createOscillator,
      createGain: () => ({ gain: { setValueAtTime(){}, exponentialRampToValueAtTime(){} } })
    };
    stub(t, globalThis, "AudioContext", class { constructor(){ return ctx; } });
    const track = new ClickTrack();
    track.unlock();
    assert.equal(ctx.resume.mock.callCount(), 1);
    track.click(NaN);
    assert.equal(createOscillator.mock.callCount(), 0);
    assert.deepEqual(vibrate.mock.calls[0].arguments, [14]);
    ctx.state = "running";
    track.buzz = false;
    track.click(Infinity);
    assert.equal(start.mock.callCount(), 1);
    assert.equal(frequency.value, 620);
    assert.equal(vibrate.mock.callCount(), 1);
    track.sound = false;
    track.buzz = true;
    track.click(1);
    assert.equal(createOscillator.mock.callCount(), 1);
    assert.deepEqual(vibrate.mock.calls[1].arguments, [36]);
  });

  it("survives failed construction", t => {
    stub(t, globalThis, "AudioContext", class { constructor(){ throw new Error("blocked"); } });
    const track = new ClickTrack();
    track.unlock();
    track.click(1);
  });

  it("survives failed vibration and oscillator creation independently", t => {
    const fail = mock.fn(() => { throw new Error("blocked"); });
    stub(t, navigator, "vibrate", fail);
    class Context {
      state = "running";
      createOscillator = fail;
    }
    const track = new ClickTrack();
    stub(t, globalThis, "AudioContext", Context);
    track.unlock();
    track.click(1);
    assert.equal(fail.mock.callCount(), 2);
  });
});

describe("Metronome", () => {
  it("changes cadence each beat and keeps start and stop idempotent", t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let beats = 0;
    const metro = new Metronome(() => ++beats === 1 ? 0 : 1);
    metro.start();
    metro.start();
    assert.equal(metro.running, true);
    t.mock.timers.tick(CLICK_SLOWEST_MS - 1);
    assert.equal(beats, 1);
    t.mock.timers.tick(1);
    assert.equal(beats, 2);
    t.mock.timers.tick(CLICK_FASTEST_MS);
    assert.equal(beats, 3);
    metro.stop();
    metro.stop();
    t.mock.timers.tick(CLICK_SLOWEST_MS);
    assert.equal(beats, 3);
    assert.equal(metro.running, false);
    metro.start();
    assert.equal(beats, 4);
    metro.stop();
  });

  it("stops cleanly after a failed beat", t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let beats = 0;
    const metro = new Metronome(() => {
      if(++beats === 2) throw new Error("failed beat");
      return 1;
    });
    metro.start();
    t.mock.timers.tick(CLICK_FASTEST_MS);
    assert.equal(metro.running, false);
    metro.start();
    assert.equal(beats, 3);
    metro.stop();
  });
});
