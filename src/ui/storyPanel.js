// The story panel: opened from an (i) hotspot, it slides in from the left with
// the work's label data, a short story composed from the artwork's own data
// (motifs.json story beats + motif blurbs), a strip of zoomed details cut from
// the real painting, a small "how it was painted" loop (precomputed stroke
// renderings, classical image processing) and a button that takes you to it.
// Sculptures get their catalogue data, the tour's beats and a "start the tour"
// button. Nothing here is invented: every sentence comes from the JSON files.
import { addStrings, t, getLang, onLangChange } from './i18n.js';
import { artworkUrl } from '../gallery/registry.js';

addStrings({
  tr: {
    'sp.close': 'Paneli kapat', 'sp.painting': 'Tablo', 'sp.sculpture': 'Heykel',
    'sp.date': 'Tarih', 'sp.medium': 'Teknik', 'sp.size': 'Boyut', 'sp.inv': 'Envanter', 'sp.where': 'Koleksiyon',
    'sp.material': 'Malzeme', 'sp.height': 'Yükseklik',
    'sp.verify': 'doğrulanacak', 'sp.verify.t': 'Bu bilgi henüz müze kaydıyla karşılaştırılmadı',
    'sp.story': 'Hikâye', 'sp.details': 'Ayrıntılar', 'sp.details.hint': 'Bir ayrıntıya tıklayın: esere gidersiniz',
    'sp.paint': 'Nasıl boyandı', 'sp.paint.cap': 'Fırça darbeleriyle yeniden boyama (klasik görüntü işleme)',
    'sp.paint.alt': 'Tablonun kaba fırça darbelerinden özgün hâline doğru yeniden çizilişi',
    'sp.tour': 'Turun durakları', 'sp.source': 'Kaynak ve lisans',
    'sp.go': 'Esere git', 'sp.start': 'Turu başlat',
    'sp.detail.of': 'Ayrıntı: {name}', 'sp.beats': '{n} durak',
  },
  en: {
    'sp.close': 'Close panel', 'sp.painting': 'Painting', 'sp.sculpture': 'Sculpture',
    'sp.date': 'Date', 'sp.medium': 'Technique', 'sp.size': 'Size', 'sp.inv': 'Inventory', 'sp.where': 'Collection',
    'sp.material': 'Material', 'sp.height': 'Height',
    'sp.verify': 'to verify', 'sp.verify.t': 'This detail has not yet been checked against the museum record',
    'sp.story': 'Story', 'sp.details': 'Details', 'sp.details.hint': 'Click a detail to go to the work',
    'sp.paint': 'How it was painted', 'sp.paint.cap': 'Repainting with brush strokes (classical image processing)',
    'sp.paint.alt': 'The painting redrawn from coarse brush strokes to the original',
    'sp.tour': 'Stops of the tour', 'sp.source': 'Source and licence',
    'sp.go': 'Go to the painting', 'sp.start': 'Start the tour',
    'sp.detail.of': 'Detail: {name}', 'sp.beats': '{n} stops',
  },
});

const STROKES = ['strokes_4', 'strokes_8', 'strokes_16', 'strokes_64'];
const HOLD = 1.5, FADE = 0.9;                       // seconds per step of the repainting loop
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const firstSentence = (s) => (String(s).match(/^.*?[.!?…](?=\s|$)/)?.[0] ?? String(s)).trim();
const smooth = (x) => x * x * (3 - 2 * x);

const docCache = new Map();
/** motifs.json of an artwork (story beats + motifs), cached; null on failure. */
function loadDoc(a) {
  if (!docCache.has(a.id)) {
    docCache.set(a.id, fetch(artworkUrl(a.id, 'motifs.json')).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  }
  return docCache.get(a.id);
}

const strokeCache = new Map();
/** The four stroke renderings as images, or null while any of them is missing (retried on the next opening). */
function loadStrokes(a) {
  if (strokeCache.has(a.id)) return Promise.resolve(strokeCache.get(a.id));
  const one = (name) => new Promise((resolve) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);               // also fires when a dev server answers a missing file with HTML
    im.src = artworkUrl(a.id, `derived/${name}.jpg`);
  });
  return Promise.all(STROKES.map(one)).then((ims) => {
    const ok = ims.every((im) => im && im.naturalWidth > 0);
    if (ok) strokeCache.set(a.id, ims);
    return ok ? ims : null;
  });
}

/** Bounding box (normalised image coords) of a motif polygon. */
function bboxOf(m) {
  const xs = m.polygon.map((p) => p[0]), ys = m.polygon.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return { x0, x1, y0, y1, area: (x1 - x0) * (y1 - y0) };
}

/** Source rectangle (pixels) for a 4:3 detail crop centred on the motif, with some air around it. */
function cropRect(bb, W, H) {
  const bw = (bb.x1 - bb.x0) * W, bh = (bb.y1 - bb.y0) * H;
  let w = Math.max(bw * 1.35, W * 0.14), h = w * 0.75;
  if (h < bh * 1.3) { h = bh * 1.3; w = h / 0.75; }
  if (w > W) { w = W; h = w * 0.75; }
  if (h > H) { h = H; w = h / 0.75; }
  const cx = ((bb.x0 + bb.x1) / 2) * W, cy = ((bb.y0 + bb.y1) / 2) * H;
  return { sx: Math.min(Math.max(0, cx - w / 2), W - w), sy: Math.min(Math.max(0, cy - h / 2), H - h), sw: w, sh: h };
}

export class StoryPanel {
  /** @param ctx { goTo: (artwork) => void, menu } */
  constructor(root, ctx) {
    this.ctx = ctx;
    this.art = null;
    this.doc = null;
    this._raf = 0;
    this.el = document.createElement('aside');
    this.el.className = 'story-panel interactive';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'false');
    this.el.tabIndex = -1;
    this.el.setAttribute('aria-hidden', 'true');
    this.el.inert = true;
    root.appendChild(this.el);
    this.el.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = e.target.closest('[data-act]');
      if (!b) return;
      if (b.dataset.act === 'close') this.close();
      else if (b.dataset.act === 'go') this._go();
    });
    this.el.addEventListener('dblclick', (e) => e.stopPropagation());
    // Esc closes the panel first (before the menu / focus handlers see it)
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen || e.code !== 'Escape') return;
      e.stopImmediatePropagation(); e.preventDefault();
      this.close();
    }, true);
    onLangChange(() => { if (this.isOpen) this._render(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this._stopLoop(); else if (this.isOpen) this._startLoop(); });
  }

  get isOpen() { return this.el.classList.contains('open'); }

  open(art) {
    if (this.isOpen && this.art === art) { this.close(); return; }       // the icon is a toggle
    this._opener = document.activeElement;
    this.art = art;
    this.doc = null;
    document.exitPointerLock?.();
    this.el.classList.add('open');
    this.el.setAttribute('aria-hidden', 'false');
    this.el.inert = false;
    document.body.classList.add('panel-open');
    this._render();
    if (art.kind !== 'sculpture') {
      loadDoc(art).then((doc) => { if (this.art === art && this.isOpen) { this.doc = doc; this._render(true); } });
    }
    this.el.focus({ preventScroll: true });          // next Tab lands on the close button
  }

  close() {
    if (!this.isOpen) return;
    this._stopLoop();
    this._paint = null;
    this.el.classList.remove('open');
    this.el.setAttribute('aria-hidden', 'true');
    this.el.inert = true;
    document.body.classList.remove('panel-open');
    const back = this._opener;
    this.art = null;
    if (back?.classList?.contains('hotspot') && !back.hidden) back.focus({ preventScroll: true });
    else document.activeElement?.blur?.();
  }

  _go() {
    const a = this.art;
    this.close();
    if (a) this.ctx.goTo(a);
  }

  // --- content ---------------------------------------------------------------
  _render(keepScroll = false) {
    const a = this.art;
    if (!a) return;
    const lang = getLang();
    const d = a.def, sc = a.kind === 'sculpture';
    const prev = keepScroll ? this.el.querySelector('.sp-body')?.scrollTop ?? 0 : 0;
    const verify = new Set(d.verify ?? []);
    const flag = (field) => (verify.has(field) ? ` <span class="sp-verify" title="${esc(t('sp.verify.t'))}">${esc(t('sp.verify'))}</span>` : '');
    const num = (v) => String(v).replace('.', lang === 'tr' ? ',' : '.');
    const title = a.title(lang);
    const orig = sc ? d.title.orig : d.title.es;
    const rows = sc ? [
      ['sp.date', esc(d.date), 'date'],
      ['sp.material', esc(d.medium[lang] ?? d.medium.en), 'medium'],
      ['sp.height', `${num(d.height_cm)} cm`, 'height_cm'],
      ['sp.where', esc(d.collection), 'collection'],
    ] : [
      ['sp.date', esc(d.date), 'date'],
      ['sp.medium', esc(d.medium[lang] ?? d.medium.en), 'medium'],
      ['sp.size', `${num(d.size_cm.h)} × ${num(d.size_cm.w)} cm`, 'size_cm'],
      ['sp.inv', `Museo Nacional del Prado, ${esc(d.inventory)}`, 'inventory'],
    ];
    const facts = rows.map(([k, v, f]) => `<div><dt>${esc(t(k))}</dt><dd>${v}${flag(f)}</dd></div>`).join('');

    let body = '';
    if (sc) {
      const beats = (d.tour ?? []).map((b, i) => `
        <li><span class="n">${i + 1}</span><div><div class="k">${esc(b.kicker?.[lang] ?? '')}</div>
        <b>${esc(b.title?.[lang] ?? '')}</b><p>${esc(b.line?.[lang] ?? '')}</p></div></li>`).join('');
      body = `
        <section><h3>${esc(t('sp.tour'))} <span class="cnt">${esc(t('sp.beats').replace('{n}', (d.tour ?? []).length))}</span></h3><ol class="sp-beats">${beats}</ol></section>
        <section class="sp-src"><h3>${esc(t('sp.source'))}</h3><p>${esc(d.source?.scan ?? '')}</p><p>${esc(d.source?.license ?? '')}</p></section>`;
    } else {
      const beats = (this.doc?.story ?? []).filter((b) => {
        const s = `${b.title?.[lang]} ${b.line?.[lang]}`;
        return b.title && b.line && !s.includes('{') && !/Museo Nacional del Prado/.test(b.line[lang] ?? '');
      }).slice(0, 4);
      const story = beats.map((b, i) => `<p${i === 0 ? ' class="lede"' : ''}><b>${esc(b.title[lang])}</b> ${esc(b.line[lang])}</p>`).join('');
      body = `
        ${story ? `<section><h3>${esc(t('sp.story'))}</h3>${story}</section>` : ''}
        <section class="sp-details" hidden><h3>${esc(t('sp.details'))}</h3><div class="sp-strip" tabindex="0" role="list"></div><div class="sp-hint">${esc(t('sp.details.hint'))}</div></section>
        <section class="sp-paint" hidden><h3>${esc(t('sp.paint'))}</h3>
          <canvas class="sp-canvas" role="img" aria-label="${esc(t('sp.paint.alt'))}"></canvas>
          <div class="sp-bar"><i></i></div><p class="sp-cap">${esc(t('sp.paint.cap'))}</p></section>`;
    }

    this.el.setAttribute('aria-label', title);
    this.el.lang = lang;                        // so uppercase labels follow the language (tr: i → İ)
    this.el.innerHTML = `
      <header class="sp-head">
        <div class="sp-kind">${esc(t(sc ? 'sp.sculpture' : 'sp.painting'))}</div>
        <button class="sp-close" data-act="close" aria-label="${esc(t('sp.close'))}" title="${esc(t('sp.close'))}"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="1.5" fill="none"/></svg></button>
      </header>
      <div class="sp-body">
        <h2>${esc(title)}</h2>
        ${orig && orig !== title ? `<div class="sp-orig">${esc(orig)}</div>` : ''}
        <div class="sp-artist">${esc(d.artist)}${d.artist_life ? ` <span>(${esc(d.artist_life)})</span>` : ''}</div>
        <dl class="sp-facts">${facts}</dl>
        ${body}
      </div>
      <footer class="sp-foot"><button class="sp-go" data-act="go">${esc(t(sc ? 'sp.start' : 'sp.go'))}<span aria-hidden="true">→</span></button></footer>`;
    if (prev) this.el.querySelector('.sp-body').scrollTop = prev;
    if (!sc) { this._fillDetails(a, lang); this._setupPaint(a); }
  }

  /** Zoomed crops of the real painting, centred on its motifs. */
  _fillDetails(a, lang) {
    const img = a.texture?.image;
    const sec = this.el.querySelector('.sp-details');
    const motifs = (this.doc?.motifs ?? []).filter((m) => m.polygon?.length > 2);
    if (!img || !sec || !motifs.length) return;
    const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
    // figures of a pleasant size (not the whole sky, not a sliver), left to right
    const score = ({ bb }) => {
      const bw = bb.x1 - bb.x0, bh = bb.y1 - bb.y0;
      return Math.abs(Math.log(bb.area / 0.07)) + 0.3 * Math.log(Math.max(bw / bh, bh / bw));
    };
    const all = motifs.map((m) => ({ m, bb: bboxOf(m) }));
    let pool = all.filter((x) => x.bb.area >= 0.004 && x.bb.area < 0.45 && Math.max(x.bb.x1 - x.bb.x0, x.bb.y1 - x.bb.y0) / Math.min(x.bb.x1 - x.bb.x0, x.bb.y1 - x.bb.y0) < 3.2);
    if (pool.length < 2) pool = all.filter((x) => x.bb.area < 0.9);
    const picks = pool.sort((x, y) => score(x) - score(y)).slice(0, 4).sort((x, y) => x.bb.x0 - y.bb.x0);
    const strip = sec.querySelector('.sp-strip');
    for (const { m, bb } of picks) {
      const name = m[`name_${lang}`] ?? m.name_en;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'sp-crop';
      card.setAttribute('role', 'listitem');
      card.setAttribute('aria-label', t('sp.detail.of').replace('{name}', name));
      const cv = document.createElement('canvas');
      cv.width = 336; cv.height = 252;
      const r = cropRect(bb, W, H);
      const g = cv.getContext('2d');
      g.imageSmoothingQuality = 'high';
      try { g.drawImage(img, r.sx, r.sy, r.sw, r.sh, 0, 0, cv.width, cv.height); } catch { continue; }
      card.appendChild(cv);
      const cap = document.createElement('span');
      cap.className = 'cap';
      cap.innerHTML = `<b>${esc(name)}</b><small>${esc(firstSentence(m[`blurb_${lang}`] ?? ''))}</small>`;
      card.appendChild(cap);
      card.addEventListener('click', () => this._go());
      strip.appendChild(card);
    }
    sec.hidden = !strip.children.length;
  }

  /** The "how it was painted" loop - only if all four stroke renderings exist. */
  _setupPaint(a) {
    this._stopLoop();
    this._paint = null;
    const token = (this._token = Symbol());
    loadStrokes(a).then((frames) => {
      if (token !== this._token || !this.isOpen || this.art !== a || !frames) return;
      const sec = this.el.querySelector('.sp-paint'), cv = sec?.querySelector('canvas');
      const orig = a.texture?.image;
      if (!sec || !orig) return;
      const ow = orig.naturalWidth || orig.width, oh = orig.naturalHeight || orig.height;
      cv.width = 640; cv.height = Math.round(640 * oh / ow);
      cv.style.aspectRatio = `${ow} / ${oh}`;
      this._paint = { cv, g: cv.getContext('2d'), frames: [...frames, orig], bar: sec.querySelector('.sp-bar i'), t0: performance.now() };
      sec.hidden = false;
      this._startLoop();
    });
  }

  _startLoop() {
    const p = this._paint;
    if (!p || this._raf) return;
    p.t0 = performance.now() - (p.t ?? 0) * 1000;
    const reduced = matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const step = (now) => {
      this._raf = requestAnimationFrame(step);
      const n = p.frames.length, per = HOLD + FADE, total = n * per;
      let time = reduced ? (n - 1) * per : Math.max(0, (now - p.t0) / 1000) % total;
      p.t = time;
      const i = Math.min(n - 1, Math.floor(time / per)), local = time - i * per;
      const mix = local > HOLD ? smooth(Math.min(1, (local - HOLD) / FADE)) : 0;
      const { g, cv } = p;
      g.globalAlpha = 1;
      g.drawImage(p.frames[i], 0, 0, cv.width, cv.height);
      if (mix > 0) { g.globalAlpha = mix; g.drawImage(p.frames[(i + 1) % n], 0, 0, cv.width, cv.height); g.globalAlpha = 1; }
      p.bar.style.width = `${((time / total) * 100).toFixed(1)}%`;
    };
    this._raf = requestAnimationFrame(step);
  }

  _stopLoop() {
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
    this._token = null;
  }
}
