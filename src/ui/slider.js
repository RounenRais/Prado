// Time slider (always-available fallback control) + stage label, plus mouse
// wheel and Q/E keys. Only active in focus mode (the caller toggles it).
import { addStrings, t, onLangChange } from './i18n.js';
import { STAGES, segmentAt } from '../timeline/transitions.js';

addStrings({
  tr: {
    'stage.today': 'Bugün', 'stage.restore': 'Orijinal renkler', 'stage.reverse': 'Tersine boyama',
    'stage.sketch': 'Alt çizim', 'stage.scene1656': '1656',
    'stage.today.d': 'Fotoğraflandığı hâliyle; CLAHE ile yüzey dokusu vurgulanmış',
    'stage.restore.d': 'Sararmış vernik kaldırılmış gibi — SİMÜLASYON, gerçek orijinal değildir',
    'stage.reverse.d': 'K-ortalamalar ile renkler azaldıkça tablo kendini "çözüyor"',
    'stage.sketch.d': 'Kenar haritasından hesaplanan alt çizim, çizgi çizgi beliriyor',
    'stage.scene1656.d': 'Figürler katmanlara ayrıldı — başınızı hareket ettirin',
    'slider.label': 'Zaman', 'slider.keys': 'Tekerlek · Q / E · Esc: çık', simulation: 'SİMÜLASYON',
  },
  en: {
    'stage.today': 'Today', 'stage.restore': 'Original colours', 'stage.reverse': 'Painting in reverse',
    'stage.sketch': 'Underdrawing', 'stage.scene1656': '1656',
    'stage.today.d': 'As photographed; surface texture emphasised with CLAHE',
    'stage.restore.d': 'As if the yellowed varnish were removed — SIMULATION, not the real original',
    'stage.reverse.d': 'K-means: as colours are reduced the painting "un-paints" itself',
    'stage.sketch.d': 'Underdrawing computed from the edge map, drawn stroke by stroke',
    'stage.scene1656.d': 'The figures separated into layers — move your head',
    'slider.label': 'Time', 'slider.keys': 'Wheel · Q / E · Esc: leave', simulation: 'SIMULATION',
  },
});

export class TimeSlider {
  /** @param root UI root, @param time TimeValue, @param isActive () => boolean */
  constructor(root, time, isActive) {
    this.time = time;
    this.isActive = isActive;
    this.el = document.createElement('div');
    this.el.className = 'timebar interactive';
    this.el.innerHTML = `
      <div class="stage-info"><span class="stage-name"></span><span class="badge sim"></span><span class="stage-desc"></span></div>
      <input type="range" min="0" max="1" step="0.001" value="0" aria-label="time" />
      <div class="ticks">${STAGES.map((s) => `<button data-t="${s.t}" data-stage="${s.id}"></button>`).join('')}</div>
      <div class="keys"></div>`;
    root.appendChild(this.el);
    this.range = this.el.querySelector('input');
    this.nameEl = this.el.querySelector('.stage-name');
    this.descEl = this.el.querySelector('.stage-desc');
    this.simEl = this.el.querySelector('.sim');
    this.range.addEventListener('input', () => time.set(parseFloat(this.range.value), 'slider'));
    this.el.querySelectorAll('.ticks button').forEach((b) => b.addEventListener('click', () => time.set(parseFloat(b.dataset.t), 'slider')));

    // Mouse wheel: scrolling "up/forward" travels back in time.
    window.addEventListener('wheel', (e) => {
      if (!isActive()) return;
      time.nudge(-e.deltaY * 0.0006, 'wheel');
    }, { passive: true });
    // Q / E: hold to move toward today / toward 1656.
    this.keyDir = 0;
    const keys = new Set();
    const upd = () => { this.keyDir = (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0); };
    window.addEventListener('keydown', (e) => { if (e.code === 'KeyQ' || e.code === 'KeyE') { keys.add(e.code); upd(); } });
    window.addEventListener('keyup', (e) => { keys.delete(e.code); upd(); });
    window.addEventListener('blur', () => { keys.clear(); upd(); });

    this._relabel();
    onLangChange(() => this._relabel());
  }

  /** The last stage is named after the focused artwork's year (1656, 1814, …). */
  setPeriod(label) { this.period = label; this._relabel(); }

  _name(id) { return id === 'scene1656' && this.period ? this.period : t(`stage.${id}`); }

  _relabel() {
    this.el.querySelectorAll('.ticks button').forEach((b) => { b.textContent = this._name(b.dataset.stage); });
    this.el.querySelector('.keys').textContent = t('slider.keys');
    this.simEl.textContent = t('simulation');
    this._lastStage = null;
    this.sync(this.time.value);
  }

  /** Per frame: apply held keys and reflect the current value in the UI. */
  update(dt) {
    if (this.keyDir && this.isActive()) this.time.nudge(this.keyDir * 0.35 * dt, 'keys');
    this.sync(this.time.value);
  }

  sync(v) {
    if (document.activeElement !== this.range) this.range.value = String(this.time.target);
    const { nearest } = segmentAt(v);
    if (nearest !== this._lastStage) {
      this._lastStage = nearest;
      const id = STAGES[nearest].id;
      this.nameEl.textContent = this._name(id);
      this.descEl.textContent = t(`stage.${id}.d`);
      this.simEl.hidden = id !== 'restore';
      this.el.querySelectorAll('.ticks button').forEach((b, i) => b.classList.toggle('on', i === nearest));
    }
  }
}
