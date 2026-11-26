// The model-free fallback tracker on synthetic frames: a skin-coloured
// ellipse ("face") moving over a static background that also contains a
// skin-coloured but motionless patch (which frame differencing must ignore).
import { describe, it, expect, beforeAll } from 'vitest';
import { loadCvNode } from '../../tools/cv-node.mjs';
import { SkinMotionTracker } from '../../src/vision/fallbackTracker.js';

let cv;
beforeAll(async () => { cv = await loadCvNode(); });

function frame(cx) {
  const W = 320, H = 240;
  const m = new cv.Mat(H, W, cv.CV_8UC4, new cv.Scalar(70, 80, 95, 255));        // blue-grey wall
  cv.rectangle(m, new cv.Point(250, 160), new cv.Point(300, 220), new cv.Scalar(205, 150, 120, 255), -1); // static skin-ish box
  cv.ellipse(m, new cv.Point(cx, 110), new cv.Size(32, 42), 0, 0, 360, new cv.Scalar(214, 160, 130, 255), -1); // face
  return m;
}

describe('SkinMotionTracker', () => {
  it('finds the moving skin blob and ignores the static one', () => {
    const tr = new SkinMotionTracker(cv);
    let box = null;
    for (let i = 0; i < 12; i++) {
      const f = frame(100 + i * 6);
      box = tr.detect(f);
      f.delete();
    }
    tr.dispose();
    expect(box).not.toBeNull();
    const cx = box.x + box.w / 2;
    expect(Math.abs(cx - (100 + 11 * 6))).toBeLessThan(15);   // centred on the face
    expect(box.x + box.w).toBeLessThan(250);                  // not the static patch
    expect(box.h / box.w).toBeLessThanOrEqual(1.35 + 1e-9);   // face-like aspect
  });
});
