import { chromium } from 'playwright';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';

const ctx = await chromium.launchPersistentContext('profile', {
  executablePath: '/usr/bin/google-chrome',
  proxy: { server: 'http://127.0.0.1:18080' },
  ignoreHTTPSErrors: true,
  userAgent: UA,
  locale: 'ja-JP',
  timezoneId: 'Asia/Tokyo',
  viewport: { width: 1280, height: 720 },
  args: ['--no-sandbox', '--use-gl=swiftshader', '--lang=ja-JP'],
});
const page = ctx.pages()[0] || (await ctx.newPage());
let reqCount = 0;
page.on('response', () => reqCount++);

await page.goto('https://shinycolors.enza.fun/', { waitUntil: 'domcontentloaded', timeout: 60000 });

// タイトル画面判定: canvas 左上エリアの非黒ピクセル率 (ローディング画面はほぼ黒、タイトルはカラフル)
async function brightRatio() {
  return page.evaluate(() => {
    const src = document.querySelector('canvas');
    if (!src) return 0;
    const c = document.createElement('canvas');
    c.width = 200; c.height = 120;
    const g = c.getContext('2d');
    g.drawImage(src, 0, 0, 200, 120);
    const d = g.getImageData(0, 0, 200, 120).data;
    let bright = 0, total = 0;
    for (let i = 0; i < d.length; i += 16) {
      total++;
      if (d[i] + d[i + 1] + d[i + 2] > 90) bright++;
    }
    return bright / total;
  }).catch(() => 0);
}

let onTitle = false;
for (let i = 0; i < 30; i++) {
  await page.waitForTimeout(8000);
  const r = await brightRatio();
  console.log(`t=${(i + 1) * 8}s requests=${reqCount} bright=${r.toFixed(2)}`);
  if (r > 0.25) { onTitle = true; break; }
}
console.log('onTitle:', onTitle);
await page.screenshot({ path: 'enza-start-title.png' });
if (!onTitle) { await ctx.close(); process.exit(1); }

const box = await page.evaluate(() => {
  const r = document.querySelector('canvas').getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
});
const clickX = box.x + (458 / 1280) * box.w;
const clickY = box.y + (633 / 720) * box.h;
console.log('click 新規ではじめる at', clickX.toFixed(0), clickY.toFixed(0));
await page.mouse.click(clickX, clickY);

await page.waitForTimeout(20000);
await page.screenshot({ path: 'enza-start-after1.png' });
console.log('url after tap:', page.url(), 'requests=', reqCount);
await page.waitForTimeout(20000);
await page.screenshot({ path: 'enza-start-after2.png' });
console.log('done, requests=', reqCount);
await ctx.close();
