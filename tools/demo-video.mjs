// Records the 2–3 minute demo video of the running app (Chromium + real GPU) with Turkish on-screen captions.
//   1) npm run dev            (http://localhost:5173)
//   2) node tools/demo-video.mjs [outDir]       →  <outDir>/demo.webm  (convert: ffmpeg -i demo.webm -c:v libx264 demo.mp4)
// Everything is driven through the same public hooks as the tests (window.__prado), plus real mouse/keyboard events.
import { chromium } from '@playwright/test';
import { mkdir, rename, readdir } from 'node:fs/promises';
import { join } from 'node:path';

const OUT = process.argv[2] || 'demo-out';
const URL = process.env.APP_URL || 'http://localhost:5173/';
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: OUT, size: { width: 1280, height: 720 } } });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(URL + '?menu=1');
await page.waitForFunction(() => window.__prado?.ready, null, { timeout: 180000 });
const wait = (ms) => page.waitForTimeout(ms);

// ---- caption overlay (lives in the page, so it is part of the recording) ----
await page.evaluate(() => {
  const st = document.createElement('style');
  st.textContent = `#demo-cap{position:fixed;left:50%;top:64px;transform:translateX(-50%);z-index:99999;max-width:min(980px,86vw);padding:12px 22px;border-radius:6px;
    background:rgba(8,8,8,.72);color:#f4f2ee;font:600 21px/1.3 Archivo,Arial,sans-serif;text-align:center;letter-spacing:.01em;opacity:0;transition:opacity .45s;pointer-events:none}
    #demo-cap small{display:block;font:400 15px/1.35 Archivo,Arial,sans-serif;color:#d8d2c6;margin-top:6px}
    #demo-cap.on{opacity:1}
    #demo-end{position:fixed;inset:0;z-index:100000;background:#0b0b0b;color:#f4f2ee;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;font:400 22px Archivo,Arial,sans-serif;text-align:center;opacity:0;transition:opacity .8s;pointer-events:none}
    #demo-end.on{opacity:1} #demo-end h1{font:700 44px Archivo,Arial,sans-serif;margin:0} #demo-end p{margin:0;color:#cfc8ba}`;
  document.head.appendChild(st);
  const c = document.createElement('div'); c.id = 'demo-cap'; document.body.appendChild(c);
  window.__cap = (t, s) => { c.innerHTML = t ? `${t}${s ? `<small>${s}</small>` : ''}` : ''; c.classList.toggle('on', !!t); };
  const e = document.createElement('div'); e.id = 'demo-end';
  e.innerHTML = `<h1>Prado'da Zaman Yolculuğu</h1><p>Klasik görüntü işleme (OpenCV.js) + three.js · derin öğrenme yok, üretilmiş görüntü yok</p>
    <p>13 eser: 8 tablo, 5 heykel taraması · hepsi kamu malı ya da CC0</p><p style="margin-top:18px">github.com/RounenRais/Prado</p>`;
  document.body.appendChild(e);
});
const cap = (t, s) => page.evaluate(([a, b]) => window.__cap(a, b), [t, s]);
const art = (id) => `window.__prado.artworks.find((a) => a.id === '${id}')`;
const focusOn = async (id) => {
  await page.evaluate((i) => { const p = window.__prado; p.controls.teleportTo(p.artworks.find((a) => a.id === i)); }, id);
  await page.waitForFunction((i) => { const p = window.__prado; return p.controls.mode === 'focus' && p.painting.id === i && p.painting.stagesState === 'ready'; }, id, { timeout: 120000, polling: 500 });
  await wait(900);
};
const sweepTime = (a, b, sec) => page.evaluate(([x, y, s]) => new Promise((res) => {
  const p = window.__prado, t0 = performance.now();
  const f = () => { const u = Math.min(1, (performance.now() - t0) / (s * 1000)); p.setTime(x + (y - x) * u); u < 1 ? requestAnimationFrame(f) : res(); };
  f();
}), [a, b, sec]);

// ---- 1. title menu -------------------------------------------------------------
await cap("Prado'da Zaman Yolculuğu", 'Görüntü İşleme dersi projesi · klasik görüntü işleme (OpenCV.js) ile etkileşimli sanal müze');
await wait(5000);
await page.evaluate(() => window.__prado.menu.close());
await cap('Müze: 8 tablo ve 5 heykel taraması, hepsi kamu malı ya da CC0', 'Salon yalnızca kodla (three.js) üretildi; derin öğrenme ve üretilmiş görüntü yok');
await page.evaluate(() => { const p = window.__prado; p.controls.setPose(0, 1.7, 8.5, 0.0, 0.02); });
await wait(2500);
await page.evaluate(() => new Promise((res) => { const p = window.__prado, t0 = performance.now(); const f = () => { const u = (performance.now() - t0) / 5500; p.controls.yaw = -0.9 + 1.8 * Math.min(1, u); u < 1 ? requestAnimationFrame(f) : res(); }; f(); }));
await cap(null);

// ---- 2. Las Meninas: the time slider ---------------------------------------------
await focusOn('las-meninas');
await cap('Bugün: CLAHE + yüksek geçiren süzgeç', 'Lab uzayında yalnızca L kanalı; boya dokusu ve çatlaklar belirginleşir');
await wait(4500);
await cap('Özgün renkler (SİMÜLASYON)', 'Lab uzayında gri-dünya düzeltmesi: yaşlanmış verniğin sarı perdesini azaltır');
await sweepTime(0, 0.25, 4.5);
await cap('Tersine boyama', 'Bilateral süzgeç + k-ortalamalar (k = 64 → 16 → 8 → 4): resim renk kütlelerine çözülür');
await sweepTime(0.25, 0.5, 6);
await cap('Alt çizim', 'Canny ∪ inceltilmiş Sobel; çizgiler findContours sırasıyla fırça darbesi gibi çizilir');
await sweepTime(0.5, 0.75, 6);
await cap('Katmanlar: figürler GrabCut ile kesilir, arka plan inpaint ile doldurulur', 'Başı hareket ettirince (ya da fareyle) katmanlar gerçek paralaks verir');
await sweepTime(0.75, 1, 5);
await page.mouse.move(300, 360); await wait(400);
for (let i = 0; i <= 24; i++) { await page.mouse.move(300 + i * 28, 360 + Math.sin(i / 3) * 40); await wait(90); }
await cap(null);

// ---- 3. dive into the painting + narrated story ---------------------------------
await cap('Tabloya gir: Tour Into the Picture', 'HoughLinesP + RANSAC ile kaçış noktası, getPerspectiveTransform ile düzlemlerin düzeltilmesi');
await page.keyboard.press('Enter');
await wait(9000);
await cap(null);
await wait(11000);
await page.keyboard.press('Escape');
await wait(6500);

// ---- 4. new works: Las Hilanderas, relief light + attention map -------------------
await focusOn('las-hilanderas');
await cap('Yeni eser: İpek Eğirenler (Velázquez)', 'Aynı hat: CLAHE, k-ortalamalar, GrabCut katmanları, inpaint ile arka plan');
await wait(4500);
await cap('Kabartma ışığı (R)', 'Parlaklık yükseklik haritası sayılır, farenin gezdirdiği ışık boya darbelerinin üzerinden kayar');
await page.keyboard.press('KeyR');
await page.mouse.move(250, 160); await wait(800);
for (let i = 0; i <= 45; i++) { await page.mouse.move(250 + i * 16, 160 + Math.sin(i / 5) * 120 + i * 6); await wait(80); }
await page.keyboard.press('KeyR');
await wait(900);
await cap('Göz nereye gidiyor? (G)', 'Itti–Koch türü merkez-çevre karşıtlığı: gözün atladığı yerler kararır, çekildiği yerler parlar');
await page.keyboard.press('KeyG');
await wait(5500);
await page.keyboard.press('KeyG');
await cap(null);
await wait(800);

// ---- 5. Charles V at Mühlberg: dive + story with the Hough-found lance -------------
await focusOn('carlos-v-muhlberg');
await cap('Yeni eser: V. Carlos Mühlberg\'de (Titian)', 'Atlı ve at GrabCut ile ayrılır; mızrak HoughLinesP ile bulunur');
await sweepTime(0, 1, 7);
await page.keyboard.press('Enter');
await wait(9500);
await cap(null);
await wait(24500);
await page.keyboard.press('Escape');
await wait(6500);

// ---- 6. a sculpture tour ------------------------------------------------------------
await page.evaluate(() => { const p = window.__prado; const s = p.sculptures[0]; p.controls.teleportTo(s); });
await wait(4500);
await cap('Heykel turu: gerçek 3B taramalar', 'Kamera ve tek bir yan ışık, heykelin etrafında anlatıyı izler');
for (let i = 0; i < 2; i++) { await page.keyboard.press('ArrowRight'); await wait(4000); }
await cap(null);
await page.keyboard.press('Escape');
await wait(1500);

// ---- 7. CV debug HUD -------------------------------------------------------------------
await focusOn('goya-3-mayo');
await cap('CV penceresi (D)', 'Ara görüntüler ve her aşamada çağrılan OpenCV fonksiyonları canlı gösterilir');
await page.keyboard.press('KeyD');
await wait(5000);
await page.keyboard.press('KeyD');
await cap(null);

// ---- 8. end card --------------------------------------------------------------------------
await page.evaluate(() => document.getElementById('demo-end').classList.add('on'));
await wait(6000);
const video = page.video();
await ctx.close();
const path = await video.path();
await browser.close();
const target = join(OUT, 'demo.webm');
await rename(path, target);
console.log('saved', target);
