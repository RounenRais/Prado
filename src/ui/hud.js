// Basic overlay UI: loading progress bar, title, mode hint and TR/EN toggle.
import { t, setLang, getLang, applyI18n } from './i18n.js';

export function createHud(root) {
  root.innerHTML = `
    <div id="loader" class="loader">
      <div class="loader-title" data-i18n="title"></div>
      <div class="loader-bar"><div class="loader-fill"></div></div>
      <div class="loader-step" data-i18n="loading"></div>
    </div>
    <header class="topbar">
      <div class="brand" data-i18n="title"></div>
      <button id="lang" class="pill" data-i18n="lang"></button>
    </header>
    <div id="hint" class="hint" data-i18n="hint.walk"></div>
    <div id="reticle" class="reticle"></div>
  `;
  applyI18n(root);
  root.querySelector('#lang').addEventListener('click', () => setLang(getLang() === 'tr' ? 'en' : 'tr'));

  const loader = root.querySelector('#loader');
  const fill = root.querySelector('.loader-fill');
  const step = root.querySelector('.loader-step');
  const hint = root.querySelector('#hint');

  return {
    /** Update the progress bar (0..1) and the step caption (i18n key). */
    progress(p, key) {
      fill.style.width = `${Math.round(p * 100)}%`;
      if (key) { step.dataset.i18n = key; step.textContent = t(key); }
    },
    done() { loader.classList.add('hidden'); },
    setHint(key) { hint.dataset.i18n = key; hint.textContent = t(key); },
    root,
  };
}
