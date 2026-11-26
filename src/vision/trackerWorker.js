// Web Worker: face detection off the main thread at ~15 Hz.
// Loads the locally vendored OpenCV.js (no CDN) and runs either
//   - 'haar' : the classical Viola–Jones Haar cascade (pre-trained XML from the
//              OpenCV repository — the ONLY pre-trained component, face detection only)
//   - 'skin' : SkinMotionTracker (no trained model at all)
// Messages in : {type:'init', method, opencvUrl, cascadeUrl} | {type:'frame', width, height, buffer}
// Messages out: {type:'ready'} | {type:'face', box, ms} | {type:'error', message}
import { SkinMotionTracker } from './fallbackTracker.js';

let cv = null;
let method = 'haar';
let classifier = null;
let skin = null;

async function loadOpenCVInWorker(url) {
  const src = await (await fetch(url)).text();
  // opencv.js picks its "web worker" branch when importScripts exists; module
  // workers don't have it, so provide a no-op (the WASM is embedded in the file).
  if (typeof self.importScripts !== 'function') self.importScripts = () => {};
  (0, eval)(src); // indirect eval: runs as global code, defines self.cv
  const m = self.cv;
  if (!m.Mat) await new Promise((r) => { m.onRuntimeInitialized = r; });
  delete m.then;
  return m;
}

async function init(msg) {
  method = msg.method;
  cv = await loadOpenCVInWorker(msg.opencvUrl);
  if (method === 'haar') {
    const xml = new Uint8Array(await (await fetch(msg.cascadeUrl)).arrayBuffer());
    cv.FS_createDataFile('/', 'face.xml', xml, true, false, false);
    classifier = new cv.CascadeClassifier();
    if (!classifier.load('face.xml')) throw new Error('could not load Haar cascade');
  } else {
    skin = new SkinMotionTracker(cv);
  }
  postMessage({ type: 'ready', method });
}

/** Viola–Jones: grayscale -> equalizeHist -> detectMultiScale; keep the largest face. */
function detectHaar(rgba) {
  const gray = new cv.Mat();
  const faces = new cv.RectVector();
  try {
    cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY);
    cv.equalizeHist(gray, gray);
    classifier.detectMultiScale(gray, faces, 1.15, 4, 0, new cv.Size(28, 28));
    let best = null;
    for (let i = 0; i < faces.size(); i++) {
      const f = faces.get(i);
      if (!best || f.width > best.w) best = { x: f.x, y: f.y, w: f.width, h: f.height };
    }
    return best;
  } finally {
    gray.delete(); faces.delete();
  }
}

self.onmessage = async (e) => {
  const msg = e.data;
  try {
    if (msg.type === 'init') return await init(msg);
    if (msg.type === 'frame' && cv) {
      const t0 = performance.now();
      const rgba = new cv.Mat(msg.height, msg.width, cv.CV_8UC4);
      rgba.data.set(new Uint8Array(msg.buffer));
      let box;
      try { box = method === 'haar' ? detectHaar(rgba) : skin.detect(rgba); } finally { rgba.delete(); }
      postMessage({ type: 'face', box, ms: performance.now() - t0 });
    }
  } catch (err) {
    postMessage({ type: 'error', message: String(err?.message ?? err) });
  }
};
