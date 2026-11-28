import { test, expect } from '@playwright/test';

test('gallery boots, painting keeps its real aspect ratio, focus mode works', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => window.__prado?.ready, null, { timeout: 90_000 });

  const info = await page.evaluate(() => {
    const p = window.__prado.painting;
    return { w: p.width, h: p.height, img: p.canvasMesh.material.map.image.width / p.canvasMesh.material.map.image.height };
  });
  // 276 / 318 ≈ 0.868; the plane must match the image exactly (no stretching).
  expect(info.w / info.h).toBeCloseTo(info.img, 3); // analysis copy is rounded to whole pixels
  expect(info.w / info.h).toBeGreaterThan(0.85);
  expect(info.w / info.h).toBeLessThan(0.89);

  await page.evaluate(() => window.__prado.controls.enterFocus());
  await page.waitForFunction(() => window.__prado.controls.mode === 'focus', null, { timeout: 30_000 });
  // no key hints on screen: the time line is the only control that appears
  await expect(page.locator('.timebar')).toHaveCSS('opacity', '1');
  expect(await page.locator('#hint').count()).toBe(0);

  await page.locator('#lang').click();
  await expect(page.locator('.brand')).toHaveText('Time Travel Through the Prado');
  expect(errors).toEqual([]);
});
