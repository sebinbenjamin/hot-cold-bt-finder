// @ts-check
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { diagLines, diagText } from "../../js/ui/diagnostics.js";

/** @type {import("../../js/ui/diagnostics.js").DiagSnapshot} */
const snapshot = {
  page: "https://example.test/",
  secureContext: true,
  topLevel: true,
  platform: "android",
  scanProven: true,
  userAgent: "UA",
  radio: "web-bluetooth",
  caps: { hasBluetooth: true, available: true, canScan: false, canWatch: false },
  scan: "idle",
  timeoutMs: 60000,
  scanAdverts: 3,
  pickAdverts: 0,
  seen: 2,
  watched: 1,
  lastError: { where: "scan", code: "NotFoundError", message: "Bluetooth adapter not available." }
};

describe("diagnostics", () => {
  it("reports the flag state, traffic and the raw last error", () => {
    const lines = Object.fromEntries(diagLines(snapshot));
    assert.equal(lines.requestLEScan, "false");
    assert.equal(lines.watchAdverts, "false");
    assert.equal(lines.adverts, "scan=3 picker=0");
    assert.equal(lines["last error"], "scan: NotFoundError: Bluetooth adapter not available.");
  });

  it("says probing before capabilities are known", () => {
    const lines = Object.fromEntries(diagLines({ ...snapshot, caps: null, lastError: null }));
    assert.equal(lines.bluetooth, "probing");
    assert.equal(lines["last error"], "none");
  });

  it("renders the same lines as copyable text", () => {
    const text = diagText(diagLines(snapshot));
    assert.equal(text.split("\n").length, diagLines(snapshot).length);
    assert.match(text, /^page: https:\/\/example\.test\/$/m);
  });
});
