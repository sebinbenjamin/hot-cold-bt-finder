// @ts-check
/* The Web Bluetooth adapter's lifecycle rules, against a fake navigator.bluetooth. These are the
   failure modes that cannot be provoked on demand with real hardware. */
import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { createWebBluetoothRadio } from "../../js/radio/web-bluetooth.js";
import { RadioError } from "../../js/radio/radio.js";

/**
 * @param {EventTarget} target
 * @param {{ id: string, name?: string, eventName?: string, rssi?: number | null, txPower?: number }} a
 */
function advertise(target, { id, name, eventName, rssi, txPower }){
  target.dispatchEvent(Object.assign(new Event("advertisementreceived"), {
    device: { id, name }, name: eventName, rssi, txPower
  }));
}

class FakeScan {
  stopped = 0;
  active = true;
  stop(){ this.stopped++; this.active = false; }
}

class FakeDevice extends EventTarget {
  /** @param {string} id @param {string} [name] */
  constructor(id, name){ super(); this.id = id; this.name = name; }
  /** @type {AbortSignal | undefined} */
  signal;
  /** @param {{ signal?: AbortSignal }} [opts] */
  async watchAdvertisements(opts){ this.signal = opts?.signal; }
}

class FakeBluetooth extends EventTarget {
  /** @type {(() => Promise<any>) | undefined} */
  requestLEScanImpl;
  /** @type {(opts: any) => Promise<any>} */
  requestDeviceImpl = async () => new FakeDevice("dev-1", "Tag");
  listeners = 0;
  /** @type {any[]} */
  requestDeviceCalls = [];

  /** @param {string} type @param {any} fn @param {any} [opts] */
  addEventListener(type, fn, opts){ this.listeners++; super.addEventListener(type, fn, opts); }
  /** @param {string} type @param {any} fn @param {any} [opts] */
  removeEventListener(type, fn, opts){ this.listeners--; super.removeEventListener(type, fn, opts); }
  async getAvailability(){ return true; }
  requestLEScan(){ return this.requestLEScanImpl ? this.requestLEScanImpl() : Promise.resolve(new FakeScan()); }
  /** @param {any} opts */
  requestDevice(opts){ this.requestDeviceCalls.push(opts); return this.requestDeviceImpl(opts); }
}

/** @param {FakeBluetooth} bt @param {Partial<Parameters<typeof createWebBluetoothRadio>[0]>} [extra] */
const radioFor = (bt, extra = {}) =>
  createWebBluetoothRadio({ bluetooth: /** @type {any} */ (bt), canWatch: true, now: () => 42, ...extra });

describe("capabilities", () => {
  it("rejects both acquisition paths when Bluetooth is unavailable", async () => {
    const radio = createWebBluetoothRadio({ bluetooth: undefined, canWatch: false });
    await assert.rejects(radio.scan(() => {}), { code: "Unavailable" });
    await assert.rejects(radio.pick({}), { code: "Unavailable" });
  });

  it("leaves availability unknown without getAvailability", async () => {
    const bt = new FakeBluetooth();
    Object.defineProperty(bt, "getAvailability", { value: undefined });
    assert.deepEqual(await radioFor(bt).capabilities(),
      { hasBluetooth: true, available: null, canScan: true, canWatch: true });
  });

  it("reports no Bluetooth when the API is missing", async () => {
    const caps = await createWebBluetoothRadio({ bluetooth: undefined, canWatch: false }).capabilities();
    assert.deepEqual(caps, { hasBluetooth: false, available: null, canScan: false, canWatch: false });
  });

  it("reads availability and feature presence", async () => {
    const caps = await radioFor(new FakeBluetooth()).capabilities();
    assert.deepEqual(caps, { hasBluetooth: true, available: true, canScan: true, canWatch: true });
  });

  it("gives up on a getAvailability that never answers, so startup never stalls", async () => {
    const bt = new FakeBluetooth();
    bt.getAvailability = () => new Promise(() => {});
    const caps = await radioFor(bt, { availabilityTimeoutMs: 5 }).capabilities();
    assert.equal(caps.available, null);
    assert.ok(caps.error instanceof RadioError && caps.error.code === "AvailabilityTimeout");
    assert.equal(caps.canScan, true);
  });

  it("keeps a getAvailability failure for diagnostics instead of throwing", async () => {
    const bt = new FakeBluetooth();
    bt.getAvailability = async () => { throw new Error("adapter wedged"); };
    const caps = await radioFor(bt).capabilities();
    assert.equal(caps.available, null);
    assert.match(String(caps.error), /adapter wedged/);
  });
});

describe("scan", () => {
  it("normalises advertisements and ignores ones without RSSI", async () => {
    const bt = new FakeBluetooth();
    const seen = mock.fn();
    await radioFor(bt).scan(seen);
    advertise(bt, { id: "a", name: "Tag", rssi: -60, txPower: -50 });
    advertise(bt, { id: "b" });
    advertise(bt, { id: "c", rssi: null });
    advertise(bt, { id: "d", rssi: NaN });
    advertise(bt, { id: "e", rssi: Infinity });
    advertise(bt, { id: "f", name: "", eventName: "Beacon", rssi: -55, txPower: Infinity });
    assert.deepEqual(seen.mock.calls.map(c => c.arguments[0]), [
      { id: "a", name: "Tag", rssi: -60, txPower: -50, at: 42 },
      { id: "f", name: "Beacon", rssi: -55, txPower: null, at: 42 }
    ]);
  });

  it("stop() stops the scan and detaches the listener, once", async () => {
    const bt = new FakeBluetooth();
    const scan = new FakeScan();
    bt.requestLEScanImpl = async () => scan;
    const sub = await radioFor(bt).scan(() => {});
    assert.equal(bt.listeners, 1);
    sub.stop();
    sub.stop();
    assert.equal(scan.stopped, 1);
    assert.equal(bt.listeners, 0);
  });

  it("detaches the listener and maps the error when the request fails", async () => {
    const bt = new FakeBluetooth();
    bt.requestLEScanImpl = async () => { throw new DOMException("Bluetooth adapter not available.", "NotFoundError"); };
    await assert.rejects(radioFor(bt).scan(() => {}), e => e instanceof RadioError && e.code === "NotFoundError");
    assert.equal(bt.listeners, 0);
  });

  it("times out a hung request and stops the scan if it starts later", async () => {
    const bt = new FakeBluetooth();
    const scan = new FakeScan();
    /** @type {(s: FakeScan) => void} */
    let start = () => {};
    bt.requestLEScanImpl = () => new Promise(r => { start = r; });
    const pending = radioFor(bt, { permissionTimeoutMs: 5 }).scan(() => {});
    await assert.rejects(pending, e => e instanceof RadioError && e.code === "PermissionTimeout");
    assert.equal(bt.listeners, 0);
    start(scan);
    await new Promise(r => setImmediate(r));
    assert.equal(scan.stopped, 1, "a scan nobody holds must not keep running");
  });

  it("refuses cleanly when requestLEScan is not exposed", async () => {
    const bt = new FakeBluetooth();
    Object.defineProperty(bt, "requestLEScan", { value: undefined });
    await assert.rejects(radioFor(bt).scan(() => {}), e => e instanceof RadioError && e.code === "NotSupportedError");
  });
});

describe("pick", () => {
  it("preserves chooser errors other than cancellation", async () => {
    const bt = new FakeBluetooth();
    bt.requestDeviceImpl = async () => { throw new DOMException("blocked", "SecurityError"); };
    await assert.rejects(radioFor(bt).pick({}), { code: "SecurityError" });
  });

  it("passes the filter as a name prefix, or accepts all without one", async () => {
    const bt = new FakeBluetooth();
    const radio = radioFor(bt);
    await radio.pick({ namePrefix: "Tag" });
    await radio.pick({});
    assert.deepEqual(bt.requestDeviceCalls, [
      { filters: [{ namePrefix: "Tag" }], optionalServices: [] },
      { acceptAllDevices: true, optionalServices: [] }
    ]);
  });

  it("turns a dismissed chooser into Cancelled", async () => {
    const bt = new FakeBluetooth();
    bt.requestDeviceImpl = async () => { throw new DOMException("User cancelled the requestDevice() chooser.", "NotFoundError"); };
    await assert.rejects(radioFor(bt).pick({}), e => e instanceof RadioError && e.code === "Cancelled");
  });

  it("watches one device and stops via its abort signal", async () => {
    const bt = new FakeBluetooth();
    const device = new FakeDevice("dev-1", "Tag");
    bt.requestDeviceImpl = async () => device;
    const picked = await radioFor(bt).pick({});
    assert.deepEqual([picked.id, picked.name], ["dev-1", "Tag"]);

    const seen = mock.fn();
    const sub = await picked.watch(seen);
    advertise(device, { id: "dev-1", rssi: -70 });
    assert.equal(seen.mock.callCount(), 1);

    sub.stop();
    assert.equal(device.signal?.aborted, true);
    advertise(device, { id: "dev-1", rssi: -70 });
    assert.equal(seen.mock.callCount(), 1);
  });

  it("reports NoSignalApi when watchAdvertisements is flag-gated off", async () => {
    const picked = await radioFor(new FakeBluetooth(), { canWatch: false }).pick({});
    await assert.rejects(picked.watch(() => {}), e => e instanceof RadioError && e.code === "NoSignalApi");
  });

  it("detaches its listener when watching fails", async () => {
    const bt = new FakeBluetooth();
    const device = new FakeDevice("dev-1");
    device.watchAdvertisements = async () => { throw new DOMException("nope", "NotAllowedError"); };
    let added = 0;
    const add = device.addEventListener.bind(device), remove = device.removeEventListener.bind(device);
    device.addEventListener = (...a) => { added++; add(...a); };
    device.removeEventListener = (...a) => { added--; remove(...a); };
    bt.requestDeviceImpl = async () => device;
    const picked = await radioFor(bt).pick({});
    await assert.rejects(picked.watch(() => {}), e => e instanceof RadioError && e.code === "NotAllowedError");
    assert.equal(added, 0);
  });
});

describe("RadioError.from", () => {
  it("keeps the DOMException name as the code and the original as the cause", () => {
    const original = new DOMException("denied", "NotAllowedError");
    const e = RadioError.from(original);
    assert.equal(e.code, "NotAllowedError");
    assert.equal(e.message, "denied");
    assert.equal(e.cause, original);
  });

  it("tolerates non-Error rejections", () => {
    assert.equal(RadioError.from(undefined).code, "Error");
    assert.equal(RadioError.from({ name: "Odd" }).code, "Odd");
  });
});
