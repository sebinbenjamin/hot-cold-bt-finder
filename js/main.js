// @ts-check
/* Application controller: owns the lifecycle state (scan phase, watches, hunt), routes every
   advertisement through one ingest() and schedules rendering. Signal maths, copy and Bluetooth
   access live in their own modules; this file only decides what happens when. */

import { DeviceStore } from "./device-store.js";
import { HuntSession } from "./hunt.js";
import { ClickTrack, Metronome } from "./audio.js";
import { createWakeLock } from "./wake-lock.js";
import { RadioError } from "./radio/radio.js";
import { createWebBluetoothRadio } from "./radio/web-bluetooth.js";
import {
  detectPlatform, scanningProven, assessSupport,
  scanFailureMessage, scanSilenceMessage, pickFailureMessage
} from "./support.js";
import { LIST_REFRESH_MS, SCAN_PERMISSION_TIMEOUT_MS, SCAN_SILENCE_MS } from "./config.js";
import { byId, setText } from "./ui/dom.js";
import { createListView } from "./ui/list-view.js";
import { createHuntView } from "./ui/hunt-view.js";
import { createDiagnosticsPanel } from "./ui/diagnostics.js";

/** @typedef {import("./device-store.js").Advertisement} Advertisement */
/** @typedef {import("./radio/radio.js").Radio} Radio */
/** @typedef {import("./radio/radio.js").Subscription} Subscription */
/** @typedef {import("./radio/radio.js").Capabilities} Capabilities */

/* ============================================================
   Environment
   ============================================================ */
const params = new URLSearchParams(location.search);
const SIM = params.has("sim");      // ?sim or ?sim=<seed>: synthetic devices, no hardware
const DEBUG = params.has("debug");  // ?debug: diagnostics panel

const platform = detectPlatform({
  userAgent: navigator.userAgent,
  platform: navigator.platform,
  uaPlatform: navigator.userAgentData?.platform
});

/** @type {Radio} */
let radio;
if(SIM){
  // Loaded on demand: the simulator never ships to a real session.
  const { createSimulatedRadio } = await import("./radio/simulated.js");
  const simRaw = params.get("sim");
  const simSeed = simRaw !== null && simRaw !== "" && Number.isFinite(Number(simRaw)) ? Number(simRaw) : 1;
  const sim = createSimulatedRadio({
    seed: simSeed,
    canScan: params.get("scan") !== "off"   // ?sim&scan=off: Chrome without the flag, picker only
  });
  window.__sim = sim.control;     // driven by the end-to-end suite and by curious humans
  radio = sim;
}else{
  radio = createWebBluetoothRadio({ bluetooth: navigator.bluetooth });
}

/* ============================================================
   DOM
   ============================================================ */
const el = {
  lamp: byId("lamp", HTMLElement),
  status: byId("statusText", HTMLElement),
  viewList: byId("viewList", HTMLElement),
  viewHunt: byId("viewHunt", HTMLElement),
  hint: byId("hint", HTMLElement),
  support: byId("support", HTMLElement),
  btnScan: byId("btnScan", HTMLButtonElement),
  btnPick: byId("btnPick", HTMLButtonElement),
  query: byId("q", HTMLInputElement),
  btnNamed: byId("btnNamed", HTMLButtonElement),
  btnBack: byId("btnBack", HTMLButtonElement),
  btnSound: byId("btnSound", HTMLButtonElement),
  btnBuzz: byId("btnBuzz", HTMLButtonElement)
};

const listView = createListView({
  list: byId("list", HTMLUListElement),
  empty: byId("empty", HTMLElement),
  count: byId("count", HTMLElement)
}, id => enterHunt(id));

const huntView = createHuntView({
  name: byId("targetName", HTMLElement),
  needle: byId("needle", SVGElement),
  arc: byId("arcFill", SVGElement),
  ticks: byId("ticks", SVGGElement),
  glow: byId("glow", HTMLElement),
  rssi: byId("rssiVal", HTMLElement),
  distance: byId("distVal", HTMLElement),
  verdict: byId("verdict", HTMLElement),
  word: byId("verdictWord", HTMLElement),
  why: byId("verdictWhy", HTMLElement),
  trace: byId("trace", HTMLCanvasElement)
});

/* ============================================================
   State
   ============================================================ */
const store = new DeviceStore();
const clicks = new ClickTrack();
const wakeLock = createWakeLock();

/** @type {Required<import("./device-store.js").ListFilter>} */
const listFilter = { query: "", namedOnly: false };

/** @type {"idle" | "starting" | "running"} */
let scanPhase = "idle";
/** @type {Subscription | null} */
let scan = null;
let heardThisScan = 0;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let silenceTimer;
let scanLabel = "Start scan";
/** @type {"scan" | "picker"} */
let scanMode = "scan";

/** @type {Map<string, Subscription>} hand-picked devices being watched */
const watches = new Map();
/** @type {Set<string>} device ids with an in-flight watch() call */
const pendingWatches = new Set();
let picking = false;
/** @type {Map<string, { at: number, source: "scan" | "picker" }>} */
const lastIngest = new Map();
const CROSS_SOURCE_DEDUP_MS = 50;

/** @type {HuntSession | null} */
let hunt = null;

const metronome = new Metronome(() => {
  const now = Date.now();
  invalidate("hunt");                       // keeps "Lost it" current with no adverts arriving
  if(!hunt?.isLive(now)) return 0;
  const p = hunt.pace(now);
  clicks.click(p);
  return p;
});

const diag = {
  /** @type {Capabilities | null} */
  caps: null,
  scanAdverts: 0,
  pickAdverts: 0,
  /** @type {{ where: string, code: string, message: string } | null} */
  lastError: null
};

/* ============================================================
   Ingest: the one place an advertisement enters the app
   ============================================================ */
/**
 * @param {Advertisement} ad
 * @param {"scan" | "picker"} source
 */
function ingest(ad, source){
  if(source === "scan"){ diag.scanAdverts++; heardThisScan++; }
  else diag.pickAdverts++;

  const prev = lastIngest.get(ad.id);
  if(prev && prev.source !== source && Math.abs(ad.at - prev.at) <= CROSS_SOURCE_DEDUP_MS) return;
  lastIngest.set(ad.id, { at: ad.at, source });

  const rec = store.observe(ad);
  if(hunt && hunt.id === rec.id && rec.ema != null){
    hunt.feed(rec.ema, rec.txPower, ad.at);
    invalidate("hunt");
  }
  invalidate("list");
}

/**
 * @param {number} now
 * @param {string | null} [keep]
 */
function pruneStore(now, keep = null){
  for(const id of store.prune(now, keep)) lastIngest.delete(id);
}

/* ============================================================
   Rendering: coalesced to one paint per frame however fast adverts arrive
   ============================================================ */
const dirty = { list: false, hunt: false };
let framePending = false;

/** @param {"list" | "hunt"} part */
function invalidate(part){
  dirty[part] = true;
  if(framePending) return;
  framePending = true;
  requestAnimationFrame(flush);
}

function flush(){
  framePending = false;
  const now = Date.now();
  if(dirty.list && !hunt){
    pruneStore(now);
    const { rows, total } = store.view(listFilter);
    listView.render(rows, total, listFilter.query.trim() !== "" || listFilter.namedOnly, now);
  }
  if(dirty.hunt && hunt){
    huntView.paint(hunt.readout(now));
    huntView.drawTrace(hunt.history, now);
  }
  dirty.list = dirty.hunt = false;
  if(!hunt) diagnostics?.render();
}

/** Status lamp is derived from state, never set piecemeal. */
function refreshStatus(){
  const text = scanPhase === "running" ? "Scanning"
    : scanPhase === "starting" ? "Waiting"
    : watches.size ? `Watching ${watches.size}`
    : "Idle";
  setText(el.status, text);
  el.lamp.classList.toggle("on", text !== "Idle");
}

/** @param {string} text */
function hint(text){ setText(el.hint, text); }

/**
 * Keep the raw failure for diagnostics before it becomes friendly copy.
 * @param {string} where
 * @param {unknown} err
 */
function noteError(where, err){
  const e = RadioError.from(err);
  diag.lastError = { where, code: e.code, message: e.message };
  if(!hunt) diagnostics?.render();
  return e;
}

/* ============================================================
   Acquisition: LE scan
   ============================================================ */
async function startScan(){
  if(scanMode === "picker") return pickOne();
  if(scanPhase !== "idle") return;

  scanPhase = "starting";
  heardThisScan = 0;
  el.btnScan.disabled = true;
  setText(el.btnScan, "Waiting…");
  hint("Waiting for permission…");
  refreshStatus();

  try{
    scan = await radio.scan(ad => ingest(ad, "scan"));
  }catch(err){
    const e = noteError("scan", err);
    scanPhase = "idle";
    el.btnScan.disabled = false;
    setText(el.btnScan, scanLabel);
    refreshStatus();
    hint(scanFailureMessage(e.code, platform));
    return;
  }

  scanPhase = "running";
  el.btnScan.disabled = false;
  setText(el.btnScan, "Stop scan");
  hint("Listening. Strongest first.");
  refreshStatus();

  // Scan handle in hand but silence: on Android that is a missing permission; on desktop the
  // cause is unknown. Either way, say what to try next instead of an empty list.
  clearTimeout(silenceTimer);
  silenceTimer = setTimeout(() => {
    if(scanPhase === "running" && heardThisScan === 0) hint(scanSilenceMessage(platform));
  }, SCAN_SILENCE_MS);
}

function stopScan(){
  clearTimeout(silenceTimer);
  scan?.stop();
  scan = null;
  scanPhase = "idle";
  setText(el.btnScan, scanLabel);
  refreshStatus();
}

/* ============================================================
   Acquisition: hand-picked device
   ============================================================ */
async function pickOne(){
  if(picking) return;
  picking = true;

  const namePrefix = listFilter.query.trim();
  // Set before the chooser opens, so an empty chooser reads as "my filter did that".
  if(namePrefix) hint(`Picker is showing names starting with "${namePrefix}".`);

  let device;
  try{
    device = await radio.pick({ namePrefix });
  }catch(err){
    const message = pickFailureMessage(noteError("picker", err).code);
    if(message) hint(message);
    return;
  }finally{
    picking = false;
  }

  if(watches.has(device.id) || pendingWatches.has(device.id)){
    hint("Already on the list.");
    return;
  }

  const prev = store.get(device.id);
  const wasKnown = prev != null;
  const wasPinned = prev?.pinned ?? false;
  store.pin(device.id, device.name);
  invalidate("list");

  pendingWatches.add(device.id);
  try{
    const sub = await device.watch(ad => ingest(ad, "picker"));
    watches.get(device.id)?.stop();
    watches.set(device.id, sub);
  }catch(err){
    // Roll back, so a device we can't hear doesn't sit on the list forever as "waiting".
    if(!wasKnown && hunt?.id !== device.id){
      store.forget(device.id);
      lastIngest.delete(device.id);
    }else if(!wasPinned){
      store.unpin(device.id);
    }
    invalidate("list");
    const message = pickFailureMessage(noteError("picker", err).code);
    if(message) hint(message);
    return;
  }finally{
    pendingWatches.delete(device.id);
  }

  refreshStatus();
  hint("Tap a device to start hunting it.");
}

/* ============================================================
   Hunt mode
   ============================================================ */
/** @param {string} id */
function enterHunt(id){
  const rec = store.get(id);
  if(!rec) return;

  const now = Date.now();
  hunt = new HuntSession(id);
  if(rec.ema != null) hunt.feed(rec.ema, rec.txPower, rec.lastSeen);

  huntView.show(rec.name);
  huntView.paint(hunt.readout(now));
  showView("hunt");
  huntView.drawTrace(hunt.history, now);
  clicks.unlock();                           // we are inside the tap that chose the target
  void wakeLock.acquire();
  metronome.start();
  invalidate("hunt");
}

function leaveHunt(){
  hunt = null;
  metronome.stop();
  wakeLock.release();
  showView("list");
  invalidate("list");
}

/** @param {"list" | "hunt"} which */
function showView(which){
  const huntActive = which === "hunt";
  el.viewList.classList.toggle("active", !huntActive);
  el.viewHunt.classList.toggle("active", huntActive);
  window.scrollTo(0, 0);
  // Move focus with the view so keyboard and screen-reader users land somewhere sensible.
  if(huntActive) huntView.focus();
  else el.btnScan.focus({ preventScroll: true });
}

/* ============================================================
   Wiring
   ============================================================ */
el.btnScan.addEventListener("click", () => { scanPhase === "running" ? stopScan() : void startScan(); });
el.btnPick.addEventListener("click", () => void pickOne());
el.query.addEventListener("input", () => { listFilter.query = el.query.value; invalidate("list"); });
el.btnNamed.addEventListener("click", () => {
  listFilter.namedOnly = !listFilter.namedOnly;
  el.btnNamed.setAttribute("aria-pressed", String(listFilter.namedOnly));
  invalidate("list");
});
el.btnBack.addEventListener("click", leaveHunt);
el.btnSound.addEventListener("click", () => {
  clicks.sound = !clicks.sound;
  el.btnSound.dataset.on = String(clicks.sound);
  setText(el.btnSound, clicks.sound ? "Sound on" : "Sound off");
  if(clicks.sound) clicks.unlock();
});
el.btnBuzz.addEventListener("click", () => {
  clicks.buzz = !clicks.buzz;
  el.btnBuzz.dataset.on = String(clicks.buzz);
  setText(el.btnBuzz, clicks.buzz ? "Buzz on" : "Buzz off");
});

document.addEventListener("visibilitychange", () => {
  if(document.hidden){ metronome.stop(); return; }
  if(hunt){ clicks.unlock(); metronome.start(); void wakeLock.reacquire(); }
  invalidate(hunt ? "hunt" : "list");
});
window.addEventListener("resize", () => invalidate("hunt"));
window.addEventListener("unhandledrejection", e => { noteError("unhandled", e.reason); });

/* ============================================================
   Diagnostics (?debug)
   ============================================================ */
const diagnostics = DEBUG ? createDiagnosticsPanel({
  root: byId("debug", HTMLElement),
  rows: byId("dbgRows", HTMLElement),
  copy: byId("btnCopyDiag", HTMLButtonElement),
  text: byId("dbgText", HTMLTextAreaElement)
}, () => ({
  page: location.origin + location.pathname,
  secureContext: window.isSecureContext,
  topLevel: window.self === window.top,
  platform,
  scanProven: scanningProven(platform),
  userAgent: navigator.userAgent,
  radio: radio.kind,
  caps: diag.caps,
  scan: scanPhase,
  timeoutMs: SCAN_PERMISSION_TIMEOUT_MS,
  scanAdverts: diag.scanAdverts,
  pickAdverts: diag.pickAdverts,
  seen: store.size,
  watched: watches.size,
  lastError: diag.lastError
})) : null;

/* ============================================================
   Start
   ============================================================ */
diagnostics?.render();
setInterval(() => {
  // Not only on list paints: a long hunt, or a hidden tab with no frames, must stay bounded too.
  pruneStore(Date.now(), hunt?.id);
  invalidate(hunt ? "hunt" : "list");
}, LIST_REFRESH_MS);

diag.caps = await radio.capabilities();
if(diag.caps.error) noteError("availability", diag.caps.error);

const support = assessSupport({
  embedded: window.self !== window.top,
  hasBluetooth: diag.caps.hasBluetooth,
  available: diag.caps.available,
  canScan: diag.caps.canScan,
  platform,
  simulated: radio.kind === "simulated"
});
setText(el.support, support.message);
if(support.ok){
  scanMode = support.mode;
  scanLabel = support.scanLabel;
  setText(el.btnScan, scanLabel);
  el.btnScan.disabled = false;
  el.btnPick.disabled = false;
}
document.documentElement.dataset.ready = "true";   // lets tests wait for startup to finish
invalidate("list");
