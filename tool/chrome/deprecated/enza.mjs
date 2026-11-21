import { chromium } from 'playwright';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';

// VM の外向き通信は egress プロキシ経由のみ。Chrome から直接だと認証付き CONNECT が通らないため、
// 認証を肩代わりするローカル中継 (local-proxy.mjs, 127.0.0.1:18080) を経由する。
// egress プロキシは TLS を中継するので証明書検証はオフ (テスト環境)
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
await page.waitForTimeout(6000);

console.log('url:', page.url());
console.log('title:', await page.title());
console.log('ua in page:', await page.evaluate(() => navigator.userAgent));
console.log('webdriver:', await page.evaluate(() => navigator.webdriver));

const clickables = await page.evaluate(() => {
  const out = [];
  document.querySelectorAll('a, button, [role="button"]').forEach((el) => {
    const t = (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ');
    if (t) out.push(t.slice(0, 60));
  });
  return out;
});
console.log('clickables:', JSON.stringify(clickables, null, 1));

await page.screenshot({ path: 'enza-step1.png' });
console.log('screenshot: enza-step1.png');
await ctx.close();
