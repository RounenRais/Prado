// Floor plan (bottom-left): the hall outline, numbered artworks and the
// visitor's position/heading. Click a number or press 1–4 to teleport.
import { HALL } from '../gallery/room.js';
import { addStrings, t, onLangChange, getLang } from './i18n.js';

addStrings({
  tr: { 'map.title': 'Kat planı', 'map.hint': '1–4: esere git' },
  en: { 'map.title': 'Floor plan', 'map.hint': '1–4: go to artwork' },
});

const S = 7; // px per metre

export class Minimap {
  /** @param onPick (artwork) => void */
  constructor(root, artworks, onPick) {
    this.artworks = artworks;
    const xs = HALL.rooms.flatMap((r) => [r.x0, r.x1]), zs = HALL.rooms.flatMap((r) => [r.z0, r.z1]);
    this.x0 = Math.min(...xs) - 0.6; this.z0 = Math.min(...zs) - 0.6;
    const w = (Math.max(...xs) + 0.6 - this.x0) * S, h = (Math.max(...zs) + 0.6 - this.z0) * S;
    const P = (x, z) => `${((x - this.x0) * S).toFixed(1)},${((z - this.z0) * S).toFixed(1)}`;
    const rooms = HALL.rooms.map((r) => `<polygon class="room" points="${P(r.x0, r.z0)} ${P(r.x1, r.z0)} ${P(r.x1, r.z1)} ${P(r.x0, r.z1)}"/>`).join('');
    const arts = artworks.map((a, i) => {
      const c = a.center, n = a.normal;
      const half = a.width / 2, rx = n.z, rz = -n.x; // canvas right
      const line = `<line class="art" x1="${(c.x - rx * half - this.x0) * S}" y1="${(c.z - rz * half - this.z0) * S}" x2="${(c.x + rx * half - this.x0) * S}" y2="${(c.z + rz * half - this.z0) * S}"/>`;
      const bx = (c.x + n.x * 1.1 - this.x0) * S, bz = (c.z + n.z * 1.1 - this.z0) * S;
      return `${line}<g class="num" data-i="${i}" transform="translate(${bx},${bz})"><circle r="8"/><text dy="3.5">${i + 1}</text><title></title></g>`;
    }).join('');
    this.el = document.createElement('nav');
    this.el.className = 'minimap interactive';
    this.el.innerHTML = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-label="floor plan">${rooms}${arts}
      <g class="me"><path d="M0,-7 L5,5 L0,2.5 L-5,5 Z"/></g></svg><div class="map-hint"></div>`;
    root.appendChild(this.el);
    this.me = this.el.querySelector('.me');
    this.el.querySelectorAll('.num').forEach((g) => g.addEventListener('click', () => onPick(artworks[+g.dataset.i])));
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      const m = /^Digit([1-9])$/.exec(e.code);
      if (m && artworks[+m[1] - 1]) onPick(artworks[+m[1] - 1]);
    });
    this._relabel();
    onLangChange(() => this._relabel());
  }

  _relabel() {
    const lang = getLang();
    this.el.querySelectorAll('.num title').forEach((el, i) => { el.textContent = this.artworks[i].def.title[lang]; });
    this.el.querySelector('.map-hint').textContent = t('map.hint');
    this.el.setAttribute('aria-label', t('map.title'));
  }

  /** Per frame: visitor position (metres) and yaw (radians, 0 = looking toward -z). */
  update(x, z, yaw, activeIndex = -1) {
    const px = (x - this.x0) * S, pz = (z - this.z0) * S;
    this.me.setAttribute('transform', `translate(${px.toFixed(1)},${pz.toFixed(1)}) rotate(${(-yaw * 180 / Math.PI).toFixed(1)})`);
    if (activeIndex !== this._active) {
      this._active = activeIndex;
      this.el.querySelectorAll('.num').forEach((g, i) => g.classList.toggle('on', i === activeIndex));
    }
  }
}
