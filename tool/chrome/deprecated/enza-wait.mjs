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

let last = -1;
for (let i = 0; i < 16; i++) {
  await page.waitForTimeout(15000);
  console.log(`t=${(i + 1) * 15}s requests=${reqCount}`);
  await page.screenshot({ path: 'enza-wait.png' });
  if (reqCount === last && i > 2) { console.log('requests plateaued'); break; }
  last = reqCount;
}
console.log('final url:', page.url());
await ctx.close();
