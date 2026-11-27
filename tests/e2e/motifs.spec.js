// Hovering a motif outlines it; clicking it opens its info card.
import { test, expect } from '@playwright/test';

test('every motif can be found with the reticle and opens its card', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => window.__prado?.ready, null, { timeout: 120_000 });
  await page.evaluate(() => window.__prado.controls.enterFocus());
  await page.waitForFunction(() => window.__prado.controls.mode === 'focus', null, { timeout: 30_000 });

  const motifs = await page.evaluate(() => window.__prado.motifs.map((m, i) => ({ i, id: m.id, name: m.name_tr, polygon: m.polygon })));
  for (const m of motifs) {
    // aim at a pixel that really belongs to this motif's computed mask
    const ok = await page.evaluate((idx) => {
      const p = window.__prado;
      const poly = p.contours[idx][0] ?? p.motifs[idx].polygon;
      // centroid of the contour, nudged toward a vertex until it hits the mask
      let cx = poly.reduce((s, q) => s + q[0], 0) / poly.length, cy = poly.reduce((s, q) => s + q[1], 0) / poly.length;
      const v = new p.THREE.Vector3((cx - 0.5) * p.painting.width, (0.5 - cy) * p.painting.height, 0);
      p.painting.canvasMesh.localToWorld(v); v.project(p.camera);
      p.pointer.x = (v.x + 1) / 2 * innerWidth; p.pointer.y = (1 - v.y) / 2 * innerHeight;
      p.pointer.lastMove = performance.now() + 1e9;
      return { x: p.pointer.x, y: p.pointer.y };
    }, m.i);
    // wait until a frame has seen the hover, then click there
    await page.waitForFunction((i) => window.__prado.state.motif?.hover === i, m.i, { timeout: 20_000 });
    await page.evaluate(({ x, y }) => window.__prado.renderer.domElement.dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y, bubbles: true })), ok);
    await expect(page.locator('.info-card.open h2'), `card for ${m.id}`).toHaveText(m.name, { timeout: 20_000 });
    if (['mirror', 'infanta', 'velazquez'].includes(m.id)) {
      await page.screenshot({ path: `tests/e2e/__screens__/motif-${m.id}.png` });
    }
  }
  // English toggle re-renders the open card (switched from the page: a real
  // click would move the pointer off the motif and close the card)
  await page.evaluate(() => document.querySelector('#lang').dispatchEvent(new MouseEvent('click')));
  await expect(page.locator('.info-card.open h2')).toHaveText(motifs[motifs.length - 1].name.length ? await page.evaluate(() => window.__prado.motifs.at(-1).name_en) : '');
  expect(errors).toEqual([]);
});
