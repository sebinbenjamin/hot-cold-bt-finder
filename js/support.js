// @ts-check
/* Platform detection and every user-facing failure message. Copy names the actual fix (which
   Android setting, which Chrome flag) rather than the raw error, and it all lives here so
   wording changes are one-place edits and every branch is unit-tested. */

/** @typedef {"android" | "chromeos" | "windows" | "mac" | "linux" | "other"} Platform */

/**
 * @typedef {object} Environment
 * @property {boolean} embedded     running inside a frame or in-app browser
 * @property {boolean} hasBluetooth navigator.bluetooth exists
 * @property {boolean | null} available getAvailability() result; null when unknown
 * @property {boolean} canScan      requestLEScan exists, i.e. the experimental flag is on
 * @property {Platform} platform
 * @property {boolean} [simulated]  the ?sim radio is in use
 */

/**
 * @typedef {{ ok: false, message: string }
 *         | { ok: true, mode: "scan" | "picker", scanLabel: string, message: string }} Support
 */

/**
 * @param {{ userAgent?: string, platform?: string, uaPlatform?: string }} nav
 * @returns {Platform}
 */
export function detectPlatform({ userAgent = "", platform = "", uaPlatform = "" }){
  const p = uaPlatform || platform;
  if(/android/i.test(p + userAgent)) return "android";
  if(/cros|chrome ?os/i.test(p + userAgent)) return "chromeos";
  if(/win/i.test(p)) return "windows";
  if(/mac/i.test(p)) return "mac";
  if(/linux/i.test(p)) return "linux";
  return "other";
}

/**
 * Chromium implements advertisement scanning on every platform, but we have only ever seen it
 * deliver on Android: on our Windows machine the scan starts and nothing arrives, cause unknown
 * (docs/research/web-bluetooth-scanning-support.md). This gates copy conservatively on that
 * experience; it is not a claim about a known platform gap.
 * @param {Platform} platform
 */
export function scanningProven(platform){
  return platform === "android" || platform === "chromeos";
}

/**
 * Decide what the list screen offers, and what it says about it.
 * @param {Environment} env
 * @returns {Support}
 */
export function assessSupport(env){
  if(env.embedded) return { ok: false, message: "Open this page directly in Chrome. Bluetooth is blocked inside other apps." };
  if(!env.hasBluetooth) return { ok: false, message: "This browser can't do Bluetooth. Use Chrome, over https." };
  if(env.available === false) return { ok: false, message: "Bluetooth is off. Switch it on and reload." };

  if(env.simulated){
    const message = "Simulated radio. These devices are synthetic — drop ?sim from the address for real Bluetooth.";
    return env.canScan
      ? { ok: true, mode: "scan", scanLabel: "Start scan", message }
      : { ok: true, mode: "picker", scanLabel: "Use picker instead", message };
  }
  if(!env.canScan){
    return { ok: true, mode: "picker", scanLabel: "Use picker instead",
             message: "Scanning isn't available here — add a device by hand instead." };
  }
  if(!scanningProven(env.platform)){
    return { ok: true, mode: "scan", scanLabel: "Start scan",
             message: "Scanning often fails on desktop. If nothing shows, add a device by hand." };
  }
  return { ok: true, mode: "scan", scanLabel: "Start scan",
           message: "Scan hears everything nearby. Add by hand picks one device." };
}

/**
 * Friendly copy for a failed scan start, keyed by RadioError code.
 * @param {string} code
 * @param {Platform} platform
 */
export function scanFailureMessage(code, platform){
  switch(code){
    case "NotAllowedError": return "Permission refused. Tap Start scan and choose Allow.";
    case "NotSupportedError": return "This Chrome build can't scan. Add a device by hand instead.";
    // On Android a missing Nearby-devices permission lands here, with no prompt ever shown.
    // The picker does run the OS permission flow, so it doubles as the fix.
    case "NotFoundError": return platform === "android"
      ? "No Bluetooth. Switch it on — or tap Add a device by hand, which asks for the Nearby devices permission."
      : "No Bluetooth adapter. Switch Bluetooth on and reload.";
    case "InvalidStateError": return "A scan is already running in another tab.";
    case "SecurityError": return "Blocked. Open this page directly in Chrome.";
    case "PermissionTimeout": return "The scan never started. Add a device by hand instead.";
    default: return "Couldn't start the scan.";
  }
}

/**
 * Shown when a scan is running but has heard nothing for a while.
 * @param {Platform} platform
 */
export function scanSilenceMessage(platform){
  return platform === "android"
    ? "Nothing coming through. Allow Nearby devices for Chrome (Location, on Android 11 and older), then scan again."
    : "Nothing coming through. Add a device by hand instead.";
}

/**
 * Friendly copy for a failed hand pick. Cancelling the chooser is not a failure: returns null.
 * @param {string} code
 * @returns {string | null}
 */
export function pickFailureMessage(code){
  switch(code){
    case "Cancelled": return null;
    case "NoSignalApi": return "This Chrome can't read signal strength. Turn on chrome://flags/#enable-experimental-web-platform-features.";
    default: return "Couldn't watch that device.";
  }
}
