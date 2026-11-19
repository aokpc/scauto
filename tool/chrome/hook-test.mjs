// hook-test.mjs (scratch): shinycolors-api-hook.user.js を実ゲームに注入し、
// __scApi に平文リクエスト/復号レスポンスが記録されるか検証する。
import { chromium } from 'playwright';
import fs from 'node:fs';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';
const read = (p) => fs.readFileSync(p, 'utf8');
const nodrawSrc = read('/home/hatch/workspace/shinycolors-probe/tool/chrome/nodraw.js');
const hookSrc = read('/home/hatch/workspace/shinycolors-probe/shinycolors-api-hook.user.js');
const probeSrc = read('/home/hatch/workspace/shinycolors-probe/shinycolors-pixi-probe.user.js');

const ctx = await chromium.launchPersistentContext('/home/hatch/workspace/browser-test/profile', {
  executablePath: '/home/hatch/workspace/browser-test/chrome/chrome',
  proxy: { server: 'http://127.0.0.1:18080' },
  ignoreHTTPSErrors: true,
  userAgent: UA,
  locale: 'ja-JP',
  timezoneId: 'Asia/Tokyo',
  viewport: { width: 1280, height: 720 },
  args: ['--no-sandbox', '--use-gl=swiftshader', '--lang=ja-JP'],
});
await ctx.addInitScript({ content: nodrawSrc });
await ctx.addInitScript({ content: hookSrc });
await ctx.addInitScript({ content: probeSrc });
const page = ctx.pages()[0] || (await ctx.newPage());
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 150)));

const netStatuses = [];
page.on('response', (res) => {
  if (res.url().includes('api.shinycolors.enza.fun')) netStatuses.push(res.status());
});

async function tapLogical(x, y) {
  const box = await page.evaluate(() => {
    const r = document.querySelector('canvas').getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
  await page.mouse.click(box.x + (x / 1136) * box.width, box.y + (y / 640) * box.height);
}
async function snap() {
  return page.evaluate(() => {
    const P = window.__scProbe;
    if (!P) return null;
    const s = P.snapshot();
    return {
      path: s.path,
      buttons: (s.buttons || []).map((b) => ({ name: b.name, id: b.id, center: b.center })),
      images: (s.images || []).map((i) => i.file),
    };
  }).catch(() => null);
}
async function apiState() {
  return page.evaluate(() => {
    const A = window.__scApi;
    if (!A) return null;
    return { state: A.state, count: A.entries().length };
  }).catch(() => null);
}

try {
  console.log('loading game…');
  const t0 = Date.now();
  await page.goto('https://shinycolors.enza.fun/', { waitUntil: 'domcontentloaded', timeout: 120000 });
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(2000);
    const st = await apiState();
    console.log(`@${((Date.now() - t0) / 1000).toFixed(0)}s state:`, st ? JSON.stringify(st.state) + ' entries=' + st.count : 'no __scApi');
  }
  await page.waitForTimeout(25000);
  await tapLogical(568, 560);
  console.log('touched start');

  let home = false;
  for (let i = 0; i < 36 && !home; i++) {
    await page.waitForTimeout(5000);
    const s = await snap();
    if (!s) continue;
    if (s.path === '/home' || s.buttons.some((b) => b.name === 'presentButton')) { home = true; break; }
    const btnOk = s.buttons.find((b) => b.name === 'btnOk' || b.name === 'okButton');
    if (btnOk && btnOk.center) { await page.evaluate((c) => window.__scProbe.tap(c), btnOk.center).catch(() => {}); continue; }
    if (s.images.includes('ok_button.png')) {
      await page.evaluate(() => {
        const P = window.__scProbe; const s2 = P.snapshot();
        const im = (s2.images || []).find((x) => x.file === 'ok_button.png');
        if (im) return P.tap(im.center);
      }).catch(() => {});
      continue;
    }
    if (s.buttons.some((b) => b.id === 'tex:close_circle_button.png')) { await tapLogical(1084, 53); continue; }
    if (s.buttons.some((b) => b.name === 'closeButton')) { await tapLogical(905, 26); continue; }
    const cross = s.buttons.find((b) => b.name === 'crossButton');
    if (cross && cross.center) { await page.evaluate((c) => window.__scProbe.tap(c), cross.center).catch(() => {}); continue; }
  }
  console.log('home:', home);
  await page.waitForTimeout(8000);

  const summary = await page.evaluate(() => {
    const A = window.__scApi;
    if (!A) return null;
    const es = A.entries();
    const kinds = {};
    es.forEach((e) => { kinds[e.kind] = (kinds[e.kind] || 0) + 1; });
    const reqs = es.filter((e) => e.kind === 'request').map((e) => e.text.split('\r\n')[0]);
    const resps = es.filter((e) => e.kind === 'response').map((e) => {
      try { const j = JSON.parse(e.text); return { status: j.status, keys: Object.keys(j).slice(0, 8) }; }
      catch (err) { return { parseError: String(err).slice(0, 60), head: e.text.slice(0, 80) }; }
    });
    const https = es.filter((e) => e.kind === 'http').map((e) => e.status);
    return { state: A.state, kinds, reqs, resps, https };
  });
  console.log('=== __scApi summary ===');
  console.log(JSON.stringify(summary, null, 1));
  console.log('net statuses:', netStatuses.join(','));
} catch (e) {
  console.log('fatal:', String(e).slice(0, 300));
}
await ctx.close().catch(() => {});
process.exit(0);
