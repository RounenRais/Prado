// Screenshots of every stage (t = 0, .25, .5, .75, 1) in focus mode.
import { test, expect } from '@playwright/test';

test('time-travel stages render at t = 0, 0.25, 0.5, 0.75, 1', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => window.__prado?.ready, null, { timeout: 120_000 });
  await page.evaluate(() => window.__prado.controls.enterFocus());
  await page.waitForFunction(() => window.__prado.controls.mode === 'focus', null, { timeout: 30_000 });

  const expected = [
    { t: 0, seg: 0 }, { t: 0.25, seg: 1 }, { t: 0.5, seg: 2 }, { t: 0.75, seg: 3 }, { t: 1, seg: 3 },
  ];
  const means = [];
  for (const { t, seg } of expected) {
    await page.evaluate((v) => window.__prado.setTime(v), t);
    await page.waitForTimeout(800);
    const st = await page.evaluate(() => window.__prado.state.stage);
    expect(st.seg).toBe(seg);
    const shot = await page.screenshot({ path: `tests/e2e/__screens__/stage-t${t}.png` });
    means.push(shot.length);
  }
  // t = 0.75 (underdrawing on canvas) must look very different from t = 0.
  expect(Math.abs(means[3] - means[0])).toBeGreaterThan(1000);
  expect(errors).toEqual([]);
});
