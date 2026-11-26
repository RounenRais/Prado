// Loads the locally vendored OpenCV.js (public/vendor/opencv.js — no CDN)
// in the browser and resolves once the WASM runtime is ready.
let promise = null;

export function loadOpenCV(url = '/vendor/opencv.js') {
  if (promise) return promise;
  promise = new Promise((resolve, reject) => {
    const done = () => {
      const cv = window.cv;
      // The Emscripten module is a thenable resolving to itself; remove then()
      // so it can be passed through Promises without infinite unwrapping.
      delete cv.then;
      resolve(cv);
    };
    const s = document.createElement('script');
    s.src = url;
    s.async = true;
    s.onerror = () => reject(new Error(`Could not load ${url}`));
    s.onload = () => {
      const cv = window.cv;
      if (cv?.Mat) done();
      else if (cv) cv.onRuntimeInitialized = done;
      else reject(new Error('OpenCV.js did not define window.cv'));
    };
    document.head.appendChild(s);
  });
  return promise;
}
