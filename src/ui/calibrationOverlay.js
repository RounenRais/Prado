// Camera button + "stand neutral for 2 seconds" calibration overlay + toasts.
import { addStrings, t, onLangChange } from './i18n.js';

addStrings({
  tr: {
    'cam.button': 'Kafa takibi', 'cam.stop': 'Kamerayı kapat',
    'cam.loading': 'Kamera ve OpenCV başlatılıyor…',
    'cam.denied': 'Kamera izni verilmedi — fare, tekerlek ve kaydırıcı ile devam edebilirsiniz.',
    'cam.nocamera': 'Kamera bulunamadı — fare, tekerlek ve kaydırıcı ile devam edebilirsiniz.',
    'cam.error': 'Yüz izleyici hatası',
    'calib.title': 'Kalibrasyon', 'calib.text': '2 saniye boyunca ekrana bakarak nötr durun',
    'calib.noface': 'Yüz aranıyor…',
    'calib.done': 'Hazır! Öne eğilin → geçmişe · Geri çekilin → bugüne · C: yeniden kalibre',
  },
  en: {
    'cam.button': 'Head tracking', 'cam.stop': 'Stop camera',
    'cam.loading': 'Starting camera and OpenCV…',
    'cam.denied': 'Camera permission denied — mouse, wheel and slider still work.',
    'cam.nocamera': 'No camera found — mouse, wheel and slider still work.',
    'cam.error': 'Face tracker error',
    'calib.title': 'Calibration', 'calib.text': 'Look at the screen and stay neutral for 2 seconds',
    'calib.noface': 'Looking for a face…',
    'calib.done': 'Ready! Lean in → the past · Lean back → today · C: recalibrate',
  },
});

export class CalibrationOverlay {
  constructor(root, tracker, head) {
    this.tracker = tracker;
    this.head = head;

    this.btn = document.createElement('button');
    this.btn.className = 'pill cam-btn';
    this.btn.addEventListener('click', () => this.toggleCamera());
    root.querySelector('.topbar')?.insertBefore(this.btn, root.querySelector('#hud-toggle'));

    this.el = document.createElement('div');
    this.el.className = 'calib';
    this.el.innerHTML = `
      <svg viewBox="0 0 120 120" class="ring"><circle cx="60" cy="60" r="52" class="bg"/><circle cx="60" cy="60" r="52" class="fg"/></svg>
      <div class="calib-title"></div><div class="calib-text"></div>`;
    root.appendChild(this.el);
    this.fg = this.el.querySelector('.fg');
    this.circ = 2 * Math.PI * 52;
    this.fg.style.strokeDasharray = `${this.circ}`;

    this.toast = document.createElement('div');
    this.toast.className = 'toast';
    root.appendChild(this.toast);

    tracker.addEventListener('status', (e) => this._onStatus(e.detail));
    head.addEventListener('calibration', (e) => this._onProgress(e.detail));
    head.addEventListener('calibrated', () => {
      this.el.classList.remove('show');
      this.say('calib.done', 5000);
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyC' && tracker.state === 'running') { this.el.classList.add('show'); head.calibrate(); }
    });
    this._relabel();
    onLangChange(() => this._relabel());
  }

  _relabel() {
    this.btn.textContent = t(this.tracker.state === 'running' || this.tracker.state === 'loading' ? 'cam.stop' : 'cam.button');
    this.el.querySelector('.calib-title').textContent = t('calib.title');
    this.el.querySelector('.calib-text').textContent = t(this._noFace ? 'calib.noface' : 'calib.text');
  }

  async toggleCamera() {
    if (this.tracker.state === 'running' || this.tracker.state === 'loading') { this.tracker.stop(); return; }
    await this.tracker.start();
  }

  _onStatus({ state, message }) {
    this.btn.classList.toggle('on', state === 'running');
    this._relabel();
    if (state === 'loading') this.say('cam.loading', 0);
    else if (state === 'running') { this.hideToast(); this.el.classList.add('show'); this.head.calibrate(); }
    else if (state === 'denied' || state === 'nocamera') this.say(`cam.${state}`, 6000);
    else if (state === 'error') this.say('cam.error', 6000, message);
    else if (state === 'idle') this.el.classList.remove('show');
  }

  _onProgress({ progress, face }) {
    this._noFace = face === false;
    this.el.querySelector('.calib-text').textContent = t(this._noFace ? 'calib.noface' : 'calib.text');
    this.fg.style.strokeDashoffset = `${this.circ * (1 - progress)}`;
  }

  say(key, ms, extra = '') {
    this.toast.textContent = t(key) + (extra ? ` (${extra})` : '');
    this.toast.classList.add('show');
    clearTimeout(this._tt);
    if (ms) this._tt = setTimeout(() => this.hideToast(), ms);
  }

  hideToast() { this.toast.classList.remove('show'); }
}
