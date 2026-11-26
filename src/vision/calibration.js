// Calibration + head-pose math (pure functions, unit tested).
//
// The tracker reports a face box in camera pixels. During calibration the user
// sits still for ~2 s; we store the median centre and width as the baseline.
// Afterwards we express the head pose relative to that baseline:
//   x, y : offset of the face centre in "face widths" (≈ 15 cm each), with x
//          positive to the USER's right (the camera image is mirrored)
//   scale: current face width / baseline width (> 1 = leaning in)

export const FACE_WIDTH_M = 0.15; // typical adult face width, used to convert to metres

const median = (a) => {
  const s = [...a].sort((p, q) => p - q);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export class Calibrator {
  /**
   * @param maxSizeDrift  max relative change of face width inside the window
   * @param maxMove       max centre movement inside the window, in face widths
   */
  constructor({ duration = 2.0, minSamples = 10, maxSizeDrift = 0.06, maxMove = 0.25 } = {}) {
    Object.assign(this, { duration, minSamples, maxSizeDrift, maxMove });
    this.reset();
  }

  reset() { this.samples = []; this.start = null; this.baseline = null; }

  get calibrated() { return this.baseline !== null; }

  /** 0..1 progress of the current calibration window. */
  progress(t) { return this.start === null ? 0 : Math.min(1, (t - this.start) / this.duration); }

  /**
   * Feed a face observation (box {x,y,w,h} in px) at time t (s). Losing the
   * face, or moving / leaning too much, restarts the window — the user must
   * be still *and* visible for the whole duration.
   * Returns the baseline once done, else null.
   */
  add(box, t) {
    if (this.baseline) return this.baseline;
    if (!box) { this.samples = []; this.start = null; return null; }
    const s = { cx: box.x + box.w / 2, cy: box.y + box.h / 2, w: box.w };
    const first = this.samples[0];
    if (first && (Math.abs(s.w - first.w) / first.w > this.maxSizeDrift
      || Math.hypot(s.cx - first.cx, s.cy - first.cy) / first.w > this.maxMove)) {
      this.samples = []; this.start = null;   // not still: start over from here
    }
    if (this.start === null) this.start = t;
    this.samples.push(s);
    if (t - this.start >= this.duration && this.samples.length >= this.minSamples) {
      this.baseline = {
        cx: median(this.samples.map((s) => s.cx)),
        cy: median(this.samples.map((s) => s.cy)),
        w: median(this.samples.map((s) => s.w)),
      };
    }
    return this.baseline;
  }
}

/**
 * Head pose relative to the baseline. Pure.
 * Offsets are divided by the CURRENT face width (a known physical size), so
 * they stay metric while leaning in or out.
 */
export function headPose(box, baseline) {
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  return {
    x: -(cx - baseline.cx) / box.w,  // mirrored: user's right = +x
    y: -(cy - baseline.cy) / box.w,  // image y grows downward: up = +y
    scale: box.w / baseline.w,
  };
}

/**
 * Eye position in metres for the off-axis camera, relative to the calibrated
 * pose. `viewDist` is the assumed calibrated eye-to-screen distance; leaning in
 * (scale > 1) brings the eye closer: z = viewDist/scale - viewDist (negative).
 * `gain` exaggerates the motion for a stronger parallax effect.
 */
export function eyeFromPose(pose, { viewDist = 0.6, gain = 2.5, gainZ = 1.5 } = {}) {
  return {
    x: pose.x * FACE_WIDTH_M * gain,
    y: pose.y * FACE_WIDTH_M * gain,
    z: (viewDist / pose.scale - viewDist) * gainZ,
  };
}

/**
 * Lean-in controller with a dead-zone and hysteresis.
 * lean = scale - 1. States: 'neutral' | 'in' | 'out'.
 *   neutral → in  when lean >  enterIn,   in  → neutral when lean <  exitIn
 *   neutral → out when lean < -enterOut,  out → neutral when lean > -exitOut
 * While 'in', time moves toward 1 (the past) at rateIn/s; while 'out', back
 * toward 0 (today) at rateOut/s; 'neutral' leaves time where it is.
 */
export class LeanController {
  constructor({ enterIn = 0.1, exitIn = 0.06, enterOut = 0.08, exitOut = 0.04, rateIn = 0.16, rateOut = 0.35 } = {}) {
    Object.assign(this, { enterIn, exitIn, enterOut, exitOut, rateIn, rateOut });
    this.state = 'neutral';
  }

  /** Update with the current scale; returns the state. */
  update(scale) {
    const lean = scale - 1;
    switch (this.state) {
      case 'neutral':
        if (lean > this.enterIn) this.state = 'in';
        else if (lean < -this.enterOut) this.state = 'out';
        break;
      case 'in':
        if (lean < this.exitIn) this.state = 'neutral';
        break;
      case 'out':
        if (lean > -this.exitOut) this.state = 'neutral';
        break;
    }
    return this.state;
  }

  /** Time delta to apply for a frame of length dt. */
  timeDelta(dt) {
    if (this.state === 'in') return this.rateIn * dt;
    if (this.state === 'out') return -this.rateOut * dt;
    return 0;
  }
}
