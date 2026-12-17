// @ts-check
/* The click track. Pace carries the distance; the screen is secondary, so the hunt works with
   the phone in a pocket. */

import { clickInterval } from "./signal.js";

export class ClickTrack {
  sound = true;
  buzz = true;
  /** @type {AudioContext | null} */
  #ctx = null;

  /** Browsers only start audio from a user gesture: call this from one. */
  unlock(){
    try{
      if(!this.#ctx && typeof AudioContext === "function") this.#ctx = new AudioContext();
      if(this.#ctx?.state === "suspended") this.#ctx.resume().catch(() => {});
    }catch{ /* Audio is optional. A later gesture can try again. */ }
  }

  /** @param {number} p strength 0..1: higher is a brighter, longer click */
  click(p){
    p = Number.isFinite(p) ? p : 0;
    if(this.buzz){
      try{ navigator.vibrate?.(14 + Math.round(p * 22)); }
      catch{ /* Vibration may be blocked independently of sound. */ }
    }
    const ctx = this.#ctx;
    if(!this.sound || ctx?.state !== "running") return;
    try{
      const t = ctx.currentTime;
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = "square";
      osc.frequency.value = 620 + p * 900;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.18, t + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.06);
    }catch{ /* A failed click must not stop the metronome. */ }
  }
}

/* Calls `beat` repeatedly; the strength it returns sets the gap before the next beat. A
   self-rescheduling timeout rather than an interval, because the period changes every beat. */
export class Metronome {
  /** @type {ReturnType<typeof setTimeout> | null} */
  #timer = null;
  #beat;

  /** @param {() => number} beat returns strength 0..1 */
  constructor(beat){ this.#beat = beat; }

  get running(){ return this.#timer != null; }

  start(){
    if(this.running) return;
    const step = () => {
      this.#timer = null;
      let p;
      try{ p = this.#beat(); }
      catch{ return; } // Stop cleanly so a later start can recover.
      this.#timer = setTimeout(step, clickInterval(p));
    };
    step();
  }

  stop(){
    if(this.#timer != null){ clearTimeout(this.#timer); this.#timer = null; }
  }
}
