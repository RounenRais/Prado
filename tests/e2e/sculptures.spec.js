// The sculpture court: walk through the door, click a statue, the narrated
// tour orbits it, Esc leaves and the gallery light comes back.
import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 960, height: 600 } });

test('clicking a sculpture starts its tour; Esc leaves it', async ({ page }) => {
  test.setTimeout(540_000);   // SwiftShader renders the two scans at ~1 fps
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => window.__prado?.ready, null, { timeout: 120_000 });

  const info = await page.evaluate(() => window.__prado.sculptures.map((s) => ({ id: s.id, h: s.height, want: s.def.height_cm / 100 })));
  expect(info.length).toBe(5);
  for (const s of info) expect(s.h).toBeCloseTo(s.want, 2);   // real height

  // stand in the court in front of the Venus, facing it, and click the screen centre
  await page.evaluate(() => {
    const p = window.__prado, v = p.sculptures[0], n = v.normal, c = v.group.position;
    p.controls.setPose(c.x + n.x * 3, 1.6, c.z + n.z * 3, v.yaw, 0);
  });
  await page.waitForTimeout(500);
  await page.mouse.click(480, 300);
  await page.waitForFunction(() => !!window.__prado.tour, null, { timeout: 240_000, polling: 1000 });
  const t = await page.evaluate(() => ({ id: window.__prado.tour.sc.id, sculpt: document.body.classList.contains('sculpture') }));
  expect(t).toEqual({ id: 'venus-de-milo', sculpt: true });

  // fast-forward one beat: the camera has moved round the statue
  const moved = await page.evaluate(() => {
    const p = window.__prado, before = p.camera.position.clone();
    p.tour.go(3);
    for (let k = 0; k < 80; k++) p.tour.update(0.1);
    return p.camera.position.distanceTo(before);
  });
  expect(moved).toBeGreaterThan(2);
  await page.screenshot({ path: 'tests/e2e/__screens__/sculpture-tour.png' });

  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__prado.controls.mode === 'walk' && !window.__prado.tour, null, { timeout: 180_000, polling: 1000 });
  const lit = await page.evaluate(() => window.__prado.lights.hemi.intensity);
  expect(lit).toBeCloseTo(0.5, 2);
  expect(errors).toEqual([]);
});

test("the Prisoners' block: a cut moves through the stone and frees the figure", async ({ page }) => {
  test.setTimeout(540_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?quality=low');
  await page.waitForFunction(() => window.__prado?.ready, null, { timeout: 120_000 });
  await page.evaluate(() => { const p = window.__prado; p.controls.teleportTo(p.sculptures.find((s) => s.id === 'dying-slave')); });
  await page.waitForFunction(() => !!window.__prado.tour, null, { timeout: 240_000, polling: 1000 });
  const steps = await page.evaluate(() => {
    const p = window.__prado, sc = p.tour.sc, out = [];
    p.tour.go(1);                                   // the "Vasari" beat: block [0, 1]
    for (let k = 0; k < 115; k++) {
      p.tour.update(0.1);
      if (k % 20 === 0) out.push({ shown: sc.block.visible, opacity: sc.block.material.opacity, cut: p.tour.cur.cut });
    }
    return out;
  });
  expect(steps[1].shown).toBe(true);                // the stone is there…
  expect(steps[1].cut).toBeLessThan(0.15);          // …and still almost whole
  for (let i = 2; i < steps.length; i++) expect(steps[i].cut).toBeGreaterThanOrEqual(steps[i - 1].cut - 1e-6);
  expect(steps.at(-1).cut).toBeGreaterThan(0.9);    // the figure is free by the end of the beat
  await page.screenshot({ path: 'tests/e2e/__screens__/sculpture-block.png' });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.__prado.tour, null, { timeout: 180_000, polling: 1000 });
  expect(await page.evaluate(() => window.__prado.sculptures.find((s) => s.id === 'dying-slave').block.visible)).toBe(false);
  expect(errors).toEqual([]);
});
