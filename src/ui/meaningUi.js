// Small panel for the interactive "meaning" experience inside a painting:
// a title, ONE line of instruction (the meaning is shown, not told), optional
// mode buttons and an optional little chart canvas.
import { getLang, onLangChange } from './i18n.js';

export class MeaningUi {
  constructor(root) {
    this.el = document.createElement('div');
    this.el.className = 'meaning-ui interactive';
    this.el.hidden = true;
    this.el.innerHTML = `<div class="m-title"></div><div class="m-hint"></div><div class="m-buttons"></div><canvas class="m-chart" width="360" height="120" hidden></canvas><div class="m-reveal"></div>`;
    root.appendChild(this.el);
    this.titleEl = this.el.querySelector('.m-title');
    this.hintEl = this.el.querySelector('.m-hint');
    this.btnEl = this.el.querySelector('.m-buttons');
    this.chart = this.el.querySelector('.m-chart');
    this.revealEl = this.el.querySelector('.m-reveal');
    this.spec = null;
    onLangChange(() => this._render());
  }

  /** spec: {title: {tr, en}, hint: {tr, en}, buttons: [{id, label: {tr, en}}], chart: bool} */
  show(spec, onButton) {
    this.spec = spec; this.onButton = onButton; this.revealed = null; this.active = null;
    this.el.hidden = false;
    this.chart.hidden = !spec.chart;
    this._render();
  }

  hide() { this.el.hidden = true; this.spec = null; }

  /** A one-line reveal that appears once the user has discovered something. */
  reveal(text) { this.revealed = text; this._render(); }

  setActive(id) { this.active = id; this.btnEl.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.id === id)); }

  _render() {
    const s = this.spec;
    if (!s) return;
    const L = (o) => (o ? o[getLang()] ?? o.en : '');
    this.titleEl.textContent = L(s.title);
    this.hintEl.textContent = L(s.hint);
    this.revealEl.textContent = L(this.revealed);
    this.revealEl.hidden = !this.revealed;
    this.btnEl.innerHTML = '';
    for (const b of s.buttons ?? []) {
      const el = document.createElement('button');
      el.className = 'pill';
      el.dataset.id = b.id;
      el.textContent = L(b.label);
      el.classList.toggle('on', b.id === this.active);
      el.addEventListener('click', (e) => { e.stopPropagation(); this.onButton?.(b.id); });
      this.btnEl.appendChild(el);
    }
  }
}
