// Head-tracking pipeline with Chromium's fake webcam fed by
// tests/e2e/fixtures/face.y4m (made by tools/make-face-video.mjs from the
// public-domain painting: neutral → sway → lean in → lean back, looping).
import { test, expect } from '@playwright/test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const VIDEO = resolve('tests/e2e/fixtures/face.y4m');

test.use({
  launchOptions: {
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
      '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
      `--use-file-for-fake-video-capture=${VIDEO}`],
  },
  permissions: ['camera'],
  // Headless Chromium renders WebGL in software (SwiftShader) on the same CPU
  // cores as the tracker's Web Worker; a small viewport keeps the worker fed.
  // (With a real GPU this is not an issue.) Screenshots below use a larger size.
  viewport: { width: 480, height: 300 },
});

test('Haar tracker: calibrates, follows sway, lean-in moves time, parallax shifts', async ({ page }) => {
  test.skip(!existsSync(VIDEO), 'run: node tools/make-face-video.mjs');
  test.setTimeout(480_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?quality=low');   // no shadow maps: leaves CPU for the tracker worker
  await page.waitForFunction(() => window.__prado?.ready, null, { timeout: 120_000 });
  await page.evaluate(() => window.__prado.controls.enterFocus());
  await page.waitForFunction(() => window.__prado.controls.mode === 'focus', null, { timeout: 30_000 });

  await page.locator('.cam-btn').click();
  await page.waitForFunction(() => window.__prado.tracker.state === 'running', null, { timeout: 240_000 });
  await page.waitForFunction(() => window.__prado.head.calibrator.calibrated, null, { timeout: 90_000 });
  await page.screenshot({ path: 'tests/e2e/__screens__/head-calibrated.png' });

  // Sample the filtered pose, lean state and time for ~24 s (two 12 s loops).
  const samples = await page.evaluate(async () => {
    const p = window.__prado;
    const out = [];
    const t0 = performance.now();
    while (performance.now() - t0 < 24000) {
      out.push({
        x: p.head.pose?.x ?? 0, scale: p.head.pose?.scale ?? 1, lean: p.head.lean.state,
        time: p.time.value, eyeX: p.head.eye.x, tracking: p.head.tracking,
      });
      await new Promise((r) => setTimeout(r, 100));
    }
    return out;
  });
  const xs = samples.map((s) => s.x), scales = samples.map((s) => s.scale);
  console.log('x range', Math.min(...xs).toFixed(2), Math.max(...xs).toFixed(2),
    'scale range', Math.min(...scales).toFixed(2), Math.max(...scales).toFixed(2),
    'max time', Math.max(...samples.map((s) => s.time)).toFixed(2));
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.4);     // sway seen (face widths)
  expect(Math.max(...scales)).toBeGreaterThan(1.2);                   // lean-in seen
  expect(samples.some((s) => s.lean === 'in')).toBe(true);
  expect(Math.max(...samples.map((s) => s.time))).toBeGreaterThan(0.1); // leaning in travelled back in time

  // Parallax screenshots: drive the eye directly at three head positions at t = 1.
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const [name, x] of [['left', -0.7], ['centre', 0], ['right', 0.7]]) {
    await page.evaluate((ex) => {
      const p = window.__prado;
      p.tracker.stop(); p.debugHud.toggle(false);
      p.head.calibrator.reset();
      p.setTime(1);
      p.head.mouse.active = false;
      p.head.eye.x = ex; p.head.eye.y = 0; p.head.eye.z = 0;
      p.head.update = function () { return { eye: this.eye, timeDelta: 0, source: 'test' }; };
    }, x);
    await page.waitForTimeout(700);
    await page.screenshot({ path: `tests/e2e/__screens__/parallax-${name}.png` });
  }
  expect(errors).toEqual([]);
});
