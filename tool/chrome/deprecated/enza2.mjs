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

await page.goto('https://shinycolors.enza.fun/', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(3000);

// Cookie 同意を閉じる
try {
  await page.getByText('すべての Cookie を受け入れる').click({ timeout: 5000 });
  console.log('cookie accepted');
} catch { console.log('cookie button not found'); }

// ゲームのロードを長めに待つ
await page.waitForTimeout(25000);
console.log('url:', page.url());

const clickables = await page.evaluate(() => {
  const out = [];
  document.querySelectorAll('a, button, [role="button"]').forEach((el) => {
    const t = (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ');
    if (t) out.push(t.slice(0, 60));
  });
  return out;
});
console.log('clickables:', JSON.stringify(clickables));
const canvases = await page.evaluate(() => [...document.querySelectorAll('canvas')].map((c) => ({ w: c.width, h: c.height })));
console.log('canvases:', JSON.stringify(canvases));

await page.screenshot({ path: 'enza-step2.png' });
console.log('screenshot: enza-step2.png');
await ctx.close();
