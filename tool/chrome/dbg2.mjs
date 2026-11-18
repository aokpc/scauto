import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', proxy: { server: 'http://127.0.0.1:18080' }, args: ['--no-sandbox'] });
const page = await browser.newPage();
for (const url of ['https://example.com/', 'https://shinycolors.enza.fun/']) {
  try { const r = await page.goto(url, { timeout: 30000 }); console.log(url, '->', r.status(), page.url()); }
  catch (e) { console.log(url, '-> ERR', e.message.split('\n')[0]); }
}
await browser.close();
