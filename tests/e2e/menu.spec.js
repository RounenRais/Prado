// The title menu: loading screen first, then begin / catalogue / about /
// language. Automated browsers skip it unless ?menu=1.
import { test, expect } from '@playwright/test';

test('the title menu loads, lists the works and walks you to one', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?menu=1&quality=low');
  await expect(page.locator('.menu.open')).toBeVisible();
  await page.waitForFunction(() => window.__prado?.ready, null, { timeout: 180_000, polling: 1000 });
  await expect(page.locator('.menu')).not.toHaveClass(/loading/);
  await expect(page.locator('.m-title')).toHaveText("Prado'da Zaman Yolculuğu");

  // the catalogue: every work once, grouped by room
  await page.locator('[data-act="works"]').click();
  const n = await page.evaluate(() => window.__prado.artworks.length);
  await expect(page.locator('.m-cat [data-act="go"]')).toHaveCount(n);
  await expect(page.locator('.m-room h2')).toHaveCount(4);

  // language switch re-labels the menu
  await page.locator('.m-page[data-page="works"] [data-act="home"]').click();
  await page.locator('[data-act="lang"]').click();
  await expect(page.locator('[data-act="start"]')).toHaveText('Begin the visit');
  await page.locator('[data-act="lang"]').click();

  // picking a work closes the menu and glides to it
  await page.locator('[data-act="works"]').click();
  await page.locator('.m-cat [data-act="go"]').nth(2).click();
  await expect(page.locator('.menu')).not.toHaveClass(/open/);
  await page.waitForFunction(() => window.__prado.controls.mode === 'focus', null, { timeout: 120_000, polling: 500 });
  expect(await page.evaluate(() => window.__prado.artworks.indexOf(window.__prado.controls.target))).toBe(2);

  // the name in the top-left brings the menu back, now offering to return
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__prado.controls.mode === 'walk', null, { timeout: 60_000, polling: 500 });
  await page.locator('.brand').click();
  await expect(page.locator('.menu.open')).toBeVisible();
  await expect(page.locator('[data-act="start"]')).toHaveText('Ziyarete dön');
  await page.locator('[data-act="start"]').click();
  await expect(page.locator('.menu')).not.toHaveClass(/open/);
  expect(errors).toEqual([]);
});
