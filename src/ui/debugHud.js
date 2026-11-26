// CV debug HUD (toggle with D): webcam preview + face box + tracker state
// + FPS, and thumbnails of the intermediate images of the current stage,
// each captioned with the OpenCV functions that produced it.
import { addStrings, t, onLangChange } from './i18n.js';

addStrings({
  tr: {
    'hud.title': 'CV Hata Ayıklama (D)', 'hud.camera': 'Kamera', 'hud.stages': 'Ara görüntüler',
    'hud.nocam': 'Kamera kapalı', 'hud.fps': 'FPS', 'hud.tracker': 'İzleyici', 'hud.stage': 'Aşama',
    'cap.original': 'Orijinal (2048 px)', 'cap.today': '0 · Bugün (CLAHE + yüksek geçiren)',
    'cap.restore': '1 · Orijinal renkler — SİMÜLASYON', 'cap.kmeans64': '2 · K-ortalamalar k=64',
    'cap.kmeans16': '2 · K-ortalamalar k=16', 'cap.kmeans8': '2 · K-ortalamalar k=8', 'cap.kmeans4': '2 · K-ortalamalar k=4',
    'cap.edges': '3 · Kenar haritası (alt çizim)', 'cap.strokes': '3 · Fırça sırası (R=zaman, G=çizgi)',
    'cap.front': '4 · Ön plan katmanı (GrabCut)', 'cap.mid': '4 · Orta plan katmanı', 'cap.background': '4 · Arka plan (inpaint)',
    'cap.labels': 'Motif maskeleri (etiketler)',
  },
  en: {
    'hud.title': 'CV Debug (D)', 'hud.camera': 'Camera', 'hud.stages': 'Intermediate images',
    'hud.nocam': 'Camera off', 'hud.fps': 'FPS', 'hud.tracker': 'Tracker', 'hud.stage': 'Stage',
    'cap.original': 'Original (2048 px)', 'cap.today': '0 · Today (CLAHE + high-pass)',
    'cap.restore': '1 · Original colours — SIMULATION', 'cap.kmeans64': '2 · K-means k=64',
    'cap.kmeans16': '2 · K-means k=16', 'cap.kmeans8': '2 · K-means k=8', 'cap.kmeans4': '2 · K-means k=4',
    'cap.edges': '3 · Edge map (underdrawing)', 'cap.strokes': '3 · Stroke order (R=time, G=line)',
    'cap.front': '4 · Foreground layer (GrabCut)', 'cap.mid': '4 · Middle layer', 'cap.background': '4 · Background (inpainted)',
    'cap.labels': 'Motif masks (labels)',
  },
});

/** Which thumbnails belong to which stage (0..4). */
export const STAGE_THUMBS = [
  ['original', 'today'],
  ['today', 'restore'],
  ['kmeans64', 'kmeans16', 'kmeans8', 'kmeans4'],
  ['edges', 'strokes'],
  ['front', 'mid', 'background', 'labels'],
];

export class DebugHud {
  constructor(root, stages) {
    this.stages = stages;
    this.visible = false;
    this.stageIndex = -1;
    this.el = document.createElement('aside');
    this.el.className = 'debug-hud interactive';
    this.el.innerHTML = `
      <h2 data-i18n="hud.title"></h2>
      <section>
        <h3 data-i18n="hud.camera"></h3>
        <div class="cam-row">
          <div class="cam-wrap"><canvas class="cam" width="320" height="240"></canvas><div class="cam-off" data-i18n="hud.nocam"></div></div>
          <dl class="stats">
            <dt data-i18n="hud.fps"></dt><dd class="fps">—</dd>
            <dt data-i18n="hud.tracker"></dt><dd class="tracker">—</dd>
            <dt data-i18n="hud.stage"></dt><dd class="stage">—</dd>
          </dl>
        </div>
      </section>
      <section>
        <h3 data-i18n="hud.stages"></h3>
        <div class="thumbs"></div>
      </section>`;
    root.appendChild(this.el);
    this.cam = this.el.querySelector('.cam');
    this.camCtx = this.cam.getContext('2d');
    this.thumbs = this.el.querySelector('.thumbs');
    this.fpsEl = this.el.querySelector('.fps');
    this.trackerEl = this.el.querySelector('.tracker');
    this.stageEl = this.el.querySelector('.stage');
    this._frames = 0; this._last = performance.now();
    this._relabel();
    onLangChange(() => { this._relabel(); this.setStage(this.stageIndex, true); });
    // D also strafes right while walking, so the key only toggles the HUD
    // when `canToggleWithKey()` allows it (main.js: not walking with a locked
    // pointer). The "CV" button in the top bar always works.
    this.canToggleWithKey = () => true;
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyD' && !(e.target instanceof HTMLInputElement) && !e.repeat && this.canToggleWithKey()) this.toggle();
    });
    const btn = document.createElement('button');
    btn.className = 'pill'; btn.id = 'hud-toggle'; btn.textContent = 'CV';
    btn.title = 'D';
    btn.addEventListener('click', () => this.toggle());
    root.querySelector('.topbar')?.insertBefore(btn, root.querySelector('#lang'));
  }

  _relabel() {
    this.el.querySelectorAll('[data-i18n]').forEach((n) => { n.textContent = t(n.dataset.i18n); });
  }

  toggle(force) {
    this.visible = force ?? !this.visible;
    this.el.classList.toggle('open', this.visible);
    document.body.classList.toggle('hud-open', this.visible);
  }

  /** Switch to another artwork's stage images. */
  setStages(stages) {
    this.stages = stages ?? {};
    this.setStage(this.stageIndex, true);
  }

  /** Show thumbnails for stage index 0..4 (continuous t is mapped by the caller). */
  setStage(i, force = false) {
    if (i === this.stageIndex && !force) return;
    this.stageIndex = i;
    this.stageEl.textContent = i >= 0 ? String(i) : '—';
    this.thumbs.innerHTML = '';
    for (const key of STAGE_THUMBS[Math.max(0, i)] ?? []) {
      const s = this.stages[key];
      if (!s) continue;
      const fig = document.createElement('figure');
      const img = thumbnail(s.image, key);
      const cap = document.createElement('figcaption');
      cap.innerHTML = `<b>${t(`cap.${key}`)}</b>${s.ms != null ? ` <span class="ms">${s.ms} ms</span>` : ''}<br><code>${(s.ops || []).join(' → ')}</code>`;
      fig.append(img, cap);
      this.thumbs.appendChild(fig);
    }
  }

  /** Called every rendered frame to compute FPS. */
  tick() {
    this._frames++;
    const now = performance.now();
    if (now - this._last > 500) {
      this.fpsEl.textContent = (this._frames * 1000 / (now - this._last)).toFixed(0);
      this._frames = 0; this._last = now;
    }
  }

  /** Tracker status text (e.g. 'calibrating', 'tracking (haar)'). */
  setTracker(text) { this.trackerEl.textContent = text; }

  /** Draw a webcam frame + optional face box {x,y,w,h} in tracker-frame pixels (frameW×frameH). */
  drawCamera(video, face, frameW = 320, frameH = 240) {
    if (!this.visible) return;
    this.el.classList.add('has-cam');
    const c = this.camCtx, W = this.cam.width, H = this.cam.height;
    c.save();
    c.translate(W, 0); c.scale(-1, 1);           // mirror like a selfie view
    c.drawImage(video, 0, 0, W, H);
    if (face) {
      const sx = W / frameW, sy = H / frameH;
      c.strokeStyle = '#4ade80'; c.lineWidth = 2;
      c.strokeRect(face.x * sx, face.y * sy, face.w * sx, face.h * sy);
    }
    c.restore();
  }
}

/** Small preview; label maps are colourised so the motifs are visible. */
function thumbnail(image, key) {
  const c = document.createElement('canvas');
  const w = 220, h = Math.round(w * image.height / image.width);
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  if (key === 'front' || key === 'mid') {           // checkerboard behind transparency
    for (let y = 0; y < h; y += 10) for (let x = 0; x < w; x += 10) {
      ctx.fillStyle = ((x + y) / 10) % 2 ? '#444' : '#666'; ctx.fillRect(x, y, 10, 10);
    }
  }
  if (key === 'edges') ctx.filter = 'invert(1)';
  ctx.drawImage(image, 0, 0, w, h);
  ctx.filter = 'none';
  if (key === 'labels') {
    const d = ctx.getImageData(0, 0, w, h);
    for (let i = 0; i < d.data.length; i += 4) {
      const v = d.data[i];
      if (!v) continue;
      const hue = (v * 67) % 360;
      const [r, g, b] = hsl(hue, 0.7, 0.55);
      d.data[i] = r; d.data[i + 1] = g; d.data[i + 2] = b;
    }
    ctx.putImageData(d, 0, 0);
  }
  return c;
}

function hsl(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [255 * f(0), 255 * f(8), 255 * f(4)];
}
