// The single time value t that drives the experience.
// Inputs (slider, wheel, Q/E keys, head lean) set a *target*; the displayed
// value follows it with frame-rate independent exponential smoothing.
import { clamp01 } from './transitions.js';

export class TimeValue extends EventTarget {
  constructor({ halfLife = 0.18 } = {}) {
    super();
    this.value = 0;
    this.target = 0;
    this.halfLife = halfLife; // seconds for the gap to halve
    this.source = 'none';     // last input that moved the target
  }

  set(target, source = 'ui') {
    this.target = clamp01(target);
    this.source = source;
  }

  nudge(delta, source = 'ui') { this.set(this.target + delta, source); }

  /** Advance the smoothing; returns the new value. */
  update(dt) {
    const prev = this.value;
    this.value = smoothTowards(this.value, this.target, dt, this.halfLife);
    if (Math.abs(this.value - this.target) < 1e-4) this.value = this.target;
    if (this.value !== prev) this.dispatchEvent(new CustomEvent('change', { detail: this.value }));
    return this.value;
  }
}

/** Exponential approach: after `halfLife` seconds half of the gap remains. Pure. */
export function smoothTowards(current, target, dt, halfLife) {
  if (halfLife <= 0) return target;
  const k = 1 - Math.pow(0.5, dt / halfLife);
  return current + (target - current) * k;
}
