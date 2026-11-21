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

const fails = [];
const badStatus = [];
let reqCount = 0;
page.on('requestfailed', (r) => fails.push(`${r.failure()?.errorText} ${r.url().slice(0, 110)}`));
page.on('response', (r) => { reqCount++; if (r.status() >= 400) badStatus.push(`${r.status()} ${r.url().slice(0, 110)}`); });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[console]', m.type(), m.text().slice(0, 160)); });
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 200)));

await page.goto('https://shinycolors.enza.fun/', { waitUntil: 'domcontentloaded', timeout: 60000 });

for (let i = 0; i < 6; i++) {
  await page.waitForTimeout(10000);
  const state = await page.evaluate(() => ({
    pixi: typeof window.PIXI !== 'undefined',
    readyState: document.readyState,
  })).catch(() => ({}));
  console.log(`t=${(i + 1) * 10}s requests=${reqCount} fails=${fails.length} bad=${badStatus.length}`, JSON.stringify(state));
  await page.screenshot({ path: `enza-diag-${i}.png` });
}

console.log('--- requestfailed (first 15) ---');
fails.slice(0, 15).forEach((f) => console.log(f));
console.log('--- status>=400 (first 15) ---');
badStatus.slice(0, 15).forEach((f) => console.log(f));
await ctx.close();
