// Head tracker — the small interface the rest of the app uses:
//
//   const tracker = new HeadTracker({ method: 'haar' | 'skin' });
//   tracker.addEventListener('face',   e => e.detail /* {box, frameW, frameH, ms, t} */);
//   tracker.addEventListener('status', e => e.detail /* {state, message?} */);
//   await tracker.start();  tracker.stop();
//
// The Haar cascade (Viola–Jones) is isolated in trackerWorker.js; the
// model-free fallback (HSV skin + frame differencing + largest contour) is
// switched on with ?tracker=skin. Frames are downscaled to 320×240 and sent
// to a Web Worker at ~15 Hz (only when the worker is idle, so it never queues).

export const FRAME_W = 320;
export const FRAME_H = 240;

export function trackerMethodFromURL(search = location.search) {
  return new URLSearchParams(search).get('tracker') === 'skin' ? 'skin' : 'haar';
}

export class HeadTracker extends EventTarget {
  constructor({ method = 'haar', hz = 15 } = {}) {
    super();
    this.method = method;
    this.interval = 1000 / hz;
    this.state = 'idle';
    this.video = null;
    this.stream = null;
    this.worker = null;
    this.busy = false;
    this.lastSent = 0;
    this.canvas = document.createElement('canvas');
    this.canvas.width = FRAME_W; this.canvas.height = FRAME_H;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
  }

  _status(state, message) {
    this.state = state;
    this.dispatchEvent(new CustomEvent('status', { detail: { state, message } }));
  }

  async start() {
    if (this.state === 'running' || this.state === 'loading') return;
    if (!navigator.mediaDevices?.getUserMedia) { this._status('nocamera', 'getUserMedia unavailable'); return; }
    this._status('loading');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: false,
      });
    } catch (err) {
      this._status(err?.name === 'NotAllowedError' ? 'denied' : 'nocamera', err?.message);
      return;
    }
    this.video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, srcObject: this.stream });
    await this.video.play();

    this.worker = new Worker(new URL('./trackerWorker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e) => this._onWorker(e.data);
    this.worker.onerror = (e) => this._status('error', e.message);
    this.worker.postMessage({
      type: 'init', method: this.method,
      opencvUrl: new URL('/vendor/opencv.js', location.href).href,
      cascadeUrl: new URL('/cascades/haarcascade_frontalface_default.xml', location.href).href,
    });
    this._loop = () => { this._pump(); this._raf = requestAnimationFrame(this._loop); };
    this._raf = requestAnimationFrame(this._loop);
  }

  stop() {
    cancelAnimationFrame(this._raf);
    this.worker?.terminate();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.worker = this.stream = this.video = null;
    this.busy = false;
    this._status('idle');
  }

  _onWorker(msg) {
    if (msg.type === 'ready') { this.ready = true; this._status('running'); }
    else if (msg.type === 'face') {
      this.busy = false;
      this.dispatchEvent(new CustomEvent('face', {
        detail: { box: msg.box, frameW: FRAME_W, frameH: FRAME_H, ms: msg.ms, t: performance.now() / 1000 },
      }));
    } else if (msg.type === 'error') { this.busy = false; this._status('error', msg.message); }
  }

  /** Send a downscaled frame if the worker is idle and ~1/hz has elapsed. */
  _pump() {
    if (!this.ready || this.busy || !this.video || this.video.readyState < 2) return;
    const now = performance.now();
    if (now - this.lastSent < this.interval) return;
    this.lastSent = now;
    this.ctx.drawImage(this.video, 0, 0, FRAME_W, FRAME_H);
    const img = this.ctx.getImageData(0, 0, FRAME_W, FRAME_H);
    this.busy = true;
    this.worker.postMessage({ type: 'frame', width: FRAME_W, height: FRAME_H, buffer: img.data.buffer }, [img.data.buffer]);
  }
}
