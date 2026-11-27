// Inside each painting an interactive "meaning" experience starts; its
// discoveries are triggered by pointing/clicking (screenshots: meaning-<id>.png).
import { test, expect } from '@playwright/test';

const enter = async (page, id) => {
  await page.evaluate((i) => { const p = window.__prado; p.dive.set(0); p.controls.teleportTo(p.artworks.find((a) => a.id === i)); }, id);
  await page.waitForFunction((i) => {
    const p = window.__prado;
    return p.controls.mode === 'focus' && p.painting.id === i && p.painting.stagesState === 'ready';
  }, id, { timeout: 120_000 });
  await page.evaluate(() => { const p = window.__prado; p.setTime(1); p.dive.set(0.96); p.dive.play(1); });
  await page.waitForFunction(() => !!window.__prado.experience, null, { timeout: 120_000 });
  await expect(page.locator('.meaning-ui')).toBeVisible();
};
// point the torch/gaze at image point (u, v) of a layer
const pointAt = (page, u, v, where) => page.evaluate(([uu, vv, w]) => {
  const p = window.__prado;
  const s = p.director.toScreen(p.director.worldAt(p.painting, uu, vv, w));
  p.pointer.x = s.x * innerWidth; p.pointer.y = (1 - s.y) * innerHeight; p.pointer.lastMove = performance.now() + 1e9;
}, [u, v, where]);

test('meaning experiences: gaze, lantern, order, torch', async ({ page }) => {
  test.setTimeout(600_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => window.__prado?.ready, null, { timeout: 120_000 });

  await enter(page, 'las-meninas');
  await expect(page.locator('.meaning-ui .m-title')).toContainText(/bakıyor|looking/);
  expect(await page.evaluate(() => window.__prado.experience.eyes.length)).toBe(5);
  await expect(page.locator('.meaning-ui .m-reveal')).toContainText(/Felipe|Philip/, { timeout: 60_000 });
  await page.screenshot({ path: 'tests/e2e/__screens__/meaning-las-meninas.png' });

  await enter(page, 'goya-3-mayo');
  expect(await page.evaluate(() => window.__prado.experience.rifles.length)).toBeGreaterThan(5);
  await pointAt(page, 0.80, 0.55, 'front');
  await expect(page.locator('.meaning-ui .m-reveal')).toContainText(/yüz|faces/, { timeout: 60_000 });
  await pointAt(page, 0.335, 0.50, 'mid');
  await expect(page.locator('.meaning-ui .m-reveal')).toContainText(/namlu|barrel/, { timeout: 60_000 });
  await page.screenshot({ path: 'tests/e2e/__screens__/meaning-goya-3-mayo.png' });

  await enter(page, 'breda');
  await expect(page.locator('.meaning-ui .m-reveal')).toContainText(/63|\d+/, { timeout: 60_000 });
  await page.screenshot({ path: 'tests/e2e/__screens__/meaning-breda-lances.png' });
  await page.locator('.meaning-ui .m-buttons button[data-id="key"]').click();
  await expect(page.locator('.meaning-ui .m-reveal')).toContainText(/Spinola/, { timeout: 60_000 });
  await page.screenshot({ path: 'tests/e2e/__screens__/meaning-breda-key.png' });

  await enter(page, 'saturn');
  await pointAt(page, 0.37, 0.20, 'mid');
  await expect(page.locator('.meaning-ui .m-reveal')).toContainText(/Goya/, { timeout: 60_000 });
  await page.screenshot({ path: 'tests/e2e/__screens__/meaning-saturn.png' });

  // going back ends the experience
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.__prado.experience, null, { timeout: 60_000 });
  expect(errors).toEqual([]);
});
