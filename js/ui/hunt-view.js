// @ts-check
/* The hunt screen: gauge, readout, verdict and the 60-second trace. It renders a Readout from
   HuntSession and owns no state of its own beyond the DOM. */

import { strength } from "../signal.js";
import { displayName } from "../device-store.js";
import { HISTORY_SPAN_MS } from "../config.js";
import { setText } from "./dom.js";

/** @typedef {import("../hunt.js").Readout} Readout */
/** @typedef {import("../signal.js").Sample} Sample */

const ARC_LENGTH = Math.PI * 160;   // the gauge arc is a 160-unit-radius semicircle
const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * @param {object} els
 * @param {HTMLElement} els.name
 * @param {SVGElement} els.needle
 * @param {SVGElement} els.arc
 * @param {SVGGElement} els.ticks
 * @param {HTMLElement} els.glow
 * @param {HTMLElement} els.rssi
 * @param {HTMLElement} els.distance
 * @param {HTMLElement} els.verdict
 * @param {HTMLElement} els.word
 * @param {HTMLElement} els.why
 * @param {HTMLCanvasElement} els.trace
 */
export function createHuntView(els){
  drawTicks(els.ticks);
  els.arc.style.strokeDasharray = String(ARC_LENGTH);
  els.arc.style.strokeDashoffset = String(ARC_LENGTH);
  els.needle.style.transform = "rotate(-90deg)";

  // Trace colours come from the stylesheet so the palette has one source of truth.
  const css = getComputedStyle(document.documentElement);
  const gridColour = css.getPropertyValue("--hairline").trim() || "#2C3340";
  const lineColour = css.getPropertyValue("--amber").trim() || "#F0A639";

  /** @param {string} name */
  function show(name){
    setText(els.name, displayName(name));
  }

  /** Land keyboard and screen-reader users on the target's name. */
  function focus(){ els.name.focus({ preventScroll: true }); }

  /** @param {Readout} r */
  function paint(r){
    // Needle sweeps -90deg (far) to +90deg (here).
    els.needle.style.transform = `rotate(${(-90 + r.p * 180).toFixed(1)}deg)`;
    els.arc.style.strokeDashoffset = String(ARC_LENGTH * (1 - r.p));
    els.glow.style.opacity = (r.p * r.p).toFixed(2);
    setText(els.rssi, r.rssi);
    setText(els.distance, r.distance);
    els.verdict.classList.toggle("warmer", r.tone === "warmer");
    els.verdict.classList.toggle("colder", r.tone === "colder");
    setText(els.word, r.word);
    setText(els.why, r.why);
  }

  /**
   * @param {readonly Sample[]} history oldest first
   * @param {number} now
   */
  function drawTrace(history, now){
    const c = els.trace;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth, ht = c.clientHeight;
    if(!w || !ht) return;
    if(c.width !== Math.round(w * dpr) || c.height !== Math.round(ht * dpr)){
      c.width = Math.round(w * dpr);
      c.height = Math.round(ht * dpr);
    }
    const g = c.getContext("2d");
    if(!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, ht);

    g.strokeStyle = gridColour;
    g.lineWidth = 1;
    for(let i = 1; i < 4; i++){
      const y = (ht / 4) * i;
      g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
    }

    const pts = history.filter(s => now - s.t <= HISTORY_SPAN_MS);
    if(pts.length < 2) return;
    g.beginPath();
    pts.forEach((s, i) => {
      const x = w - ((now - s.t) / HISTORY_SPAN_MS) * w;
      const y = ht - strength(s.ema) * (ht - 8) - 4;
      if(i) g.lineTo(x, y); else g.moveTo(x, y);
    });
    g.strokeStyle = lineColour;
    g.lineWidth = 2;
    g.lineJoin = "round";
    g.lineCap = "round";
    g.stroke();
  }

  return { show, focus, paint, drawTrace };
}

/** @param {SVGGElement} g */
function drawTicks(g){
  for(let i = 0; i <= 20; i++){
    const major = i % 5 === 0;
    const a = Math.PI * (1 - i / 20);
    const r1 = major ? 132 : 140, r2 = 150;
    const l = document.createElementNS(SVG_NS, "line");
    l.setAttribute("x1", String(200 + Math.cos(a) * r1));
    l.setAttribute("y1", String(168 - Math.sin(a) * r1));
    l.setAttribute("x2", String(200 + Math.cos(a) * r2));
    l.setAttribute("y2", String(168 - Math.sin(a) * r2));
    l.setAttribute("class", major ? "tick major" : "tick");
    g.append(l);
  }
}
