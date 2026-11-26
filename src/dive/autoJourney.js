// "Auto journey" for live demos: t runs 0 → 1 through the five stages with a
// short pause and a caption on each, then the dive starts. Space skips ahead,
// Esc cancels. A small state machine driven by update(dt); no DOM here.
import { STAGES } from '../timeline/transitions.js';

export const JOURNEY = { move: 2.6, hold: 1.4 }; // seconds per stage: travel + pause (4 × 4 s ≈ 16 s)

export class AutoJourney extends EventTarget {
  constructor() {
    super();
    this.active = false;
  }

  start() {
    this.active = true;
    this.stage = 0;          // index of the stage we are holding at / heading to
    this.phase = 'hold';
    this.clock = 0;
    this._emit('caption', 0);
  }

  cancel() {
    if (!this.active) return;
    this.active = false;
    this._emit('end', 'cancel');
  }

  /** Jump to the next stage (Space). */
  skip() {
    if (!this.active) return;
    if (this.phase === 'move') { this.phase = 'hold'; this.clock = 0; this._emit('caption', this.stage); return; }
    this.clock = JOURNEY.hold;
  }

  /**
   * @returns {number|null} the time value t to show this frame (null = inactive)
   */
  update(dt) {
    if (!this.active) return null;
    this.clock += dt;
    const last = STAGES.length - 1;
    if (this.phase === 'hold') {
      if (this.clock >= JOURNEY.hold) {
        if (this.stage >= last) {
          this.active = false;
          this._emit('end', 'dive');
          return 1;
        }
        this.phase = 'move'; this.clock = 0; this.stage++;
      }
      return STAGES[this.stage].t;
    }
    // move from the previous stage to this.stage
    const u = Math.min(1, this.clock / JOURNEY.move);
    const e = u * u * (3 - 2 * u);
    const t = STAGES[this.stage - 1].t + (STAGES[this.stage].t - STAGES[this.stage - 1].t) * e;
    if (u >= 1) { this.phase = 'hold'; this.clock = 0; this._emit('caption', this.stage); }
    return t;
  }

  _emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
}
