// One Euro filter (Casiez, Roussel & Vogel, CHI 2012): an adaptive low-pass
// filter. At low speeds the cutoff is low (kills jitter); as the signal moves
// faster the cutoff rises (keeps lag small). Pure, no dependencies.

const alpha = (cutoff, dt) => {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
};

export class OneEuroFilter {
  /**
   * @param minCutoff  Hz — lower = smoother when still
   * @param beta       speed coefficient — higher = less lag when moving
   * @param dCutoff    Hz — cutoff for the derivative estimate
   */
  constructor({ minCutoff = 1.0, beta = 0.02, dCutoff = 1.0 } = {}) {
    Object.assign(this, { minCutoff, beta, dCutoff });
    this.reset();
  }

  reset() { this.x = null; this.dx = 0; this.t = null; }

  /** Filter value x observed at time t (seconds). */
  filter(x, t) {
    if (this.x === null) { this.x = x; this.t = t; return x; }
    const dt = Math.max(1e-3, t - this.t);
    this.t = t;
    const rawDx = (x - this.x) / dt;
    this.dx += alpha(this.dCutoff, dt) * (rawDx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += alpha(cutoff, dt) * (x - this.x);
    return this.x;
  }
}

/** Convenience: independent One Euro filters for several named channels. */
export class OneEuroVector {
  constructor(keys, opts) {
    this.f = Object.fromEntries(keys.map((k) => [k, new OneEuroFilter(opts)]));
  }
  filter(obj, t) {
    const out = {};
    for (const k of Object.keys(this.f)) out[k] = this.f[k].filter(obj[k], t);
    return out;
  }
  reset() { Object.values(this.f).forEach((f) => f.reset()); }
}
