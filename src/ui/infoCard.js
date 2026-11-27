// Info card for the active motif (bilingual), plus the reticle's dwell ring.
import { getLang, onLangChange, addStrings, t } from './i18n.js';

addStrings({
  tr: { 'card.close': 'Kapat', 'card.hint': 'Bilgi için bir figüre tıklayın' },
  en: { 'card.close': 'Close', 'card.hint': 'Click a figure for its story' },
});

export class InfoCard {
  constructor(root, motifs) {
    this.motifs = motifs;
    this.index = -1;
    this.el = document.createElement('article');
    this.el.className = 'info-card interactive';
    this.el.innerHTML = `<button class="close" aria-label="close">×</button><h2></h2><p></p>`;
    root.appendChild(this.el);
    this.el.querySelector('.close').addEventListener('click', () => { this.dismissed = this.index; this.show(-1); });
    this.reticle = root.querySelector('#reticle');
    onLangChange(() => this._render());
  }

  /** Switch to another artwork's motifs. */
  setMotifs(motifs) {
    this.motifs = motifs ?? [];
    this.index = -1; this.dismissed = undefined;
    this._render();
  }

  /** Show motif i (or hide with -1). A dismissed card stays closed until the reticle leaves it. */
  show(i) {
    if (i === this.dismissed) return;
    if (i !== this.dismissed) this.dismissed = undefined;
    if (i === this.index) return;
    this.index = i;
    this._render();
  }

  _render() {
    const m = this.motifs[this.index];
    this.el.classList.toggle('open', !!m);
    if (!m) return;
    const lang = getLang();
    this.el.querySelector('h2').textContent = m[`name_${lang}`];
    this.el.querySelector('p').textContent = m[`blurb_${lang}`];
    this.el.querySelector('.close').title = t('card.close');
  }

  /** Move the reticle (px) and set the dwell ring progress (0..1). */
  setReticle(x, y, progress, hovering) {
    if (!this.reticle) return;
    this.reticle.style.left = `${x}px`;
    this.reticle.style.top = `${y}px`;
    this.reticle.style.setProperty('--p', progress.toFixed(3));
    this.reticle.classList.toggle('hover', hovering);
  }
}
