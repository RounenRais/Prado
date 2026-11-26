// Black scan margins around a reproduction, found with classical operations
// instead of guessed numbers: gray -> threshold -> morphological opening (drops
// specks, dust, signature dots) -> boundingRect of the mask.
import { scope } from '../cv/matUtils.js';

export const MARGIN_OPS = ['cvtColor(RGB→GRAY)', 'threshold(> t)', 'morphologyEx(OPEN, 9×9)', 'boundingRect (of the binary mask)'];

/**
 * Content rectangle of an RGB Mat whose border may be (near-)black.
 * @returns {{x, y, width, height, trimmed: boolean}} in pixels
 */
export function contentRect(cv, rgb, { thresh = 18, minMargin = 2 } = {}) {
  return scope((track) => {
    const gray = track(new cv.Mat());
    cv.cvtColor(rgb, gray, cv.COLOR_RGB2GRAY);
    const bin = track(new cv.Mat());
    cv.threshold(gray, bin, thresh, 255, cv.THRESH_BINARY);
    const k = track(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(9, 9)));
    cv.morphologyEx(bin, bin, cv.MORPH_OPEN, k);
    if (cv.countNonZero(bin) === 0) return { x: 0, y: 0, width: rgb.cols, height: rgb.rows, trimmed: false };
    const r = cv.boundingRect(bin); // bounding box of the non-zero pixels of a CV_8UC1 mask
    // Only trim borders that are really margins (a few px of tolerance).
    const x0 = r.x > minMargin ? r.x : 0, y0 = r.y > minMargin ? r.y : 0;
    const x1 = rgb.cols - (r.x + r.width) > minMargin ? r.x + r.width : rgb.cols;
    const y1 = rgb.rows - (r.y + r.height) > minMargin ? r.y + r.height : rgb.rows;
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0, trimmed: x1 - x0 < rgb.cols || y1 - y0 < rgb.rows };
  });
}
