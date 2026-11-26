// The second control value: dive ∈ [0, 1], independent of time t.
// play(1) runs the ~6 s cinematic forward, play(0) runs it in reverse; it can
// be interrupted and reversed at any moment (the raw progress just turns
// around). `value` is the eased progress the director uses.
import { clamp01, smootherstep } from './diveMath.js';

export class DiveValue extends EventTarget {
  constructor({ duration = 6 } = {}) {
    super();
    this.duration = duration;
    this.raw = 0;        // linear progress
    this.target = 0;
    this.value = 0;      // eased
  }

  get active() { return this.raw > 0 || this.target > 0; }
  get playing() { return this.raw !== this.target; }

  play(to = 1) {
    this.target = to ? 1 : 0;
    this.dispatchEvent(new CustomEvent('play', { detail: this.target }));
  }

  /** Jump (tests/screenshots). */
  set(v) { this.raw = this.target = clamp01(v); this.value = this.ease(this.raw); }

  ease(x) { return 0.5 * smootherstep(x) + 0.5 * x * x * (3 - 2 * x); }

  update(dt) {
    if (this.raw !== this.target) {
      const step = dt / this.duration;
      this.raw = this.target > this.raw ? Math.min(this.target, this.raw + step) : Math.max(this.target, this.raw - step);
      if (this.raw === this.target) this.dispatchEvent(new CustomEvent('done', { detail: this.target }));
    }
    this.value = this.ease(this.raw);
    return this.value;
  }
}
