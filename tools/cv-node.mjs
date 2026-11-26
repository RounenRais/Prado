// Load OpenCV.js (WASM) in Node.js for the offline tools and unit tests.
import { createRequire } from 'node:module';

let cached = null;

export async function loadCvNode() {
  if (cached) return cached;
  const require = createRequire(import.meta.url);
  const cv = require('@techstark/opencv-js');
  if (!cv.Mat) await new Promise((resolve) => { cv.onRuntimeInitialized = resolve; });
  // The Emscripten module is a "thenable" whose then() resolves to itself.
  // Returning it from an async function would make the Promise machinery
  // unwrap it forever, so drop then() once the runtime is ready.
  delete cv.then;
  cached = cv;
  return cv;
}
