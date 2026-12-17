// @ts-check
/* Signal maths. Pure functions of their arguments: no DOM, no clock, no Bluetooth. Everything
   the instrument shows is derived from these, which is what makes it unit-testable. */

import {
  ALPHA, RSSI_MIN, RSSI_MAX, TX_POWER, PATH_LOSS,
  TREND_WINDOW_MS, TREND_DEADBAND_DB, TREND_MIN_SAMPLES,
  CLICK_SLOWEST_MS, CLICK_FASTEST_MS
} from "./config.js";

/** @typedef {{ t: number, ema: number }} Sample  A smoothed reading at time `t` (ms). */

/** @typedef {{ kind: "settling" } | { kind: "warmer" | "colder" | "steady", delta: number }} Trend */

/**
 * Exponential moving average step. The first sample seeds the average.
 * @param {number | null} prev
 * @param {number} sample
 * @param {number} [alpha]
 */
export function smooth(prev, sample, alpha = ALPHA){
  if(prev == null || !Number.isFinite(prev)) return Number.isFinite(sample) ? sample : RSSI_MIN;
  if(!Number.isFinite(sample)) return prev;
  return prev + (Number.isFinite(alpha) ? alpha : ALPHA) * (sample - prev);
}

/**
 * Normalise RSSI onto 0..1 across the gauge's range. This single value drives the needle, arc,
 * glow, trace and click cadence.
 * @param {number} rssi dBm
 */
export function strength(rssi){
  if(!Number.isFinite(rssi)) return 0;
  return Math.max(0, Math.min(1, (rssi - RSSI_MIN) / (RSSI_MAX - RSSI_MIN)));
}

/**
 * Log-distance path-loss estimate. Indoors this is off by a factor of two or more, which is why
 * callers show it through describeDistance() rather than as a number.
 * @param {number} rssi dBm
 * @param {number | null | undefined} txPower advertised dBm at 1 m, if any
 * @returns {number} metres
 */
export function estimateMetres(rssi, txPower){
  const tx = txPower != null && Number.isFinite(txPower) ? txPower : TX_POWER;
  if(!Number.isFinite(rssi)) rssi = RSSI_MIN;
  return Math.pow(10, (tx - rssi) / (10 * PATH_LOSS));
}

/**
 * Deliberately vague wording: false precision would mislead more than it helps.
 * @param {number} metres
 */
export function describeDistance(metres){
  if(metres < 0.6) return "arm's length";
  if(metres < 1.5) return "about a metre";
  if(metres < 25) return `about ${metres.toFixed(metres < 10 ? 1 : 0)} m`;
  return "25 m or more";
}

/**
 * The distance line as shown under the list rows and the hunt readout.
 * @param {number} rssi dBm
 * @param {number | null | undefined} txPower
 */
export function distanceText(rssi, txPower){
  return `${describeDistance(estimateMetres(rssi, txPower))} away`;
}

/**
 * Warmer/colder is the slope of the smoothed line: the latest sample against the oldest one
 * still inside the window, with a deadband so noise reads as "steady".
 * @param {readonly Sample[]} history oldest first
 * @param {number} now ms
 * @returns {Trend}
 */
export function trend(history, now){
  if(history.length < TREND_MIN_SAMPLES) return { kind: "settling" };
  const last = history[history.length - 1];
  let past = last;
  for(let i = history.length - 2; i >= 0; i--){
    if(now - history[i].t > TREND_WINDOW_MS) break;
    past = history[i];
  }
  if(past === last) return { kind: "settling" };
  const delta = last.ema - past.ema;
  if(delta > TREND_DEADBAND_DB) return { kind: "warmer", delta };
  if(delta < -TREND_DEADBAND_DB) return { kind: "colder", delta };
  return { kind: "steady", delta };
}

/**
 * Click interval for a given strength: linear from slowest (far) to fastest (close).
 * @param {number} p strength, 0..1
 * @returns {number} ms
 */
export function clickInterval(p){
  if(!Number.isFinite(p)) return CLICK_SLOWEST_MS;
  const clamped = Math.max(0, Math.min(1, p));
  return Math.round(CLICK_SLOWEST_MS - clamped * (CLICK_SLOWEST_MS - CLICK_FASTEST_MS));
}
