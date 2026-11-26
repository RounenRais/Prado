// Fallback face tracker WITHOUT any trained model (enable with ?tracker=skin).
// Classical pipeline:
//   1. HSV skin-colour segmentation (cv.inRange, two hue bands because red wraps)
//   2. frame differencing (cv.absdiff + threshold) accumulated into a motion
//      history, so static skin-coloured background (wood, walls) is ignored
//   3. morphology (open/close) and the largest external contour
//      (cv.findContours + cv.boundingRect), trimmed to a face-like aspect ratio.
import { scope, cloneMat } from '../cv/matUtils.js';

export const SKIN_OPS = [
  'cvtColor(RGBA→RGB→HSV)', 'inRange ×2 (skin hue bands)', 'cvtColor(→GRAY)', 'absdiff + threshold (frame differencing)',
  'motion history (addWeighted)', 'morphologyEx(OPEN/CLOSE)', 'findContours(RETR_EXTERNAL)', 'boundingRect (largest contour)',
];

/** Trim a body-ish blob to a face-like box (pure): heads are at most ~1.35× taller than wide. */
export function faceBoxFromBlob(r, maxAspect = 1.35) {
  return { x: r.x, y: r.y, w: r.width, h: Math.min(r.height, Math.round(r.width * maxAspect)) };
}

export class SkinMotionTracker {
  constructor(cv, { lowerA = [0, 40, 60], upperA = [22, 180, 255], lowerB = [165, 40, 60], upperB = [180, 180, 255], minArea = 0.006 } = {}) {
    this.cv = cv;
    Object.assign(this, { lowerA, upperA, lowerB, upperB, minArea });
    this.prevGray = null;
    this.history = null;   // CV_32F motion history in [0,1]
    this.lastBox = null;
  }

  dispose() {
    this.prevGray?.delete(); this.history?.delete();
    this.prevGray = this.history = null;
  }

  /** @param rgba CV_8UC4 frame. @returns {x,y,w,h} | null */
  detect(rgba) {
    const cv = this.cv;
    return scope((track, keep) => {
      const W = rgba.cols, H = rgba.rows;
      const rgb = track(new cv.Mat()), hsv = track(new cv.Mat());
      cv.cvtColor(rgba, rgb, cv.COLOR_RGBA2RGB);
      cv.cvtColor(rgb, hsv, cv.COLOR_RGB2HSV);
      const sc = (a) => track(new cv.Mat(H, W, cv.CV_8UC3, new cv.Scalar(a[0], a[1], a[2])));
      const skinA = track(new cv.Mat()), skinB = track(new cv.Mat()), skin = track(new cv.Mat());
      cv.inRange(hsv, sc(this.lowerA), sc(this.upperA), skinA);
      cv.inRange(hsv, sc(this.lowerB), sc(this.upperB), skinB);
      cv.bitwise_or(skinA, skinB, skin);

      // frame differencing -> decaying motion history
      const gray = track(new cv.Mat());
      cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY);
      cv.GaussianBlur(gray, gray, new cv.Size(5, 5), 0);
      if (!this.prevGray) {
        this.prevGray = cloneMat(gray);
        this.history = cv.Mat.zeros(H, W, cv.CV_32F);
      }
      const diff = track(new cv.Mat()), motion = track(new cv.Mat()), motionF = track(new cv.Mat());
      cv.absdiff(gray, this.prevGray, diff);
      cv.threshold(diff, motion, 14, 255, cv.THRESH_BINARY);
      cv.dilate(motion, motion, track(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(21, 21))));
      motion.convertTo(motionF, cv.CV_32F, 1 / 255);
      const hist2 = track(new cv.Mat());
      cv.addWeighted(this.history, 0.92, motionF, 0.5, 0, hist2);
      cv.threshold(hist2, this.history, 1, 1, cv.THRESH_TRUNC);
      gray.copyTo(this.prevGray);

      const active = track(new cv.Mat());
      cv.threshold(this.history, active, 0.08, 255, cv.THRESH_BINARY);
      const active8 = track(new cv.Mat());
      active.convertTo(active8, cv.CV_8U);
      // a still user is fine: keep the area around the last face "active"
      if (this.lastBox) {
        const b = this.lastBox, m = Math.round(b.w * 0.3);
        cv.rectangle(active8, new cv.Point(b.x - m, b.y - m), new cv.Point(b.x + b.w + m, b.y + b.h + m), new cv.Scalar(255), -1);
      }
      const cand = track(new cv.Mat());
      cv.bitwise_and(skin, active8, cand);
      const k = track(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(7, 7)));
      cv.morphologyEx(cand, cand, cv.MORPH_OPEN, k);
      cv.morphologyEx(cand, cand, cv.MORPH_CLOSE, k);

      const cs = track(new cv.MatVector()), hier = track(new cv.Mat());
      cv.findContours(cand, cs, hier, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
      let best = null, bestA = this.minArea * W * H;
      for (let i = 0; i < cs.size(); i++) {
        const c = cs.get(i);
        const a = cv.contourArea(c);
        if (a > bestA) { bestA = a; best = cv.boundingRect(c); }
        c.delete();
      }
      this.lastBox = best ? faceBoxFromBlob(best) : null;
      return this.lastBox;
    });
  }
}
