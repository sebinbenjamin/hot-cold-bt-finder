// @ts-check
/* The radio seam. The app talks to a Radio, never to navigator.bluetooth directly, so the same
   controller runs against real Web Bluetooth or the deterministic simulator (?sim).

   A Radio offers two acquisition paths, mirroring Web Bluetooth:
   - scan(): every advertisement nearby (requestLEScan; flag-gated).
   - pick(): one user-chosen device, then watch() it for advertisements (requestDevice +
     watchAdvertisements; the latter is flag-gated too).
   Both deliver the same normalised Advertisement, so signal handling exists once. */

/** @typedef {import("../device-store.js").Advertisement} Advertisement */
/** @typedef {(ad: Advertisement) => void} AdvertListener */

/**
 * @typedef {object} Capabilities
 * @property {boolean} hasBluetooth
 * @property {boolean | null} available  null when the browser can't say
 * @property {boolean} canScan
 * @property {boolean} canWatch
 * @property {unknown} [error]          raised while probing, kept for diagnostics
 */

/** @typedef {{ stop(): void }} Subscription */

/**
 * @typedef {object} PickedDevice
 * @property {string} id
 * @property {string} name
 * @property {(onAdvert: AdvertListener) => Promise<Subscription>} watch
 */

/**
 * @typedef {object} Radio
 * @property {"web-bluetooth" | "simulated"} kind
 * @property {() => Promise<Capabilities>} capabilities
 * @property {(onAdvert: AdvertListener) => Promise<Subscription>} scan
 * @property {(opts: { namePrefix?: string }) => Promise<PickedDevice>} pick
 */

/**
 * Wrap a teardown so stop() is safe to call any number of times.
 * @param {() => void} teardown
 * @returns {Subscription}
 */
export function subscription(teardown){
  let active = true;
  return { stop(){ if(!active) return; active = false; teardown(); } };
}

/**
 * Every radio failure surfaces as a RadioError whose `code` is either the DOMException name
 * (NotAllowedError, NotFoundError, ...) or one of our own: PermissionTimeout, AvailabilityTimeout,
 * Cancelled, NoSignalApi, Unavailable. The original error stays on `cause` for diagnostics.
 */
export class RadioError extends Error {
  /**
   * @param {string} code
   * @param {string} [message]
   * @param {unknown} [cause]
   */
  constructor(code, message = code, cause){
    super(message, { cause });
    this.name = "RadioError";
    this.code = code;
  }

  /**
   * @param {unknown} err
   * @param {string} [fallbackCode]
   */
  static from(err, fallbackCode = "Error"){
    if(err instanceof RadioError) return err;
    const e = /** @type {{ name?: unknown, message?: unknown } | null | undefined} */ (err);
    const code = typeof e?.name === "string" && e.name ? e.name : fallbackCode;
    const message = typeof e?.message === "string" && e.message ? e.message : code;
    return new RadioError(code, message, err);
  }
}
