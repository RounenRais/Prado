// Tiny i18n: Turkish by default, English toggle. Elements with data-i18n="key"
// are re-rendered on language change; code can also call t(key).
const STRINGS = {
  tr: {
    title: 'Prado\'da Zaman Yolculuğu',
    loading: 'Yükleniyor…',
    'load.painting': 'Tablo yükleniyor',
    'load.scene': 'Galeri oluşturuluyor',
    'load.cv': 'OpenCV.js yükleniyor',
    'load.today': 'Aşamalar hesaplanıyor (CLAHE, Lab)',
    'load.derived': 'Ön-hesaplanmış görüntüler yükleniyor',
    'hint.walk': 'WASD ile yürüyün · Bir esere tıklayın (veya 1–4) · Bakmak için boşluğa tıklayın',
    'hint.focus': 'Figürlere tıklayın · Çıkmak için Esc / S',
    'hint.locked': 'Fare ile bakın · Ortadaki esere tıklayın · Esc: imleci bırak',
    lang: 'EN',
  },
  en: {
    title: 'Time Travel Through the Prado',
    loading: 'Loading…',
    'load.painting': 'Loading painting',
    'load.scene': 'Building gallery',
    'load.cv': 'Loading OpenCV.js',
    'load.today': 'Computing stages (CLAHE, Lab)',
    'load.derived': 'Loading precomputed images',
    'hint.walk': 'Walk with WASD · Click an artwork (or 1–4) · Click empty space to look around',
    'hint.focus': 'Click the figures · Esc / S to leave',
    'hint.locked': 'Look with the mouse · Click the artwork in the centre · Esc: release pointer',
    lang: 'TR',
  },
};

let lang = 'tr';
try { lang = localStorage.getItem('prado.lang') || 'tr'; } catch { /* storage unavailable */ }
const listeners = new Set();

export const getLang = () => lang;

export function t(key) {
  return STRINGS[lang][key] ?? STRINGS.en[key] ?? key;
}

export function setLang(l) {
  lang = l;
  try { localStorage.setItem('prado.lang', l); } catch { /* ignore */ }
  document.documentElement.lang = l;
  applyI18n();
  listeners.forEach((fn) => fn(l));
}

export function onLangChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/** Re-render every [data-i18n] element. */
export function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
}

/** Register extra strings from other modules (keeps each module self-contained). */
export function addStrings(table) {
  for (const l of Object.keys(table)) Object.assign(STRINGS[l], table[l]);
}
