// net-capture.mjs (scratch v2): api.shinycolors.enza.fun への通信を記録し、
// エラー時のリクエスト/レスポンスの中身を確認する。
// 起動 → ホーム → プロデュースのスケジュール画面で施設を1つ選択 (決定はしない)
// までの通信を ~/workspace/browser-test/net-capture.jsonl に記録する。
import { chromium } from 'playwright';
import fs from 'node:fs';

const LOG = '/home/hatch/workspace/browser-test/net-capture.jsonl';
fs.writeFileSync(LOG, '');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';
const probeSrc = fs.readFileSync('/home/hatch/workspace/shinycolors-probe/shinycolors-pixi-probe.user.js', 'utf8');
const nodrawSrc = fs.readFileSync('/home/hatch/workspace/shinycolors-probe/tool/chrome/nodraw.js', 'utf8');

function logLine(obj) {
  fs.appendFileSync(LOG, JSON.stringify(obj) + '\n');
  if (obj.kind === 'api') console.log(new Date().toISOString(), `[api] ${obj.status} ${obj.method} reqLen=${obj.reqLen} resp=${String(obj.respBody || '').slice(0, 100).replace(/\n/g, ' ')}`);
  else console.log(new Date().toISOString(), `[${obj.kind}] ${obj.msg || ''}`);
}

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
await ctx.addInitScript({ content: probeSrc });
const page = ctx.pages()[0] || (await ctx.newPage());
page.on('close', () => logLine({ kind: 'evt', msg: 'page closed' }));
page.on('crash', () => logLine({ kind: 'evt', msg: 'page crashed' }));
page.on('pageerror', (e) => logLine({ kind: 'evt', msg: 'pageerror: ' + String(e).slice(0, 120) }));

const reqInfo = new Map();
page.on('request', (req) => {
  if (!req.url().includes('api.shinycolors.enza.fun')) return;
  let post = '';
  try { post = req.postData() || ''; } catch { /* ignore */ }
  reqInfo.set(req, { method: req.method(), url: req.url(), reqLen: post.length, contentType: req.headers()['content-type'] || null });
});
page.on('response', async (res) => {
  if (!res.url().includes('api.shinycolors.enza.fun')) return;
  const req = res.request();
  const info = reqInfo.get(req) || { method: req.method(), url: req.url(), reqLen: 0, contentType: null };
  let bodyText = '';
  try {
    const buf = await res.body();
    const slice = buf.subarray(0, 4000);
    const asText = slice.toString('utf8');
    const printable = asText.replace(/[^\x20-\x7E\u3000-\u30FF\u4E00-\u9FFF\uFF00-\uFFEF\r\n\t]/g, '');
    bodyText = printable.length >= slice.length * 0.7 ? asText : 'base64:' + slice.toString('base64');
    if (buf.length > 4000) bodyText += `…(${buf.length} bytes total)`;
  } catch (e) {
    bodyText = '<body unavailable: ' + e.message + '>';
  }
  logLine({ kind: 'api', t: new Date().toISOString(), status: res.status(), ...info, respBody: bodyText });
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
      texts: (s.texts || []).map((t) => t.text),
    };
  }).catch(() => null);
}
async function probeTap(arg) {
  return page.evaluate((a) => window.__scProbe.tap(a), arg).catch(() => null);
}

try {
  logLine({ kind: 'boot', msg: 'loading game…' });
  await page.goto('https://shinycolors.enza.fun/', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForTimeout(45000);
  await tapLogical(568, 560);
  logLine({ kind: 'boot', msg: 'touched start' });

  let home = false;
  for (let i = 0; i < 36 && !home; i++) {
    await page.waitForTimeout(5000);
    const s = await snap();
    if (!s) continue;
    if (s.path === '/home' || s.buttons.some((b) => b.name === 'presentButton')) { home = true; break; }
    const okImg = s.images.includes('ok_button.png');
    const btnOk = s.buttons.find((b) => b.name === 'btnOk' || b.name === 'okButton');
    if (btnOk && btnOk.center) { await probeTap(btnOk.center); continue; }
    if (okImg) {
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
    if (cross && cross.center) { await probeTap(cross.center); continue; }
    const fwd = s.buttons.find((b) => b.name === 'forwardButton');
    if (fwd) {
      const close = s.buttons.find((b) => b.name === 'closeButton');
      if (close && close.center) { await probeTap(close.center); continue; }
    }
  }
  logLine({ kind: 'boot', msg: home ? 'home reached' : 'home NOT confirmed' });

  if (home) {
    await page.waitForTimeout(3000);
    await probeTap('produceButton');
    logLine({ kind: 'boot', msg: 'tapped produceButton, waiting for schedule…' });
    let sched = null;
    for (let i = 0; i < 12 && !sched; i++) {
      await page.waitForTimeout(5000);
      const s = await snap();
      if (!s) continue;
      if (s.images.some((f) => /^action_table_action_button_\d+_no_gauge\.png$/.test(f))) sched = s;
      // 途中の OK / 進む 系があれば捌く
      const btnOk = s.buttons.find((b) => b.name === 'btnOk' || b.name === 'okButton');
      if (!sched && btnOk && btnOk.center) await probeTap(btnOk.center);
    }
    if (sched) {
      logLine({ kind: 'boot', msg: 'schedule screen reached; selecting first facility (no decision)' });
      // 施設ボタンは probe の snapshot から中心を取る (このページの evaluate で直接)
      await page.evaluate(() => {
        const P = window.__scProbe;
        const s = P.snapshot();
        const fac = (s.buttons || []).find((b) => b.center && b.center.y >= 400 && b.center.y <= 550 && b.center.x >= 250 && b.center.x <= 1100);
        if (fac) return P.tap(fac.center);
      }).catch(() => {});
      await page.waitForTimeout(8000);
      const s2 = await snap();
      logLine({ kind: 'boot', msg: 'after facility select; path=' + (s2 && s2.path) + ' buttons=' + (s2 ? s2.buttons.map((b) => b.name || b.id).slice(0, 12).join(',') : '?') });
    } else {
      const s = await snap();
      logLine({ kind: 'boot', msg: 'schedule NOT reached; path=' + (s && s.path) + ' buttons=' + (s ? s.buttons.map((b) => b.name || b.id).slice(0, 12).join(',') : '?') });
    }
  }
  await page.waitForTimeout(5000);
} catch (e) {
  logLine({ kind: 'evt', msg: 'fatal: ' + String(e).slice(0, 200) });
}
logLine({ kind: 'boot', msg: 'done' });
await ctx.close().catch(() => {});
process.exit(0);
