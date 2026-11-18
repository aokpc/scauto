import { chromium } from 'playwright';
const px = new URL(process.env.https_proxy);
const proxy = { server: `${px.protocol}//${px.hostname}:${px.port}`, username: decodeURIComponent(px.username), password: decodeURIComponent(px.password) };
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', proxy, args: ['--no-sandbox'] });
const page = await browser.newPage();
for (const url of ['http://example.com/', 'https://example.com/']) {
  try { const r = await page.goto(url, { timeout: 20000 }); console.log(url, '->', r.status()); }
  catch (e) { console.log(url, '-> ERR', e.message.split('\n')[0]); }
}
await browser.close();
