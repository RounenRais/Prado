// Turns raw face boxes into the two things the experience needs:
//   eye   — smoothed eye offset (metres) for the off-axis "window" camera
//   lean  — LeanController state that moves time toward 1656 or back to today
// Pipeline: face box -> Calibrator (2 s neutral baseline) -> headPose ->
// One Euro filter -> eyeFromPose. Without a camera, the mouse position gives
// a gentle parallax instead, so everything still works.
import { Calibrator, headPose, eyeFromPose, LeanController } from './calibration.js';
import { OneEuroVector } from './oneEuro.js';

const LOST_AFTER = 0.6; // s without a face before we ease back to neutral

export const VIEW_DIST = 0.6; // assumed real distance from the user's eyes to the monitor (m)

export class HeadControl extends EventTarget {
  /**
   * @param tracker     HeadTracker (or null)
   * @param screenDist  distance from the base camera to the virtual screen
   *                    (the painting plane). Real head motion is scaled by
   *                    screenDist / VIEW_DIST so viewing angles match.
   */
  constructor(tracker, { screenDist = 4 } = {}) {
    super();
    this.tracker = tracker;
    this.setScreenDist(screenDist);
    this.calibrator = new Calibrator({ duration: 2 });
    this.filter = new OneEuroVector(['x', 'y', 'scale'], { minCutoff: 0.8, beta: 0.4, dCutoff: 1 });
    this.lean = new LeanController();
    this.eye = { x: 0, y: 0, z: 0 };
    this.pose = null;          // filtered pose
    this.lastBox = null;
    this.lastFaceT = -Infinity;
    this.calibrating = false;
    this.mouse = { x: 0, y: 0, active: false };

    tracker?.addEventListener('face', (e) => this._onFace(e.detail));
    window.addEventListener('pointermove', (e) => {
      this.mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
      this.mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
      this.mouse.active = true;
    });
  }

  /** Rescale head motion for a new virtual screen distance (per artwork). */
  setScreenDist(screenDist) {
    if (screenDist === this.screenDist) return;
    this.screenDist = screenDist;
    const k = screenDist / VIEW_DIST;
    this.eyeOpts = { viewDist: VIEW_DIST, gain: 1.3 * k, gainZ: 0.8 * k };
    this.mouseRange = { x: 0.08 * k, y: 0.05 * k };
  }

  get tracking() { return this.calibrator.calibrated && (performance.now() / 1000 - this.lastFaceT) < LOST_AFTER; }

  /** Begin (or redo) the 2-second neutral calibration. */
  calibrate() {
    this.calibrator.reset();
    this.filter.reset();
    this.lean.state = 'neutral';
    this.calibrating = true;
    this.dispatchEvent(new CustomEvent('calibration', { detail: { progress: 0 } }));
  }

  _onFace({ box, t }) {
    this.lastBox = box;
    if (box) this.lastFaceT = t;
    if (this.calibrating) {
      const base = this.calibrator.add(box, t);
      this.dispatchEvent(new CustomEvent('calibration', { detail: { progress: this.calibrator.progress(t), face: !!box } }));
      if (base) {
        this.calibrating = false;
        this.dispatchEvent(new CustomEvent('calibrated', { detail: base }));
      }
      return;
    }
    if (!box || !this.calibrator.calibrated) return;
    const raw = headPose(box, this.calibrator.baseline);
    this.pose = this.filter.filter(raw, t);
  }

  /**
   * Per frame. Returns { eye, timeDelta, source }.
   * @param dt frame time (s); @param focused only drive time/parallax in focus mode
   */
  update(dt, focused) {
    let target = { x: 0, y: 0, z: 0 };
    let timeDelta = 0;
    let source = 'none';
    if (this.tracking && this.pose) {
      source = 'head';
      target = eyeFromPose(this.pose, this.eyeOpts);
      this.lean.update(this.pose.scale);
      if (focused) timeDelta = this.lean.timeDelta(dt);
    } else {
      this.lean.state = 'neutral';
      if (this.mouse.active && !this.calibrator.calibrated) {
        source = 'mouse';
        target = { x: this.mouse.x * this.mouseRange.x, y: -this.mouse.y * this.mouseRange.y, z: 0 };
      }
    }
    if (!focused) target = { x: 0, y: 0, z: 0 };
    // ease toward the target (also makes losing the face graceful)
    const k = 1 - Math.pow(0.5, dt / (source === 'head' ? 0.05 : 0.15));
    for (const a of ['x', 'y', 'z']) this.eye[a] += (target[a] - this.eye[a]) * k;
    return { eye: this.eye, timeDelta, source };
  }
}
