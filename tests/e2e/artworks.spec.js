// Every artwork in the registry: focus it, check its stage images and motifs
// load, and take screenshots at t = 0, 0.5, 1.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const { artworks } = JSON.parse(readFileSync('assets/artworks.json', 'utf8'));
// Headless WebGL is software-rendered (SwiftShader): a smaller viewport keeps the
// frame rate usable while four 4K paintings are resident.
test.use({ viewport: { width: 960, height: 600 } });

test('every artwork focuses and renders its stages', async ({ page }) => {
  test.setTimeout(1_200_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => window.__prado?.ready, null, { timeout: 120_000 });

  for (const def of artworks) {
    await page.evaluate((id) => {
      const p = window.__prado;
      p.controls.enterFocus(p.artworks.find((a) => a.id === id));
    }, def.id);
    await page.waitForFunction((id) => {
      const p = window.__prado;
      return p.controls.mode === 'focus' && p.painting.id === id && p.painting.stagesState === 'ready';
    }, def.id, { timeout: 240_000, polling: 1000 });
    const info = await page.evaluate(() => {
      const a = window.__prado.painting;
      const img = a.texture.image;
      return { ratio: a.width / a.height, img: img.width / img.height, motifs: a.motifs.length, h: a.height };
    });
    expect(info.ratio).toBeCloseTo(info.img, 3);          // never stretched
    expect(info.h).toBeCloseTo(def.size_cm.h / 100, 3);   // true scale
    expect(info.motifs).toBeGreaterThanOrEqual(2);
    for (const t of [0, 0.5, 1]) {
      await page.evaluate((v) => window.__prado.setTime(v), t);
      await page.waitForTimeout(700);
      await page.screenshot({ path: `tests/e2e/__screens__/art-${def.id}-t${t}.png` });
    }
    await page.evaluate(() => window.__prado.setTime(0));
    await page.evaluate(() => window.__prado.controls.exitFocus());
    await page.waitForFunction(() => window.__prado.controls.mode === 'walk', null, { timeout: 120_000, polling: 1000 });
  }
  expect(errors).toEqual([]);
});
