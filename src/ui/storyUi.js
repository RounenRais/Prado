// Cinematic presentation of the story inside a painting: letterbox bars and
// a caption (kicker · title · one line) in the lower bar, with beat dots.
import { getLang, onLangChange } from './i18n.js';

export class StoryUi {
  constructor(root) {
    this.el = document.createElement('div');
    this.el.className = 'story-ui';
    this.el.innerHTML = `
      <div class="lb lb-top"></div><div class="lb lb-bottom"></div>
      <div class="story-cap"><div class="s-kicker"></div><div class="s-title"></div><div class="s-line"></div></div>
      <div class="story-dots"></div>
      <div class="story-keys"></div>`;
    root.appendChild(this.el);
    this.cap = this.el.querySelector('.story-cap');
    this.dots = this.el.querySelector('.story-dots');
    this.keys = this.el.querySelector('.story-keys');
    this.beat = null;
    onLangChange(() => this._render());
  }

  /** @param keys optional key-hint text (default: the painting story's) */
  open(n, keys = null) {
    this.keyText = keys;
    this.el.classList.add('on');
    this.dots.innerHTML = Array.from({ length: n }, () => '<i></i>').join('');
    this._render();
  }

  close() { this.el.classList.remove('on'); this.cap.classList.remove('show'); this.beat = null; }

  /** Show a beat's caption (crossfade). `fill` replaces {placeholders}. */
  show(i, beat, fill) {
    this.beat = beat; this.fill = fill; this.index = i;
    this.cap.classList.remove('show');
    clearTimeout(this._t);
    this._t = setTimeout(() => { this._render(); this.cap.classList.add('show'); }, 450);
    this.dots.querySelectorAll('i').forEach((d, k) => d.classList.toggle('on', k === i));
  }

  _render() {
    const lang = getLang();
    this.keys.textContent = this.keyText ?? (lang === 'tr' ? '→ sonraki · ← önceki · Esc bugüne dön' : '→ next · ← previous · Esc back to today');
    const b = this.beat;
    if (!b) return;
    const L = (o) => (this.fill ? this.fill(o?.[lang] ?? o?.en ?? '') : (o?.[lang] ?? ''));
    this.cap.querySelector('.s-kicker').textContent = L(b.kicker);
    this.cap.querySelector('.s-title').textContent = L(b.title);
    this.cap.querySelector('.s-line').textContent = L(b.line);
  }
}
