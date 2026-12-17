// @ts-check
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { diagLines, diagText, createDiagnosticsPanel } from "../../js/ui/diagnostics.js";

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

class FakeEl {
  /** @param {string} tag */
  constructor(tag){
    this.tagName = tag;
    this.className = "";
    this.hidden = false;
    this.value = "";
    this.focused = false;
    this.selected = false;
    /** @type {FakeEl[]} */
    this.children = [];
    /** @type {FakeEl | null} */
    this.parent = null;
    /** @type {Map<string, Array<() => unknown>>} */
    this.listeners = new Map();
    this._text = "";
    this.textWrites = 0;
  }

  get textContent(){ return this._text; }
  set textContent(v){ this._text = v ?? ""; this.textWrites++; }

  /** @param {...FakeEl} nodes */
  append(...nodes){
    for(const n of nodes){
      n.parent = this;
      this.children.push(n);
    }
  }

  remove(){
    if(!this.parent) return;
    this.parent.children = this.parent.children.filter(c => c !== this);
    this.parent = null;
  }

  focus(){ this.focused = true; }
  select(){ this.selected = true; }

  /** @param {string} type @param {() => unknown} fn */
  addEventListener(type, fn){
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  async click(){
    for(const fn of this.listeners.get("click") ?? []) await fn();
  }
}

/**
 * Run a test with minimal fake `document` and `navigator.clipboard`.
 * @param {(text: string) => Promise<void>} writeText
 * @param {() => Promise<void> | void} fn
 */
async function withFakeEnv(writeText, fn){
  const prevDoc = Object.getOwnPropertyDescriptor(globalThis, "document");
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { createElement: (/** @type {string} */ tag) => new FakeEl(tag) }
  });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { clipboard: { writeText } }
  });
  try{
    await fn();
  }finally{
    if(prevDoc) Object.defineProperty(globalThis, "document", prevDoc);
    else delete /** @type {any} */ (globalThis).document;
    if(prevNav) Object.defineProperty(globalThis, "navigator", prevNav);
    else delete /** @type {any} */ (globalThis).navigator;
  }
}

function makePanelEls(){
  const root = new FakeEl("section");
  root.hidden = true;
  const rows = new FakeEl("div");
  const copy = new FakeEl("button");
  copy.textContent = "Copy diagnostics";
  const text = new FakeEl("textarea");
  text.hidden = true;
  return {
    root, rows, copy, text,
    els: /** @type {Parameters<typeof createDiagnosticsPanel>[0]} */ (/** @type {unknown} */ ({ root, rows, copy, text }))
  };
}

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

  it("patches existing rows in place instead of rebuilding the DOM", async () => {
    await withFakeEnv(async () => {}, () => {
      const { root, rows, els } = makePanelEls();
      let current = { ...snapshot };
      const panel = createDiagnosticsPanel(els, () => current);
      assert.equal(root.hidden, false);

      panel.render();
      const firstRows = [...rows.children];
      const firstCodes = firstRows.map(r => r.children[1]);
      const advertsIdx = diagLines(current).findIndex(([k]) => k === "adverts");
      const pageIdx = diagLines(current).findIndex(([k]) => k === "page");
      assert.equal(firstCodes[advertsIdx].textContent, "scan=3 picker=0");

      current = { ...current, scanAdverts: 7 };
      panel.render();

      assert.equal(rows.children.length, firstRows.length);
      rows.children.forEach((r, i) => assert.equal(r, firstRows[i]));
      assert.equal(firstCodes[advertsIdx].textContent, "scan=7 picker=0");
      assert.equal(firstCodes[advertsIdx].textWrites, 2);
      assert.equal(firstCodes[pageIdx].textWrites, 1);
    });
  });

  it("copies to clipboard, hides fallback textarea, and resets button label", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    /** @type {string[]} */
    const copied = [];
    await withFakeEnv(async txt => { copied.push(txt); }, async () => {
      const { copy, text, els } = makePanelEls();
      text.hidden = false;
      createDiagnosticsPanel(els, () => snapshot);

      await copy.click();
      assert.equal(copied.length, 1);
      assert.equal(copied[0], diagText(diagLines(snapshot)));
      assert.equal(text.hidden, true);
      assert.equal(copy.textContent, "Copied");

      t.mock.timers.tick(1999);
      assert.equal(copy.textContent, "Copied");
      t.mock.timers.tick(1);
      assert.equal(copy.textContent, "Copy diagnostics");
    });
  });

  it("falls back to a selected textarea when clipboard is blocked and cancels prior reset timer", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let shouldFail = false;
    await withFakeEnv(async () => {
      if(shouldFail) throw new Error("NotAllowedError");
    }, async () => {
      const { copy, text, els } = makePanelEls();
      createDiagnosticsPanel(els, () => snapshot);

      // First click succeeds and arms the 2 s reset timer.
      await copy.click();
      assert.equal(copy.textContent, "Copied");

      // Second click fails before the timer fires: error text must stay after 2 s.
      shouldFail = true;
      await copy.click();
      assert.equal(text.hidden, false);
      assert.equal(text.focused, true);
      assert.equal(text.selected, true);
      assert.equal(copy.textContent, "Copy blocked — select the text below");

      t.mock.timers.tick(3000);
      assert.equal(copy.textContent, "Copy blocked — select the text below");
    });
  });
});
