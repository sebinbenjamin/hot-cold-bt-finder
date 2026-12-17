// @ts-check
/* One hunt: the target's smoothed history and everything the hunt screen derives from it.
   readout() is a pure projection, so the copy on screen is testable without a DOM. */

import { strength, distanceText, trend } from "./signal.js";
import { HISTORY_MAX_SAMPLES, HISTORY_SPAN_MS, TARGET_LOST_MS } from "./config.js";

/** @typedef {import("./signal.js").Sample} Sample */

/**
 * @typedef {object} Readout
 * @property {"waiting" | "live" | "lost"} state
 * @property {number} p          0..1 strength; 0 unless live
 * @property {string} rssi       display text for the big number
 * @property {string} distance
 * @property {"neutral" | "warmer" | "colder"} tone
 * @property {string} word
 * @property {string} why
 */

export class HuntSession {
  /** @type {Sample[]} */
  #history = [];
  #lastHeard = 0;
  /** @type {number | null} */
  #txPower = null;

  /** @param {string} id */
  constructor(id){ this.id = id; }

  /** @returns {readonly Sample[]} oldest first */
  get history(){ return this.#history; }

  /**
   * Record the target's latest smoothed reading.
   * @param {number} ema dBm
   * @param {number | null} txPower
   * @param {number} at ms
   */
  feed(ema, txPower, at){
    this.#history.push({ t: at, ema });
    this.#lastHeard = at;
    this.#txPower = txPower;
    const cutoff = at - HISTORY_SPAN_MS;
    let drop = Math.max(0, this.#history.length - HISTORY_MAX_SAMPLES);
    while(drop < this.#history.length && this.#history[drop].t < cutoff) drop++;
    if(drop) this.#history.splice(0, drop);
  }

  /** Heard before, but not for TARGET_LOST_MS. @param {number} now */
  isLost(now){
    return this.#history.length > 0 && now - this.#lastHeard > TARGET_LOST_MS;
  }

  /** Has a current reading: the click track should be sounding. @param {number} now */
  isLive(now){
    return this.#history.length > 0 && !this.isLost(now);
  }

  /**
   * Strength that drives the click cadence; 0 (the slowest pace) unless live.
   * @param {number} now
   */
  pace(now){
    const last = this.#history.at(-1);
    return last && this.isLive(now) ? strength(last.ema) : 0;
  }

  /**
   * @param {number} now
   * @returns {Readout}
   */
  readout(now){
    const last = this.#history.at(-1);
    if(!last){
      return { state: "waiting", p: 0, rssi: "--", distance: "waiting for a signal",
               tone: "neutral", word: "Hold still", why: "Waiting for the first reading" };
    }
    const base = {
      p: strength(last.ema),
      rssi: String(Math.round(last.ema)),
      distance: distanceText(last.ema, this.#txPower)
    };
    if(this.isLost(now)){
      return { ...base, state: "lost", p: 0, tone: "neutral",
               word: "Lost it", why: `No signal for ${TARGET_LOST_MS / 1000} seconds` };
    }
    const t = trend(this.#history, this.#lastHeard);
    switch(t.kind){
      case "settling":
        return { ...base, state: "live", tone: "neutral", word: "Hold still", why: "Building a baseline" };
      case "warmer":
        return { ...base, state: "live", tone: "warmer", word: "Warmer",
                 why: `Up ${t.delta.toFixed(1)} dB — keep going` };
      case "colder":
        return { ...base, state: "live", tone: "colder", word: "Colder",
                 why: `Down ${Math.abs(t.delta).toFixed(1)} dB — turn around` };
      default:
        return { ...base, state: "live", tone: "neutral", word: "No change",
                 why: "Move further before deciding" };
    }
  }
}
