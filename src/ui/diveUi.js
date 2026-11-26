// Dive controls: "Enter 1656 ▶" (Enter/Space) when t ≥ 0.98, "Back to today"
// (Esc/Backspace) inside, the "Auto journey" button (J) and its captions.
import { addStrings, t, getLang, onLangChange } from './i18n.js';
import { trDative } from '../dive/diveMath.js';

addStrings({
  tr: {
    'dive.enter': '{y} gir ▶', 'dive.back': '◀ Bugüne dön', 'dive.auto': 'Otomatik yolculuk',
    'dive.inside': '{y} · başınızı ya da farenizi hareket ettirin',
    'dive.hint': 'Enter / Boşluk: içeri gir',
    'journey.skip': 'Boşluk: atla · Esc: iptal',
  },
  en: {
    'dive.enter': 'Enter {y} ▶', 'dive.back': '◀ Back to today', 'dive.auto': 'Auto journey',
    'dive.inside': '{y} · move your head or the mouse',
    'dive.hint': 'Enter / Space: step inside',
    'journey.skip': 'Space: skip · Esc: cancel',
  },
});

export class DiveUi extends EventTarget {
  constructor(root) {
    super();
    this.el = document.createElement('div');
    this.el.className = 'dive-ui';
    this.el.innerHTML = `
      <button class="dive-enter interactive" hidden></button>
      <button class="dive-back interactive" hidden></button>
      <button class="dive-auto pill interactive"></button>
      <div class="dive-caption" hidden><div class="cap-title"></div><div class="cap-desc"></div><div class="cap-keys"></div></div>
      <div class="dive-inside" hidden></div>`;
    root.appendChild(this.el);
    this.enterBtn = this.el.querySelector('.dive-enter');
    this.backBtn = this.el.querySelector('.dive-back');
    this.autoBtn = this.el.querySelector('.dive-auto');
    this.caption = this.el.querySelector('.dive-caption');
    this.insideEl = this.el.querySelector('.dive-inside');
    this.enterBtn.addEventListener('click', () => this._emit('enter'));
    this.backBtn.addEventListener('click', () => this._emit('back'));
    this.autoBtn.addEventListener('click', () => this._emit('auto'));
    this.year = '1656';
    this._relabel();
    onLangChange(() => this._relabel());
  }

  setYear(y) { this.year = String(y); this._relabel(); }

  _fmt(key) {
    const y = getLang() === 'tr' ? trDative(this.year) : this.year;
    return t(key).replace('{y}', key === 'dive.inside' ? this.year : y);
  }

  _relabel() {
    this.enterBtn.textContent = this._fmt('dive.enter');
    this.enterBtn.title = t('dive.hint');
    this.backBtn.textContent = t('dive.back');
    this.autoBtn.textContent = `${t('dive.auto')} (J)`;
    this.insideEl.textContent = this._fmt('dive.inside');
    this.caption.querySelector('.cap-keys').textContent = t('journey.skip');
  }

  /** Per frame: which controls are visible. */
  update({ focused, canEnter, inside, diving, journey }) {
    this.enterBtn.hidden = !(focused && canEnter && !diving && !journey);
    this.backBtn.hidden = !(diving);
    this.autoBtn.hidden = !(focused && !diving && !journey);
    this.insideEl.hidden = !inside;
    if (!journey) this.caption.hidden = true;
  }

  showCaption(title, desc) {
    this.caption.hidden = false;
    this.caption.querySelector('.cap-title').textContent = title;
    this.caption.querySelector('.cap-desc').textContent = desc;
    this.caption.classList.remove('pop'); void this.caption.offsetWidth; this.caption.classList.add('pop');
  }

  _emit(type) { this.dispatchEvent(new Event(type)); }
}
