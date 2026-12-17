// @ts-check
/* The device map. Every acquisition path (LE scan, picker, simulator) funnels its advertisements
   through observe(), so signal handling exists exactly once. */

import { smooth } from "./signal.js";
import { DEVICE_TTL_MS, MAX_DEVICES } from "./config.js";

/**
 * A normalised advertisement, whichever radio produced it.
 * @typedef {{ id: string, rssi: number, at: number, name?: string | null, txPower?: number | null }} Advertisement
 */

/**
 * @typedef {object} DeviceRecord
 * @property {string} id         opaque, origin-scoped id from the browser
 * @property {string} name       empty when the device never advertised one
 * @property {number | null} rssi  last raw reading, dBm
 * @property {number | null} ema   smoothed reading, dBm; null until the first advert
 * @property {number | null} txPower advertised dBm at 1 m
 * @property {number} lastSeen   ms; 0 when never heard
 * @property {boolean} pinned    added by hand: never expires
 */

/** @typedef {{ query?: string, namedOnly?: boolean }} ListFilter */

export class DeviceStore {
  /** @type {Map<string, DeviceRecord>} */
  #devices = new Map();

  get size(){ return this.#devices.size; }

  /** @param {string} id */
  get(id){ return this.#devices.get(id); }

  /**
   * Fold one advertisement into its record, creating the record on first sight.
   * @param {Advertisement} ad
   * @returns {DeviceRecord}
   */
  observe(ad){
    const existing = this.#devices.get(ad.id);
    const d = existing ?? this.#create(ad.id, false);
    if(!Number.isFinite(ad.rssi)) return d;
    if(!existing) this.#devices.set(ad.id, d);
    if(!d.name && ad.name) d.name = ad.name;
    if(ad.txPower != null && Number.isFinite(ad.txPower)) d.txPower = ad.txPower;
    d.rssi = ad.rssi;
    d.ema = smooth(d.ema, ad.rssi);
    d.lastSeen = ad.at;
    if(this.#devices.size > MAX_DEVICES * 2) this.prune(ad.at);
    return d;
  }

  /**
   * Add a hand-picked device. It stays on the list until forgotten, heard or not.
   * @param {string} id
   * @param {string | null | undefined} name
   */
  pin(id, name){
    const d = this.#devices.get(id) ?? this.#create(id, true);
    d.pinned = true;
    this.#devices.set(id, d);
    if(!d.name && name) d.name = name;
    return d;
  }

  /** @param {string} id */
  unpin(id){
    const d = this.#devices.get(id);
    if(d) d.pinned = false;
  }

  /** @param {string} id */
  forget(id){ return this.#devices.delete(id); }

  /**
   * Drop unpinned devices that have been silent too long, then the longest-silent ones beyond
   * MAX_DEVICES. Anyone nearby can advertise under endless addresses, so the map needs a ceiling
   * as well as an expiry.
   * @param {number} now
   * @param {string | null} [keep] an id to retain regardless, i.e. the hunt target
   * @returns {string[]} removed ids
   */
  prune(now, keep = null){
    const removable = [...this.#devices.values()].filter(d => !d.pinned && d.id !== keep);
    const expired = removable.filter(d => now - d.lastSeen > DEVICE_TTL_MS);
    const live = removable.filter(d => now - d.lastSeen <= DEVICE_TTL_MS);
    const excess = live.length > MAX_DEVICES
      ? live.sort((a, b) => a.lastSeen - b.lastSeen).slice(0, live.length - MAX_DEVICES)
      : [];
    const removed = [...expired, ...excess].map(d => d.id);
    removed.forEach(id => this.#devices.delete(id));
    return removed;
  }

  /**
   * The list as shown: strongest first, never-heard devices last, then filtered.
   * The filter matches a case-insensitive substring of the name or id.
   * @param {ListFilter} [filter]
   * @returns {{ rows: DeviceRecord[], total: number }}
   */
  view({ query = "", namedOnly = false } = {}){
    const q = query.trim().toLowerCase();
    const all = [...this.#devices.values()].sort(byStrength);
    const rows = all.filter(d =>
      (!namedOnly || d.name !== "") &&
      (!q || d.name.toLowerCase().includes(q) || d.id.toLowerCase().includes(q)));
    return { rows, total: all.length };
  }

  /**
   * @param {string} id
   * @param {boolean} pinned
   * @returns {DeviceRecord}
   */
  #create(id, pinned){
    /** @type {DeviceRecord} */
    const d = { id, name: "", rssi: null, ema: null, txPower: null, lastSeen: 0, pinned };
    return d;
  }
}

/**
 * The name to show: devices that never advertised one get a placeholder, never their id.
 * @param {string} name
 */
export function displayName(name){
  return name || "Unnamed device";
}

/**
 * Is this record currently silent, for display purposes?
 * @param {DeviceRecord} d
 * @param {number} now
 */
export function isSilent(d, now){
  return d.ema == null || now - d.lastSeen > DEVICE_TTL_MS;
}

/** @param {DeviceRecord} a @param {DeviceRecord} b */
function byStrength(a, b){
  if(a.ema == null) return b.ema == null ? 0 : 1;
  if(b.ema == null) return -1;
  return b.ema - a.ema;
}
