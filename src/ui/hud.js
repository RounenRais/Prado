// Overlay chrome: the museum's name (top-left; opens the menu), a few quiet
// text switches (top-right), the reticle, and the title menu that doubles as
// the loading screen.
import { setLang, getLang, applyI18n } from './i18n.js';
import { Menu } from './menu.js';

export function createHud(root) {
  root.innerHTML = `
    <header class="topbar">
      <button class="brand" data-i18n="title"></button>
      <button id="lang" class="pill" data-i18n="lang"></button>
    </header>
    <div id="reticle" class="reticle"></div>
  `;
  applyI18n(root);
  root.querySelector('#lang').addEventListener('click', () => setLang(getLang() === 'tr' ? 'en' : 'tr'));
  const menu = new Menu(root);
  root.querySelector('.brand').addEventListener('click', () => menu.open());
  document.body.classList.add('menu-open');

  return {
    /** Update the loading line (0..1) and the step caption (i18n key). */
    progress(p, key) { menu.progress(p, key); },
    menu,
    root,
  };
}
