// Two viewing aids for the focused painting, both classical image processing:
//   R  Relief light   the painting's luminance is read as a height map (Sobel-style
//                     finite differences), the mouse moves a raking light over it.
//                     A pseudo-relief of the brushwork, NOT measured surface geometry.
//   G  Where the eye goes   an Itti–Koch-style centre–surround saliency map computed
//                     offline (src/vision/stages/saliency.js); what the eye skips dims.
import { addStrings, t, onLangChange } from './i18n.js';

addStrings({
  tr: { 'fx.relief': 'Kabartma ışığı', 'fx.gaze': 'Göz nereye gidiyor', 'fx.relief.hint': 'fareyi gezdirin: ışık boya darbelerinin üzerinden kayar',
    'fx.gaze.hint': 'parlayan bölgeler dikkat çeker, karanlıklar atlanır (yaklaşık bir tahmin, ölçülmüş bakış değil)' },
  en: { 'fx.relief': 'Relief light', 'fx.gaze': 'Where the eye goes', 'fx.relief.hint': 'move the mouse: a raking light slides over the brushwork',
    'fx.gaze.hint': 'bright areas draw the eye, dark ones are skipped (an estimate, not measured gaze)' },
});

const lerp = (a, b, k) => a + (b - a) * k;

export class EffectsUi {
  constructor(root) {
    this.state = { relief: false, gaze: false };
    this.el = document.createElement('div');
    this.el.className = 'fx-bar';
    this.el.innerHTML = `
      <button class="pill interactive" data-fx="relief"><kbd>R</kbd><span></span></button>
      <button class="pill interactive" data-fx="gaze"><kbd>G</kbd><span></span></button>`;
    root.appendChild(this.el);
    this.btns = Object.fromEntries([...this.el.querySelectorAll('button')].map((b) => [b.dataset.fx, b]));
    for (const [k, b] of Object.entries(this.btns)) b.addEventListener('click', () => this.toggle(k));
    window.addEventListener('keydown', (e) => {
      if (e.repeat || (e.target instanceof HTMLInputElement && e.target.type !== 'range')) return;
      if (e.code === 'KeyR') this.toggle('relief');
      else if (e.code === 'KeyG') this.toggle('gaze');
    });
    this.amt = { relief: 0, gaze: 0 };
    this._relabel(); onLangChange(() => this._relabel());
  }

  _relabel() {
    for (const k of ['relief', 'gaze']) {
      this.btns[k].querySelector('span').textContent = t(`fx.${k}`);
      this.btns[k].title = t(`fx.${k}.hint`);
    }
  }

  toggle(k) { this.state[k] = !this.state[k]; }

  /**
   * Per frame. `focused`: a painting is focused and no dive is running.
   * pointer: {x, y} in client px (the raking light follows it).
   */
  update(dt, { focused, art, paintings, pointer, W, H }) {
    this.el.hidden = !focused;
    for (const k of ['relief', 'gaze']) this.btns[k].classList.toggle('on', this.state[k]);
    const k = 1 - Math.exp(-dt * 7);
    this.amt.relief = lerp(this.amt.relief, focused && this.state.relief ? 1 : 0, k);
    this.amt.gaze = lerp(this.amt.gaze, focused && this.state.gaze ? 1 : 0, k);
    const nx = (pointer.x / W) * 2 - 1, ny = -((pointer.y / H) * 2 - 1);
    for (const p of paintings) {
      const u = p.uniforms;
      if (!u) continue;
      const here = p === art;
      u.uRelief.value = here ? this.amt.relief : 0;
      u.uSalAmt.value = here ? this.amt.gaze : 0;
      if (here) u.uReliefLight.value.set(nx * 1.4, ny * 1.4, 0.42);
    }
  }
}
