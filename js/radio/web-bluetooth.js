// @ts-check
/* Radio backed by the real Web Bluetooth API. Dependencies are injected so the lifecycle rules
   below (listener cleanup, late-scan disposal, error mapping) are unit-tested against a fake. */

import { RadioError } from "./radio.js";
import { withTimeout } from "../async.js";
import { SCAN_PERMISSION_TIMEOUT_MS } from "../config.js";

/** @typedef {import("./radio.js").Radio} Radio */
/** @typedef {import("./radio.js").AdvertListener} AdvertListener */
/** @typedef {import("./radio.js").Capabilities} Capabilities */

/**
 * @param {object} deps
 * @param {Bluetooth | undefined} deps.bluetooth   navigator.bluetooth
 * @param {boolean} [deps.canWatch]               BluetoothDevice.prototype.watchAdvertisements exists
 * @param {() => number} [deps.now]
 * @param {number} [deps.permissionTimeoutMs]
 * @returns {Radio}
 */
export function createWebBluetoothRadio({
  bluetooth,
  canWatch = typeof BluetoothDevice !== "undefined" && "watchAdvertisements" in BluetoothDevice.prototype,
  now = Date.now,
  permissionTimeoutMs = SCAN_PERMISSION_TIMEOUT_MS
}){
  /** @param {BluetoothAdvertisingEvent} e */
  const normalise = e => ({
    id: e.device.id,
    name: e.device.name || e.name || null,
    rssi: /** @type {number} */ (e.rssi),
    txPower: typeof e.txPower === "number" ? e.txPower : null,
    at: now()
  });

  /** @returns {Bluetooth} */
  const require = () => {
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
        try{ caps.available = await bluetooth.getAvailability(); }
        catch(err){ caps.error = err; }
      }
      return caps;
    },

    async scan(onAdvert){
      const bt = require();
      if(typeof bt.requestLEScan !== "function") throw new RadioError("NotSupportedError", "requestLEScan is not exposed.");

      /** @param {Event} e */
      const listener = e => {
        const ev = /** @type {BluetoothAdvertisingEvent} */ (e);
        if(typeof ev.rssi === "number") onAdvert(normalise(ev));
      };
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

      let active = true;
      return {
        stop(){
          if(!active) return;
          active = false;
          try{ scan.stop(); }catch{ /* already stopped */ }
          bt.removeEventListener("advertisementreceived", listener);
        }
      };
    },

    async pick({ namePrefix = "" } = {}){
      const bt = require();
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
          /** @param {Event} e */
          const listener = e => {
            const ev = /** @type {BluetoothAdvertisingEvent} */ (e);
            if(typeof ev.rssi === "number") onAdvert(normalise(ev));
          };
          const abort = new AbortController();
          device.addEventListener("advertisementreceived", listener);
          try{
            await device.watchAdvertisements({ signal: abort.signal });
          }catch(err){
            device.removeEventListener("advertisementreceived", listener);
            throw RadioError.from(err);
          }
          let active = true;
          return {
            stop(){
              if(!active) return;
              active = false;
              abort.abort();
              device.removeEventListener("advertisementreceived", listener);
            }
          };
        }
      };
    }
  };
}
