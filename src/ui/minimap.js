// Floor plan (bottom-left): the hall outline, numbered artworks and the
// visitor's position/heading, drawn like an architect's plan. Click a
// numeral to walk to that work.
import { HALL } from '../gallery/room.js';
import { addStrings, t, onLangChange, getLang } from './i18n.js';
import { roman } from './menu.js';

addStrings({
  tr: { 'map.title': 'Kat planı' },
  en: { 'map.title': 'Floor plan' },
});

const S = 7.5; // px per metre

export class Minimap {
  /** @param onPick (artwork) => void */
  constructor(root, artworks, onPick) {
    this.artworks = artworks;
    const xs = HALL.rooms.flatMap((r) => [r.x0, r.x1]), zs = HALL.rooms.flatMap((r) => [r.z0, r.z1]);
    this.x0 = Math.min(...xs) - 0.6; this.z0 = Math.min(...zs) - 0.6;
    const w = (Math.max(...xs) + 0.6 - this.x0) * S, h = (Math.max(...zs) + 0.6 - this.z0) * S;
    const P = (x, z) => `${((x - this.x0) * S).toFixed(1)},${((z - this.z0) * S).toFixed(1)}`;
    const rooms = HALL.rooms.map((r) => `<polygon class="room" points="${P(r.x0, r.z0)} ${P(r.x1, r.z0)} ${P(r.x1, r.z1)} ${P(r.x0, r.z1)}"/>`).join('');
    // doorways: cut out of the wall lines with a mask
    const doors = (HALL.doors ?? []).map((d) => (d.axis === 'z'
      ? `<line class="door" x1="${(d.from - this.x0) * S + 2}" y1="${(d.at - this.z0) * S}" x2="${(d.to - this.x0) * S - 2}" y2="${(d.at - this.z0) * S}"/>`
      : `<line class="door" x1="${(d.at - this.x0) * S}" y1="${(d.from - this.z0) * S + 2}" x2="${(d.at - this.x0) * S}" y2="${(d.to - this.z0) * S - 2}"/>`)).join('');
    const X = (x) => (x - this.x0) * S, Z = (z) => (z - this.z0) * S;
    // a painting is a stroke on its wall; a sculpture is its numeral, in italics
    const marks = artworks.map((a) => {
      const n = a.normal;
      if (a.kind === 'sculpture') {
        const g = a.group.position;
        return { mark: '', x: X(g.x), z: Z(g.z), statue: true };   // the numeral stands where the statue does
      }
      const c = a.center, half = a.width / 2, rx = n.z, rz = -n.x; // canvas right
      return { mark: `<line class="art" x1="${X(c.x - rx * half)}" y1="${Z(c.z - rz * half)}" x2="${X(c.x + rx * half)}" y2="${Z(c.z + rz * half)}"/>`, x: X(c.x + n.x * 1.3), z: Z(c.z + n.z * 1.3) };
    });
    // keep the numerals from sitting on each other (a few relaxation passes)
    for (let it = 0; it < 30; it++) {
      for (let i = 0; i < marks.length; i++) for (let j = i + 1; j < marks.length; j++) {
        const a = marks[i], b = marks[j];
        let dx = b.x - a.x, dz = b.z - a.z;
        const d = Math.hypot(dx, dz), need = 17;
        if (d >= need) continue;
        if (d < 1e-3) { dx = 1; dz = 0; } else { dx /= d; dz /= d; }
        const push = (need - d) / 2;
        a.x -= dx * push; a.z -= dz * push; b.x += dx * push; b.z += dz * push;
      }
    }
    const arts = marks.map((m, i) => `${m.mark}<g class="num${m.statue ? ' statue' : ''}" data-i="${i}" transform="translate(${m.x.toFixed(1)},${m.z.toFixed(1)})"><rect x="-9" y="-8" width="18" height="16"/><text dy="3.5">${roman(i + 1)}</text><title></title></g>`).join('');
    this.el = document.createElement('nav');
    this.el.className = 'minimap interactive';
    this.el.innerHTML = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-label="floor plan"><defs><mask id="map-doors" maskUnits="userSpaceOnUse"><rect width="${w}" height="${h}" fill="#fff"/>${doors}</mask></defs><g mask="url(#map-doors)">${rooms}</g>${arts}
      <g class="me"><path d="M0,-6 L4,4 L0,2 L-4,4 Z"/></g></svg>`;
    root.appendChild(this.el);
    this.me = this.el.querySelector('.me');
    this.el.querySelectorAll('.num').forEach((g) => g.addEventListener('click', () => onPick(artworks[+g.dataset.i])));
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || document.body.classList.contains('menu-open')) return;
      const m = /^Digit([1-9])$/.exec(e.code);
      if (m && artworks[+m[1] - 1]) onPick(artworks[+m[1] - 1]);
    });
    this._relabel();
    onLangChange(() => this._relabel());
  }

  _relabel() {
    const lang = getLang();
    this.el.querySelectorAll('.num title').forEach((el, i) => { el.textContent = this.artworks[i].def.title[lang]; });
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
