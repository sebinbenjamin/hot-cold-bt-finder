// @ts-check
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  detectPlatform, scanningProven, assessSupport,
  scanFailureMessage, scanSilenceMessage, pickFailureMessage
} from "../../js/support.js";

describe("detectPlatform", () => {
  it("recognises Android from client hints alone", () => {
    assert.equal(detectPlatform({ uaPlatform: "Android", userAgent: "Linux x86_64" }), "android");
  });
  for(const [nav, expected] of /** @type {const} */ ([
    [{ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/131", platform: "Linux armv8l" }, "android"],
    [{ userAgent: "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) Chrome/131", platform: "Linux x86_64" }, "chromeos"],
    [{ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", platform: "Win32" }, "windows"],
    [{ userAgent: "", platform: "", uaPlatform: "Windows" }, "windows"],
    [{ userAgent: "Mozilla/5.0 (Macintosh)", platform: "MacIntel" }, "mac"],
    [{ userAgent: "Mozilla/5.0 (X11; Linux x86_64)", platform: "Linux x86_64" }, "linux"],
    [{}, "other"]
  ])){
    it(`${JSON.stringify(nav)} → ${expected}`, () => assert.equal(detectPlatform(nav), expected));
  }

  it("prefers UA-CH platform over the legacy one", () => {
    assert.equal(detectPlatform({ platform: "Win32", uaPlatform: "macOS" }), "mac");
  });
});

describe("scanningProven", () => {
  it("is true only where we have seen scanning deliver", () => {
    assert.equal(scanningProven("android"), true);
    assert.equal(scanningProven("chromeos"), true);
    assert.equal(scanningProven("windows"), false);
    assert.equal(scanningProven("mac"), false);
  });
});

describe("assessSupport", () => {
  /** @type {import("../../js/support.js").Environment} */
  const good = { embedded: false, hasBluetooth: true, available: true, canScan: true, platform: "android" };

  it("blocks inside frames and in-app browsers", () => {
    assert.deepEqual(assessSupport({ ...good, embedded: true }).ok, false);
  });

  it("blocks without Web Bluetooth", () => {
    const s = assessSupport({ ...good, hasBluetooth: false });
    assert.equal(s.ok, false);
    assert.match(s.message, /Use Chrome/);
  });

  it("blocks when Bluetooth is off but not when availability is unknown", () => {
    assert.equal(assessSupport({ ...good, available: false }).ok, false);
    assert.equal(assessSupport({ ...good, available: null }).ok, true);
  });

  it("routes the scan button to the picker when the flag is off", () => {
    const s = assessSupport({ ...good, canScan: false });
    assert.ok(s.ok && s.mode === "picker" && s.scanLabel === "Use picker instead");
  });

  it("warns on desktop, where scanning has not been seen to work", () => {
    const s = assessSupport({ ...good, platform: "windows" });
    assert.ok(s.ok && s.mode === "scan");
    assert.match(s.message, /often fails on desktop/);
  });

  it("names the simulator so synthetic devices are never mistaken for real ones", () => {
    for(const [canScan, mode] of /** @type {const} */ ([[true, "scan"], [false, "picker"]])){
      const s = assessSupport({ ...good, canScan, platform: "windows", simulated: true });
      assert.ok(s.ok && s.mode === mode);
      assert.match(s.message, /Simulated/);
    }
  });
});

describe("failure copy", () => {
  it("maps every known scan failure to a specific fix", () => {
    for(const code of ["NotAllowedError", "NotSupportedError", "NotFoundError", "InvalidStateError", "SecurityError", "PermissionTimeout"]){
      assert.notEqual(scanFailureMessage(code, "windows"), scanFailureMessage("SomethingElse", "windows"), code);
    }
  });

  it("points Android users at Nearby devices for a missing adapter", () => {
    assert.match(scanFailureMessage("NotFoundError", "android"), /Nearby devices/);
    assert.doesNotMatch(scanFailureMessage("NotFoundError", "windows"), /Nearby devices/);
  });

  it("suggests the permission on Android and the picker elsewhere when a scan is silent", () => {
    assert.match(scanSilenceMessage("android"), /Nearby devices/);
    assert.match(scanSilenceMessage("windows"), /by hand/);
    assert.match(scanSilenceMessage("chromeos"), /by hand/);
    assert.doesNotMatch(scanSilenceMessage("chromeos"), /Nearby devices|Android/);
  });

  it("treats a dismissed chooser as no failure at all", () => {
    assert.equal(pickFailureMessage("Cancelled"), null);
    assert.match(pickFailureMessage("NoSignalApi") ?? "", /chrome:\/\/flags/);
  });
});
