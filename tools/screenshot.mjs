// Dev helper: open the app headlessly and save screenshots of given poses.
// Usage: node tools/screenshot.mjs <outDir> [js-snippet-per-shot ...]
// Each snippet is evaluated in the page (with `p = window.__prado`) before a shot.
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const [outDir = 'tests/e2e/__screens__', ...snippets] = process.argv.slice(2);
const url = process.env.APP_URL || 'http://localhost:5173/';
await mkdir(outDir, { recursive: true });
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
    '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log('[page]', m.type(), m.text()); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(url + (process.env.APP_QUERY || ''));
await page.waitForFunction(() => window.__prado?.ready, null, { timeout: 120000 });
const shots = snippets.length ? snippets : [''];
for (let i = 0; i < shots.length; i++) {
  if (shots[i]) await page.evaluate(`(async () => { const p = window.__prado; ${shots[i]} })()`);
  await page.waitForTimeout(Number(process.env.SHOT_WAIT || 1500));
  const f = `${outDir}/shot-${i}.png`;
  await page.screenshot({ path: f, timeout: 120000 });   // software WebGL: heavy scenes take a while per frame
  console.log('saved', f);
}
await browser.close();
