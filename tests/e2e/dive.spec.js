// The dive into the painting: the "Enter" button appears at t = 1, Enter
// starts the cinematic, Esc plays it back; screenshots of every artwork at
// dive = 0, 0.25, 0.5, 0.75, 1 (tests/e2e/__screens__/dive-<id>-<d>.png).
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';

const { artworks } = JSON.parse(readFileSync('assets/artworks.json', 'utf8'));

const focus = async (page, id) => {
  await page.evaluate((i) => { const p = window.__prado; p.controls.teleportTo(p.artworks.find((a) => a.id === i)); }, id);
  await page.waitForFunction((i) => {
    const p = window.__prado;
    return p.controls.mode === 'focus' && p.painting.id === i && p.painting.stagesState === 'ready';
  }, id, { timeout: 120_000 });
};

test('enter button, Enter key and Esc drive the dive', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => window.__prado?.ready, null, { timeout: 120_000 });
  await focus(page, 'las-meninas');
  await expect(page.locator('.dive-enter')).toBeHidden();
  await page.evaluate(() => window.__prado.setTime(1));
  await expect(page.locator('.dive-enter')).toBeVisible();
  await expect(page.locator('.dive-enter')).toContainText("1656'ya gir");
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__prado.dive.raw > 0.05, null, { timeout: 30_000 });
  await expect(page.locator('.dive-back')).toBeVisible();
  // jump close to the end, then Esc plays it back (focus mode is kept)
  await page.evaluate(() => window.__prado.setDive(0.9));
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__prado.dive.target === 0 && window.__prado.dive.raw < 0.85, null, { timeout: 30_000 });
  expect(await page.evaluate(() => window.__prado.controls.mode)).toBe('focus');
  await page.evaluate(() => window.__prado.setDive(0));
  expect(errors).toEqual([]);
});

test('every artwork: dive screenshots at 0, 0.25, 0.5, 0.75, 1', async ({ page }) => {
  test.setTimeout(600_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => window.__prado?.ready, null, { timeout: 120_000 });
  for (const def of artworks) {
    await focus(page, def.id);
    await page.evaluate(() => window.__prado.setTime(1));
    for (const d of [0, 0.25, 0.5, 0.75, 1]) {
      await page.evaluate((v) => window.__prado.setDive(v), d);
      // software WebGL can take ~1 s per frame: wait until a frame has used this value
      await page.evaluate(() => { window.__prado.state.dive = -1; });
      await page.waitForFunction((v) => window.__prado.state.dive === window.__prado.dive.value && Math.abs(window.__prado.dive.raw - v) < 1e-9, d, { timeout: 60_000 });
      await page.waitForTimeout(600);
      const st = await page.evaluate(() => {
        const p = window.__prado;
        return { inside: p.director.state?.inside ?? false, fov: p.camera.fov, dim: p.lights.dim ?? 1 };
      });
      if (d >= 0.5) expect(st.inside).toBe(true);
      if (d === 1) expect(st.dim).toBe(0);
      await page.screenshot({ path: `tests/e2e/__screens__/dive-${def.id}-${d}.png` });
    }
    // a frame inside must not be black
    const { data } = await sharp(await page.screenshot()).resize(64, 40).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const lum = data.reduce((acc, v) => acc + v, 0) / data.length;
    expect(lum).toBeGreaterThan(8);
    await page.evaluate(() => { window.__prado.setDive(0); window.__prado.setTime(0); });
  }
  expect(errors).toEqual([]);
});
