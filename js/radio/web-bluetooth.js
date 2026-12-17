// @ts-check
/* Radio backed by the real Web Bluetooth API. Dependencies are injected so the lifecycle rules
   below (listener cleanup, late-scan disposal, error mapping) are unit-tested against a fake. */

import { RadioError, subscription } from "./radio.js";
import { withTimeout } from "../async.js";
import { AVAILABILITY_TIMEOUT_MS, SCAN_PERMISSION_TIMEOUT_MS } from "../config.js";

/** @typedef {import("./radio.js").Radio} Radio */
/** @typedef {import("./radio.js").AdvertListener} AdvertListener */
/** @typedef {import("./radio.js").Capabilities} Capabilities */

/**
 * @param {object} deps
 * @param {Bluetooth | undefined} deps.bluetooth   navigator.bluetooth
 * @param {boolean} [deps.canWatch]               BluetoothDevice.prototype.watchAdvertisements exists
 * @param {() => number} [deps.now]
 * @param {number} [deps.permissionTimeoutMs]
 * @param {number} [deps.availabilityTimeoutMs]
 * @returns {Radio}
 */
export function createWebBluetoothRadio({
  bluetooth,
  canWatch = typeof BluetoothDevice !== "undefined" && "watchAdvertisements" in BluetoothDevice.prototype,
  now = Date.now,
  permissionTimeoutMs = SCAN_PERMISSION_TIMEOUT_MS,
  availabilityTimeoutMs = AVAILABILITY_TIMEOUT_MS
}){
  /**
   * An `advertisementreceived` handler that normalises the event and drops ones without RSSI.
   * @param {AdvertListener} onAdvert
   * @returns {(e: Event) => void}
   */
  const listenerFor = onAdvert => e => {
    const ev = /** @type {BluetoothAdvertisingEvent} */ (e);
    if(ev.rssi == null || !Number.isFinite(ev.rssi)) return;
    onAdvert({
      id: ev.device.id,
      name: ev.device.name || ev.name || null,
      rssi: ev.rssi,
      txPower: ev.txPower != null && Number.isFinite(ev.txPower) ? ev.txPower : null,
      at: now()
    });
  };

  /** @returns {Bluetooth} */
  const requireBluetooth = () => {
    if(!bluetooth) throw new RadioError("Unavailable", "Web Bluetooth is not available in this browser.");
    return bluetooth;
  };

  return {
    kind: "web-bluetooth",

    async capabilities(){
      if(!bluetooth) return { hasBluetooth: false, available: null, canScan: false, canWatch: false };
      /** @type {Capabilities} */
      const caps = {
        hasBluetooth: true,
        available: null,
        canScan: typeof bluetooth.requestLEScan === "function",
        canWatch
      };
      if(typeof bluetooth.getAvailability === "function"){
        // Bounded: startup waits on this, and an unanswered probe must not lock the buttons.
        try{
          caps.available = await withTimeout(bluetooth.getAvailability(), availabilityTimeoutMs,
            () => new RadioError("AvailabilityTimeout", `getAvailability() did not settle within ${availabilityTimeoutMs} ms.`));
        }catch(err){ caps.error = err; }
      }
      return caps;
    },

    async scan(onAdvert){
      const bt = requireBluetooth();
      if(typeof bt.requestLEScan !== "function") throw new RadioError("NotSupportedError", "requestLEScan is not exposed.");

      const listener = listenerFor(onAdvert);
      // Attach before requesting: the first adverts can arrive before the promise settles.
      bt.addEventListener("advertisementreceived", listener);

      /** @type {BluetoothLEScan} */
      let scan;
      try{
        scan = await withTimeout(
          bt.requestLEScan({ acceptAllAdvertisements: true, keepRepeatedDevices: true }),
          permissionTimeoutMs,
          () => new RadioError("PermissionTimeout", `requestLEScan() did not settle within ${permissionTimeoutMs} ms.`),
          // The scan may still start after we gave up on it. Nobody holds that handle, so stop
          // it on arrival rather than leave the radio busy invisibly.
          late => { try{ late.stop(); }catch{ /* already stopped */ } });
      }catch(err){
        bt.removeEventListener("advertisementreceived", listener);
        throw RadioError.from(err);
      }

      return subscription(() => {
        try{ scan.stop(); }catch{ /* already stopped */ }
        bt.removeEventListener("advertisementreceived", listener);
      });
    },

    async pick({ namePrefix = "" } = {}){
      const bt = requireBluetooth();
      /** @type {BluetoothDevice} */
      let device;
      try{
        // The chooser only filters by name *prefix*, case-sensitively; unnamed devices drop out.
        device = await bt.requestDevice(namePrefix
          ? { filters: [{ namePrefix }], optionalServices: [] }
          : { acceptAllDevices: true, optionalServices: [] });
      }catch(err){
        // requestDevice rejects with NotFoundError when the user dismisses the chooser.
        const e = RadioError.from(err);
        throw e.code === "NotFoundError" ? new RadioError("Cancelled", e.message, err) : e;
      }

      return {
        id: device.id,
        name: device.name ?? "",
        async watch(onAdvert){
          if(!canWatch || typeof device.watchAdvertisements !== "function"){
            throw new RadioError("NoSignalApi", "watchAdvertisements is not exposed; the experimental flag is off.");
          }
          const listener = listenerFor(onAdvert);
          const abort = new AbortController();
          device.addEventListener("advertisementreceived", listener);
          try{
            await device.watchAdvertisements({ signal: abort.signal });
          }catch(err){
            device.removeEventListener("advertisementreceived", listener);
            throw RadioError.from(err);
          }
          return subscription(() => {
            abort.abort();
            device.removeEventListener("advertisementreceived", listener);
          });
        }
      };
    }
  };
}
