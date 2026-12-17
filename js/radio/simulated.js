// @ts-check
/* A deterministic simulated radio for ?sim: a demo with no hardware, and the seam the end-to-end
   suite drives. Devices sit at a distance that drifts on a seeded random walk; RSSI follows the
   same log-distance model the app inverts, plus Gaussian noise, so the instrument behaves as it
   would in the field. Nothing here is loaded unless ?sim is in the URL. */

import { RadioError, subscription } from "./radio.js";
import { PATH_LOSS, TX_POWER } from "../config.js";

/** @typedef {import("./radio.js").Radio} Radio */
/** @typedef {import("./radio.js").AdvertListener} AdvertListener */

/**
 * @typedef {object} SimDeviceSpec
 * @property {string} id
 * @property {string} name     "" for a device that advertises no name
 * @property {number} metres   starting distance
 * @property {number} [txPower] advertised dBm at 1 m; omitted means none in the advert
 */

/** @type {readonly SimDeviceSpec[]} */
export const DEFAULT_FLEET = Object.freeze([
  { id: "sim-keys", name: "Keys tag", metres: 7 },
  { id: "sim-buds", name: "Earbuds", metres: 3, txPower: -62 },
  { id: "sim-watch", name: "Watch", metres: 1.2 },
  { id: "sim-tv", name: "Living room TV", metres: 9, txPower: -50 },
  { id: "sim-anon-a", name: "", metres: 14 },
  { id: "sim-anon-b", name: "", metres: 22 }
]);

const MIN_METRES = 0.3, MAX_METRES = 40;

/**
 * @typedef {object} SimDevice
 * @property {string} id
 * @property {string} name
 * @property {number} metres
 * @property {number | null} txPower
 * @property {boolean} held    distance fixed by the controller; no drift
 * @property {boolean} silent  stops advertising
 */

/**
 * @typedef {object} SimControl
 * @property {() => Array<{ id: string, name: string, metres: number, silent: boolean }>} devices
 * @property {(spec: SimDeviceSpec) => void} add
 * @property {(id: string, metres: number) => void} setDistance  fixes the distance; drift stops
 * @property {(id: string) => void} release                       resume drifting
 * @property {(id: string, silent: boolean) => void} setSilent
 * @property {(db: number) => void} setNoise
 * @property {(code: string) => void} failNextScan  the next scan() rejects with this RadioError code
 * @property {() => void} tick                                    advance one step by hand
 */

/**
 * @param {object} [opts]
 * @param {number} [opts.seed]
 * @param {readonly SimDeviceSpec[]} [opts.fleet]
 * @param {number} [opts.intervalMs] advert period; 0 means only control.tick() advances
 * @param {number} [opts.noiseDb]    standard deviation of RSSI noise
 * @param {number} [opts.drift]      per-step log-normal distance drift
 * @param {boolean} [opts.canScan]   false mimics Chrome without the flag: picker path only
 * @param {() => number} [opts.now]
 * @returns {Radio & { control: SimControl }}
 */
export function createSimulatedRadio({
  seed = 1,
  fleet = DEFAULT_FLEET,
  intervalMs = 125,
  noiseDb = 2.5,
  drift = 0.02,
  canScan = true,
  now = Date.now
} = {}){
  const random = mulberry32(seed);
  if(!Number.isFinite(noiseDb)) noiseDb = 0;
  const gaussian = () => {
    // Box-Muller; 1 - random() keeps log() away from zero.
    const u = 1 - random(), v = random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  /** @type {Map<string, SimDevice>} */
  const devices = new Map();
  /** @param {SimDeviceSpec} s */
  const add = s => devices.set(s.id, {
    id: s.id, name: s.name, metres: clampMetres(s.metres),
    txPower: s.txPower != null && Number.isFinite(s.txPower) ? s.txPower : null, held: false, silent: false
  });
  fleet.forEach(add);

  /** @type {Set<AdvertListener>} every advert */
  const scanners = new Set();
  /** @type {Map<string, Set<AdvertListener>>} one device's adverts */
  const watchers = new Map();
  /** @type {Set<string>} */
  const picked = new Set();
  /** @type {ReturnType<typeof setInterval> | null} */
  let timer = null;

  function tick(){
    const at = now();
    for(const d of devices.values()){
      if(!d.held) d.metres = clampMetres(d.metres * Math.exp(gaussian() * drift));
      if(d.silent) continue;
      const tx = d.txPower ?? TX_POWER;
      const rssi = Math.round(tx - 10 * PATH_LOSS * Math.log10(d.metres) + gaussian() * noiseDb);
      const ad = { id: d.id, name: d.name || null, rssi, txPower: d.txPower, at };
      scanners.forEach(fn => fn(ad));
      watchers.get(d.id)?.forEach(fn => fn(ad));
    }
  }

  // One shared ticker, running only while someone is listening.
  const listening = () => scanners.size > 0 || [...watchers.values()].some(s => s.size > 0);
  const sync = () => {
    if(intervalMs <= 0) return;
    if(listening() && timer == null) timer = setInterval(tick, intervalMs);
    else if(!listening() && timer != null){ clearInterval(timer); timer = null; }
  };

  /**
   * @param {Set<AdvertListener>} set
   * @param {AdvertListener} fn
   */
  const subscribe = (set, fn) => {
    set.add(fn);
    sync();
    return subscription(() => { set.delete(fn); sync(); });
  };

  /** @type {string | null} the next scan() rejects with this RadioError code */
  let failNextScan = null;

  /** @param {string} id */
  const get = id => {
    const d = devices.get(id);
    if(!d) throw new Error(`No simulated device "${id}".`);
    return d;
  };

  return {
    kind: "simulated",

    async capabilities(){
      return { hasBluetooth: true, available: true, canScan, canWatch: true };
    },

    async scan(onAdvert){
      if(!canScan) throw new RadioError("NotSupportedError", "Simulated scanning is switched off.");
      if(failNextScan){
        const code = failNextScan;
        failNextScan = null;
        throw new RadioError(code, `Simulated ${code}.`);
      }
      return subscribe(scanners, onAdvert);
    },

    // Stands in for Chrome's chooser: the first device whose name starts with the prefix
    // (case-sensitive, as the real filter is), preferring one not picked yet. No match is what
    // a user dismissing an empty chooser looks like.
    async pick({ namePrefix = "" } = {}){
      const matches = [...devices.values()].filter(d => d.name && d.name.startsWith(namePrefix));
      const d = matches.find(m => !picked.has(m.id)) ?? matches[0];
      if(!d) throw new RadioError("Cancelled", "No simulated device matches that prefix.");
      picked.add(d.id);
      return {
        id: d.id,
        name: d.name,
        async watch(onAdvert){
          let set = watchers.get(d.id);
          if(!set){ set = new Set(); watchers.set(d.id, set); }
          return subscribe(set, onAdvert);
        }
      };
    },

    control: {
      devices: () => [...devices.values()].map(({ id, name, metres, silent }) => ({ id, name, metres, silent })),
      add,
      setDistance(id, metres){ const d = get(id); d.metres = clampMetres(metres); d.held = true; },
      release(id){ get(id).held = false; },
      setSilent(id, silent){ get(id).silent = silent; },
      setNoise(db){ if(Number.isFinite(db)) noiseDb = Math.max(0, db); },
      failNextScan(code){ failNextScan = code; },
      tick
    }
  };
}

/** @param {number} m */
function clampMetres(m){
  return Number.isFinite(m) ? Math.max(MIN_METRES, Math.min(MAX_METRES, m)) : MAX_METRES;
}

/**
 * Small, fast, seedable PRNG: same seed, same fleet behaviour, every run.
 * @param {number} seed
 * @returns {() => number} uniform in [0, 1)
 */
export function mulberry32(seed){
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
