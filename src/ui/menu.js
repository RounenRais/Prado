// The title screen / main menu. While the museum loads it is the loading
// screen (a hairline fills under the title); once ready the room shows
// through on the right and the menu offers: begin the visit, the catalogue
// of works (grouped by room; a click walks you there), a few words about
// the project, and the language. Opened again from the name in the top-left.
import { HALL } from '../gallery/room.js';
import { addStrings, t, getLang, setLang, onLangChange, applyI18n } from './i18n.js';

addStrings({
  tr: {
    'menu.over': 'Sanal bir sergi',
    'menu.lede': 'Dört oda, on üç eser. Bir tabloya yaklaşın ve zamanda geriye gidin; bir heykelin çevresinde dolaşın, hikâyesini dinleyin.',
    'menu.start': 'Ziyarete başla', 'menu.resume': 'Ziyarete dön',
    'menu.works': 'Eserler', 'menu.about': 'Hakkında', 'menu.lang': 'English',
    'menu.back': 'Geri',
    'menu.foot': 'Klasik görüntü işleme · OpenCV.js · three.js',
    'room.hall': 'Büyük Salon', 'room.alcove': 'Kara Resimler', 'room.court': 'Heykel Avlusu', 'room.prisoners': 'Tutsaklar',
    'about.1': 'Bu sergi bir görüntü işleme dersi için yapıldı. Tabloların içindeki “zaman yolculuğu” klasik yöntemlerle hesaplanıyor: CLAHE, Lab renk uzayı, yapı tensörüyle fırça darbeleri, kenar haritası ve GrabCut ile katmanlara ayırma. Ağır adımlar OpenCV ile önceden, geri kalanı tarayıcıda OpenCV.js ile yapılıyor.',
    'about.2': 'Tablo görüntüleri Museo del Prado’nun kamu malı reprodüksiyonları; heykeller SMK (Kopenhag) ve Smithsonian’ın açık erişimli 3B taramaları. Restorasyon aşaması bir simülasyondur, eserin gerçek ilk hâli değildir.',
    'about.3': 'Ayrıntılı kaynaklar ve lisanslar: assets/CREDITS.md',
  },
  en: {
    'menu.over': 'A virtual exhibition',
    'menu.lede': 'Four rooms, thirteen works. Step up to a painting and travel back in time; walk around a sculpture and hear its story.',
    'menu.start': 'Begin the visit', 'menu.resume': 'Return to the visit',
    'menu.works': 'The works', 'menu.about': 'About', 'menu.lang': 'Türkçe',
    'menu.back': 'Back',
    'menu.foot': 'Classical image processing · OpenCV.js · three.js',
    'room.hall': 'The Long Gallery', 'room.alcove': 'The Black Paintings', 'room.court': 'Sculpture Court', 'room.prisoners': 'The Prisoners',
    'about.1': 'This exhibition was made for an image-processing course. The “time travel” inside the paintings is computed with classical methods: CLAHE, the Lab colour space, structure-tensor brush strokes, an edge map and GrabCut layer separation. The heavy steps are precomputed with OpenCV, the rest runs in the browser with OpenCV.js.',
    'about.2': 'The paintings are the Museo del Prado’s public-domain reproductions; the sculptures are open-access 3D scans from SMK (Copenhagen) and the Smithsonian. The restoration stage is a simulation, not the work’s real original state.',
    'about.3': 'Full sources and licences: assets/CREDITS.md',
  },
});

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV'];
export const roman = (n) => ROMAN[n - 1] ?? String(n);

export class Menu {
  constructor(root) {
    this.el = document.createElement('div');
    this.el.className = 'menu interactive loading open';
    this.el.innerHTML = `
      <div class="m-veil"></div>
      <section class="m-col">
        <div class="m-over" data-i18n="menu.over"></div>
        <h1 class="m-title" data-i18n="title"></h1>
        <p class="m-lede" data-i18n="menu.lede"></p>
        <div class="m-load"><div class="m-line"><i></i></div><div class="m-step loader-step" data-i18n="loading"></div></div>
        <nav class="m-items">
          <button data-act="start"></button>
          <button data-act="works" data-i18n="menu.works"></button>
          <button data-act="about" data-i18n="menu.about"></button>
          <button data-act="lang" data-i18n="menu.lang"></button>
        </nav>
        <div class="m-foot" data-i18n="menu.foot"></div>
      </section>
      <section class="m-page" data-page="works"><button class="m-back" data-act="home" data-i18n="menu.back"></button><div class="m-cat"></div></section>
      <section class="m-page" data-page="about"><button class="m-back" data-act="home" data-i18n="menu.back"></button>
        <div class="m-prose"><p data-i18n="about.1"></p><p data-i18n="about.2"></p><p class="m-small" data-i18n="about.3"></p></div></section>`;
    root.appendChild(this.el);
    applyI18n(this.el);
    this.fill = this.el.querySelector('.m-line i');
    this.step = this.el.querySelector('.m-step');
    this.startBtn = this.el.querySelector('[data-act="start"]');
    this.started = false;
    this.artworks = [];
    this.handlers = { start: () => {}, pick: () => {} };
    this.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || (this.el.classList.contains('loading') && b.dataset.act !== 'lang')) return;
      const act = b.dataset.act;
      if (act === 'start') this.close();
      else if (act === 'lang') setLang(getLang() === 'tr' ? 'en' : 'tr');
      else if (act === 'home') this.page(null);
      else if (act === 'works' || act === 'about') this.page(act);
      else if (act === 'go') { const a = this.artworks[+b.dataset.i]; this.close(); this.handlers.pick(a); }
    });
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen || !this.started || e.code !== 'Escape') return;
      e.stopImmediatePropagation();
      if (this.current) this.page(null); else this.close();
    }, true);
    this._label();
    onLangChange(() => { this._label(); this._catalogue(); });
  }

  get isOpen() { return this.el.classList.contains('open'); }

  progress(p, key) {
    this.fill.style.width = `${Math.round(p * 100)}%`;
    if (key) { this.step.dataset.i18n = key; this.step.textContent = t(key); }
  }

  /** Loading finished: the room shows through and the menu becomes usable. */
  ready(artworks, { onStart, onPick }) {
    this.artworks = artworks;
    Object.assign(this.handlers, { start: onStart, pick: onPick });
    this._catalogue();
    this.el.classList.remove('loading');
  }

  open() {
    this.page(null);
    this.el.classList.add('open');
    document.body.classList.add('menu-open');
    document.exitPointerLock?.();
  }

  close() {
    if (!this.isOpen) return;
    this.el.classList.remove('open');
    document.body.classList.remove('menu-open');
    const first = !this.started;
    this.started = true;
    this._label();
    this.handlers.start(first);
  }

  page(name) {
    this.current = name;
    this.el.dataset.page = name ?? '';
  }

  _label() {
    this.startBtn.textContent = t(this.started ? 'menu.resume' : 'menu.start');
  }

  _catalogue() {
    if (!this.artworks.length) return;
    const lang = getLang();
    const groups = new Map(HALL.rooms.map((r) => [r.id, []]));
    this.artworks.forEach((a, i) => {
      const p = a.center.clone().addScaledVector(a.normal, 0.5);
      const r = HALL.rooms.find((q) => p.x > q.x0 && p.x < q.x1 && p.z > q.z0 && p.z < q.z1);
      groups.get(r?.id ?? 'hall').push({ a, i });
    });
    const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    this.el.querySelector('.m-cat').innerHTML = [...groups].filter(([, l]) => l.length).map(([id, list]) => `
      <div class="m-room"><h2>${esc(t(`room.${id}`))}</h2><ol>${list.map(({ a, i }) => `
        <li><button data-act="go" data-i="${i}"><span class="n">${roman(i + 1)}</span>
          <span class="w"><em>${esc(a.def.title[lang] ?? a.def.title.en)}</em><span class="by">${esc(a.def.artist)}, ${esc(a.def.date)}</span></span></button></li>`).join('')}
      </ol></div>`).join('');
  }
}
