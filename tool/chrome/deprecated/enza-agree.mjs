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
    for (let i = 0; i < d.length; i += 16) { total++; if (d[i] + d[i + 1] + d[i + 2] > 90) bright++; }
    return bright / total;
  }).catch(() => 0);
}

async function tapAt(fx, fy) {
  const box = await page.evaluate(() => {
    const r = document.querySelector('canvas').getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  const x = box.x + fx * box.w, y = box.y + fy * box.h;
  console.log(`tap (${fx}, ${fy}) -> (${x.toFixed(0)}, ${y.toFixed(0)})`);
  await page.mouse.click(x, y);
}

// タイトル画面まで待つ
let onTitle = false;
for (let i = 0; i < 30; i++) {
  await page.waitForTimeout(8000);
  if ((await brightRatio()) > 0.25) { onTitle = true; break; }
}
console.log('onTitle:', onTitle, 'requests=', reqCount);
if (!onTitle) { await page.screenshot({ path: 'enza-agree-notitle.png' }); await ctx.close(); process.exit(1); }

// 「新規ではじめる」
await tapAt(458 / 1280, 633 / 720);
await page.waitForTimeout(15000);
await page.screenshot({ path: 'enza-agree-dialog.png' });
console.log('dialog shown, requests=', reqCount);

// 「同意する」
await tapAt(739 / 1280, 633 / 720);
await page.waitForTimeout(20000);
await page.screenshot({ path: 'enza-agree-after1.png' });
console.log('after agree 1, requests=', reqCount, 'url=', page.url());
await page.waitForTimeout(25000);
await page.screenshot({ path: 'enza-agree-after2.png' });
console.log('after agree 2, requests=', reqCount, 'url=', page.url());
await ctx.close();
