// @ts-check
/* The ?debug panel. Every field answers a question the source alone can't: which flag state the
   browser is really in, whether either acquisition path ever delivered an advertisement, and what
   a failure actually was before it became friendly copy. Phones make console output unreadable,
   so the panel exists to be copied and pasted somewhere useful. */

import { h, setText } from "./dom.js";

/**
 * @typedef {object} DiagSnapshot
 * @property {string} page
 * @property {boolean} secureContext
 * @property {boolean} topLevel
 * @property {string} platform
 * @property {boolean} scanProven
 * @property {string} userAgent
 * @property {string} radio
 * @property {import("../radio/radio.js").Capabilities | null} caps
 * @property {"idle" | "starting" | "running"} scan
 * @property {number} timeoutMs
 * @property {number} scanAdverts  monotonic across scan attempts, so a pasted report stays honest
 * @property {number} pickAdverts
 * @property {number} seen
 * @property {number} watched
 * @property {{ where: string, code: string, message: string } | null} lastError
 */

/**
 * One source of truth for both the rendered rows and the clipboard text.
 * @param {DiagSnapshot} s
 * @returns {Array<[string, string]>}
 */
export function diagLines(s){
  const c = s.caps;
  const e = s.lastError;
  return [
    ["page", s.page],
    ["secure ctx", `${s.secureContext} top=${s.topLevel}`],
    ["platform", `${s.platform} scanOk=${s.scanProven}`],
    ["ua", s.userAgent || "?"],
    ["radio", s.radio],
    ["bluetooth", c ? String(c.hasBluetooth) : "probing"],
    ["requestLEScan", c ? String(c.canScan) : "probing"],
    // With the flag off this must read false: WebBluetoothWatchAdvertisements is experimental.
    ["watchAdverts", c ? String(c.canWatch) : "probing"],
    ["availability", c ? String(c.available) : "probing"],
    ["scan", `${s.scan} timeout=${s.timeoutMs}ms`],
    ["adverts", `scan=${s.scanAdverts} picker=${s.pickAdverts}`],
    ["devices", `seen=${s.seen} watched=${s.watched}`],
    ["last error", e ? `${e.where}: ${e.code}: ${e.message}` : "none"]
  ];
}

/** @param {Array<[string, string]>} lines */
export function diagText(lines){
  return lines.map(([k, v]) => `${k}: ${v}`).join("\n");
}

/**
 * @param {object} els
 * @param {HTMLElement} els.root
 * @param {HTMLElement} els.rows
 * @param {HTMLButtonElement} els.copy
 * @param {HTMLTextAreaElement} els.text
 * @param {() => DiagSnapshot} snapshot
 */
export function createDiagnosticsPanel(els, snapshot){
  els.root.hidden = false;
  const label = els.copy.textContent ?? "";
  /** @type {Map<string, { row: HTMLElement, val: HTMLElement }>} */
  const rows = new Map();
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let resetTimer;

  function render(){
    const lines = diagLines(snapshot());
    const live = new Set(lines.map(([k]) => k));
    for(const [k, entry] of rows){
      if(!live.has(k)){ entry.row.remove(); rows.delete(k); }
    }
    for(const [k, v] of lines){
      let entry = rows.get(k);
      if(!entry){
        const row = h("div", "dbg-row");
        const key = h("span", "eyebrow");
        key.textContent = k;
        const val = h("code");
        row.append(key, val);
        els.rows.append(row);
        entry = { row, val };
        rows.set(k, entry);
      }
      setText(entry.val, v);
    }
  }

  // One tap on a phone, then paste. Clipboard access can be refused, so fall back to a
  // pre-selected textarea the user can long-press to copy.
  els.copy.addEventListener("click", async () => {
    const text = diagText(diagLines(snapshot()));
    els.text.value = text;
    clearTimeout(resetTimer);
    try{
      await navigator.clipboard.writeText(text);
      els.text.hidden = true;
      els.copy.textContent = "Copied";
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => { els.copy.textContent = label; }, 2000);
    }catch{
      clearTimeout(resetTimer);
      els.text.hidden = false;
      els.text.focus();
      els.text.select();
      els.copy.textContent = "Copy blocked — select the text below";
    }
  });

  return { render };
}
