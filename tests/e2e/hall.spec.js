// Hall navigation: number keys teleport + focus, stages load lazily and only
// two artworks keep their stage textures (LRU), the shadow budget holds.
import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 960, height: 600 } });

test('keys 1–4 teleport, lazy loading keeps an LRU of 2, ≤ 2 shadow maps', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => window.__prado?.ready, null, { timeout: 120_000 });

  const shadows = await page.evaluate(() => {
    const out = [];
    window.__prado.scene.traverse((o) => { if (o.isLight && o.castShadow) out.push(o.shadow.mapSize.x); });
    return out;
  });
  expect(shadows.length).toBeLessThanOrEqual(2);
  for (const s of shadows) expect(s).toBeLessThanOrEqual(2048);

  const order = [2, 3, 4, 1];
  for (const n of order) {
    await page.keyboard.press(`Digit${n}`);
    await page.waitForFunction((i) => {
      const p = window.__prado;
      return p.controls.mode === 'focus' && p.painting === p.artworks[i] && p.painting.stagesState === 'ready';
    }, n - 1, { timeout: 120_000 });
    const st = await page.evaluate(() => {
      const p = window.__prado;
      return {
        time: p.time.value,
        ready: p.artworks.filter((a) => a.stagesState === 'ready').length,
        lit: p.lights.lit.id, id: p.painting.id,
      };
    });
    expect(st.time).toBe(0);              // a newly focused artwork starts "today"
    expect(st.ready).toBeLessThanOrEqual(2);
    expect(st.lit).toBe(st.id);           // the shadow-casting pair follows the focus
    await page.screenshot({ path: `tests/e2e/__screens__/hall-key${n}.png` });
  }
  expect(errors).toEqual([]);
});
