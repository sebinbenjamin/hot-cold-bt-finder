// @ts-check
/* The device list. Rows are keyed by device id and updated in place with textContent, so:
   - advertisement names, which are attacker-controlled, never reach an HTML parser;
   - a busy scan (hundreds of adverts a second) patches a few text nodes instead of rebuilding
     the list;
   - rows are real buttons, reachable and operable from the keyboard. */

import { strength, distanceText } from "../signal.js";
import { isSilent, displayName } from "../device-store.js";
import { h, setText } from "./dom.js";

/** @typedef {import("../device-store.js").DeviceRecord} DeviceRecord */

const SEGMENTS = 10;

/**
 * @typedef {object} Row
 * @property {HTMLLIElement} li
 * @property {HTMLSpanElement} name
 * @property {HTMLSpanElement} dbm
 * @property {HTMLSpanElement[]} segs
 * @property {HTMLSpanElement} meta
 */

/**
 * @param {object} els
 * @param {HTMLUListElement} els.list
 * @param {HTMLElement} els.empty
 * @param {HTMLElement} els.count
 * @param {(id: string) => void} onSelect
 */
export function createListView({ list, empty, count }, onSelect){
  /** @type {Map<string, Row>} */
  const rows = new Map();

  list.addEventListener("click", e => {
    const btn = e.target instanceof Element ? e.target.closest("button[data-id]") : null;
    if(btn instanceof HTMLButtonElement && btn.dataset.id) onSelect(btn.dataset.id);
  });

  /** @param {string} id @returns {Row} */
  function createRow(id){
    const li = h("li");
    const btn = h("button", "dev");
    btn.type = "button";
    btn.dataset.id = id;
    const top = h("span", "row-top");
    const name = h("span", "dev-name");
    const dbm = h("span", "dbm mono");
    top.append(name, dbm);
    const bar = h("span", "segs");
    bar.setAttribute("aria-hidden", "true");
    const segs = Array.from({ length: SEGMENTS }, () => h("span", "seg"));
    bar.append(...segs);
    const meta = h("span", "row-meta");
    btn.append(top, bar, meta);
    li.append(btn);
    return { li, name, dbm, segs, meta };
  }

  /**
   * @param {Row} row
   * @param {DeviceRecord} d
   * @param {number} now
   */
  function patch(row, d, now){
    const silent = isSilent(d, now);
    setText(row.name, displayName(d.name));
    row.name.classList.toggle("anon", !d.name);
    setText(row.dbm, silent || d.ema == null ? "—" : `${Math.round(d.ema)} dBm`);
    const lit = silent || d.ema == null ? 0 : Math.round(strength(d.ema) * SEGMENTS);
    row.segs.forEach((s, i) => s.classList.toggle("lit", i < lit));
    setText(row.meta, d.ema == null ? "waiting for signal"
      : silent ? "gone quiet"
      : distanceText(d.ema, d.txPower));
  }

  /**
   * @param {readonly DeviceRecord[]} shown filtered, in display order
   * @param {number} total devices before filtering
   * @param {boolean} filtering a filter is active
   * @param {number} now
   */
  function render(shown, total, filtering, now){
    setText(count, filtering ? `${shown.length} of ${total} shown`
      : total ? `${total} device${total === 1 ? "" : "s"}` : "");
    empty.hidden = shown.length > 0;
    setText(empty, total ? "Nothing matches that filter." : "Nothing yet.");

    const live = new Set(shown.map(d => d.id));
    for(const [id, row] of rows){
      if(!live.has(id)){
        if(row.li.contains(document.activeElement)){
          nextFocusTarget(row.li, live)?.focus({ preventScroll: true });
        }
        row.li.remove();
        rows.delete(id);
      }
    }

    // Re-sorting moves nodes, and moving the focused node drops focus. While a keyboard user is
    // inside the list, hold the order still and only append newcomers.
    const holdOrder = list.contains(document.activeElement);
    shown.forEach((d, i) => {
      let row = rows.get(d.id);
      if(!row){ row = createRow(d.id); rows.set(d.id, row); list.append(row.li); }
      patch(row, d, now);
      if(!holdOrder && list.children[i] !== row.li) list.insertBefore(row.li, list.children[i] ?? null);
    });
  }

  return { render };
}

/**
 * Find the next surviving row button (or previous if at the end) so focus doesn't drop to body
 * when a focused row is pruned or filtered out.
 * @param {HTMLLIElement} li
 * @param {Set<string>} live
 * @returns {HTMLButtonElement | null}
 */
function nextFocusTarget(li, live){
  for(let s = li.nextElementSibling; s; s = s.nextElementSibling){
    const btn = s.firstElementChild;
    if(btn instanceof HTMLButtonElement && btn.dataset.id && live.has(btn.dataset.id)) return btn;
  }
  for(let s = li.previousElementSibling; s; s = s.previousElementSibling){
    const btn = s.firstElementChild;
    if(btn instanceof HTMLButtonElement && btn.dataset.id && live.has(btn.dataset.id)) return btn;
  }
  return null;
}
