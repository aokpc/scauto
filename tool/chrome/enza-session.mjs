// enza 操作セッション v2: probe を document-start 注入した Chrome を常駐させ、stdin の JSON コマンドで操作する
// 各コマンドにタイムアウトを付け、1 コマンドのハングで全体が止まらないようにする
// コマンド: status / snapshot / tapText / tapImage / tapButton / tapAt(論理座標) / click(表示座標) / shot / eval / wait / reload / reloadScripts / quit
import { chromium } from 'playwright';
import fs from 'node:fs';
import readline from 'node:readline';
import {
  PROFILE_DIR, CHROME_BIN, SNAP_PATH, SHOT_PATH, LOG_PATH, CONSOLE_LOG_PATH,
  PROBE_PATH, BATTLE_PATH, AUTO_PATH, WING_PATH, STEP_PATH, FES_PATH, HALO_PATH, TOOLS_PATH, NODRAW_PATH, HLUI_PATH, DB_PATH
} from './paths.mjs';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';
const probeSrc = fs.readFileSync(PROBE_PATH, 'utf8');
const nodrawSrc = fs.readFileSync(NODRAW_PATH, 'utf8');
const dbSrc = fs.readFileSync(DB_PATH, 'utf8');
let battleSrc = fs.readFileSync(BATTLE_PATH, 'utf8');
let autoSrc = fs.readFileSync(AUTO_PATH, 'utf8');
let wingSrc = fs.readFileSync(WING_PATH, 'utf8');
let stepSrc = fs.readFileSync(STEP_PATH, 'utf8');
let fesSrc = fs.readFileSync(FES_PATH, 'utf8');
let haloSrc = fs.readFileSync(HALO_PATH, 'utf8');
let toolsSrc = fs.readFileSync(TOOLS_PATH, 'utf8');
let hluiSrc = fs.readFileSync(HLUI_PATH, 'utf8');

function withTimeout(p, ms, label) {
  return Promise.race([
    p,
    new Promise((_, rej) => setTimeout(() => rej(new Error('timeout: ' + label)), ms)),
  ]);
}

// ---- イベントログのファイル出力 (DATA_DIR/session.log へ追記)
// ページの console / ネットワーク失敗 / pageerror 等の「イベント行」を
// stdout (scheadless の logTail 用) とファイルの両方へ流す。
// コマンド応答 (shotData の base64 等) は対象外 — 肥大化を避ける。
const logStream = fs.createWriteStream(LOG_PATH, { flags: 'a' });
logStream.on('error', () => { /* ログが書けなくてもドライバは止めない */ });
function logToFile(obj) {
  try {
    logStream.write(JSON.stringify({ at: new Date().toISOString(), ...obj }) + '\n');
  } catch { /* noop */ }
}
function emit(obj) {
  console.log(JSON.stringify(obj));
  logToFile(obj);
}

// ページの console だけを抜き出した専用ログ (DATA_DIR/console.log へ追記)。
// session.log はネット失敗や pageerror と混ざるため、userscript の blog
// ([sc-halo] 等) の追跡にはこちらを使う (2026-11-24 圭介の指示)
const consoleLogStream = fs.createWriteStream(CONSOLE_LOG_PATH, { flags: 'a' });
consoleLogStream.on('error', () => { /* ログが書けなくてもドライバは止めない */ });
function logConsole(type, text) {
  try {
    consoleLogStream.write(JSON.stringify({ at: new Date().toISOString(), type, text }) + '\n');
  } catch { /* noop */ }
}

// プロキシ経由では 127.0.0.1:8080 (scheadless / __scHLUI の中継先) に
// 届かない (ERR_EMPTY_RESPONSE になる) ため、ループバックはバイパスする
const proxy = !!(process.env.https_proxy || process.env.HTTPS_PROXY)
  ? { proxy: { server: 'http://127.0.0.1:18080', bypass: '127.0.0.1,localhost' } } : {};

// GL バックエンド: Mac は GPU (ANGLE/Metal)、VM は GPU が無いので SwiftShader
const glArgs = process.platform === 'darwin'
  ? ['--use-gl=angle', '--use-angle=metal']
  : ['--use-gl=swiftshader'];

// https ページ (ゲーム) から http / ws の scheadless (127.0.0.1) へ
// 行けるようにする起動フラグ。混在コンテンツ扱いで遮断される
// ws://127.0.0.1:8080/api/hlui (sc-hlui.js) や http fetch を、
// ローカルオリジンに限って安全なオリジンとして扱い許可する。
const SCHEADLESS_PORT = process.env.SCHEADLESS_PORT || '8080';
const insecureOriginArgs = [
  '--allow-running-insecure-content',
  '--unsafely-treat-insecure-origin-as-secure='
    + `http://127.0.0.1:${SCHEADLESS_PORT},ws://127.0.0.1:${SCHEADLESS_PORT},`
    + `http://localhost:${SCHEADLESS_PORT},ws://localhost:${SCHEADLESS_PORT}`,
];

const ctx = await chromium.launchPersistentContext(PROFILE_DIR, {
  executablePath: CHROME_BIN,
  ...proxy,
  ignoreHTTPSErrors: true,
  userAgent: UA,
  locale: 'ja-JP',
  timezoneId: 'Asia/Tokyo',
  viewport: { width: 1280, height: 720 },
  args: ['--no-sandbox', ...glArgs, ...insecureOriginArgs, '--lang=ja-JP'],
});
await ctx.addInitScript({ content: nodrawSrc });
await ctx.addInitScript({ content: probeSrc });
await ctx.addInitScript({ content: dbSrc });
// battle/auto は @match 相当のホストガード付き (OOPIF 等の別オリジンでは動かさない)
// 返り値の Disposable を保持し、reloadScripts で前の init script を消して差し替えられるようにする
const hostGuard = (src) => "if (location.hostname === 'shinycolors.enza.fun') {\n" + src + '\n}';
let hluiInit = await ctx.addInitScript({ content: hostGuard(hluiSrc) });
let battleInit = await ctx.addInitScript({ content: hostGuard(battleSrc) });
let autoInit = await ctx.addInitScript({ content: hostGuard(autoSrc) });
let wingInit = await ctx.addInitScript({ content: hostGuard(wingSrc) });
let stepInit = await ctx.addInitScript({ content: hostGuard(stepSrc) });
let fesInit = await ctx.addInitScript({ content: hostGuard(fesSrc) });
let haloInit = await ctx.addInitScript({ content: hostGuard(haloSrc) });
let toolsInit = await ctx.addInitScript({ content: hostGuard(toolsSrc) });
const page = ctx.pages().find((p) => p.url().includes('shinycolors')) || ctx.pages()[0] || (await ctx.newPage());
// HLUI データ受け渡しブリッジ (フォールバック用): ページ側の
// __scHLUI の主経路は WebSocket (ws://127.0.0.1:8080/api/hlui) で、
// WS が使えない場合だけこの公開関数 __scHluiSend(payload) で
// enza-session にデータを渡す。enza-session は stdout に
// {event:'hlui', payload} として流し、scheadless server が取り込む。
// 逆方向は {cmd:'hluiDeliver'} コマンドで
// __scHLUI._deliver(payload) を evaluate する。
let hluiBridge = false;
try {
  await page.exposeFunction('__scHluiSend', (payload) => {
    console.log(JSON.stringify({ event: 'hlui', payload }));
    return { ok: true };
  });
  hluiBridge = true;
} catch (e) {
  process.stderr.write('hlui bridge expose failed: ' + String(e) + '\n');
}
// 診断ログ: ページの console、ネットワーク失敗/エラー応答、ページエラーを
// stdout と session.log の両方へ流す (リクエスト開始ログは量が多すぎるため落とした)
page.on('console', (m) => { const text = m.text().slice(0, 500); emit({ console: m.type(), text }); logConsole(m.type(), text); });
page.on('requestfailed', (r) => emit({ net: 'failed', err: r.failure()?.errorText, url: r.url().slice(0, 130) }));
page.on('response', (r) => { if (r.status() >= 400) emit({ net: 'bad', status: r.status(), url: r.url().slice(0, 130) }); });
page.on('pageerror', (e) => emit({ net: 'pageerror', msg: String(e).slice(0, 200) }));
if (!page.url().includes('shinycolors')) {
  await page.goto('https://shinycolors.enza.fun/home', { waitUntil: 'domcontentloaded', timeout: 60000 });
}
logToFile({ session: 'start', url: page.url() });
console.log(JSON.stringify({ ready: true, url: page.url() }));

async function canvasBox() {
  return page.evaluate(() => {
    const r = document.querySelector('canvas').getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
}
async function clickLogical(x, y) {
  const b = await canvasBox();
  await page.mouse.click(b.x + (x / 1136) * b.w, b.y + (y / 640) * b.h);
}
async function snapshot() {
  return withTimeout(
    page.evaluate(() => (window.__scProbe ? window.__scProbe.snapshot() : null)),
    25000, 'snapshot'
  );
}

async function handle(c) {
  switch (c.cmd) {
    case 'status': {
      const s = await withTimeout(page.evaluate(() => ({
        url: location.href,
        probe: typeof window.__scProbe !== 'undefined',
        probeVersion: window.__scProbe?.version ?? null,
        hlui: typeof window.__scHLUI !== 'undefined',
        hluiBridge: typeof window.__scHluiSend === 'function',
        battle: typeof window.__scBattle !== 'undefined',
        auto: typeof window.__scAuto !== 'undefined',
        wing: typeof window.__scWing !== 'undefined',
        step: typeof window.__scStep !== 'undefined',
        fes: typeof window.__scFes !== 'undefined',
        halo: typeof window.__scHalo !== 'undefined',
        tools: typeof window.__scProbe !== 'undefined' ? Object.keys(window.__scProbe.tools || {}) : [],
        pixi: typeof window.PIXI !== 'undefined',
        pixiVersion: window.PIXI?.VERSION ?? null,
      })), 15000, 'status');
      return s;
    }
    case 'snapshot': {
      const snap = await snapshot();
      if (!snap) return { error: 'no probe' };
      fs.writeFileSync(SNAP_PATH, JSON.stringify(snap));
      return {
        texts: (snap.texts || []).map((t) => t.text).filter(Boolean).slice(0, 40),
        buttons: (snap.buttons || []).map((b) => b.name || b.id).slice(0, 40),
        images: (snap.images || []).length,
      };
    }
    case 'tapText': {
      const snap = await snapshot();
      const t = (snap.texts || []).find((e) => e.text === c.text) || (snap.buttons || []).find((e) => e.text === c.text);
      if (!t?.center) return { error: 'not found', text: c.text };
      await clickLogical(t.center.x, t.center.y);
      return { tapped: c.text, at: t.center };
    }
    case 'tapImage': {
      const snap = await snapshot();
      const im = (snap.images || []).find((e) => (e.file || e.texture || '').includes(c.file));
      if (!im?.center) return { error: 'not found', file: c.file };
      await clickLogical(im.center.x, im.center.y);
      return { tapped: c.file, at: im.center };
    }
    case 'tapButton': {
      const snap = await snapshot();
      const b = (snap.buttons || []).find((e) => e.name === c.name || e.id === c.name);
      if (!b?.center) return { error: 'not found', name: c.name };
      await clickLogical(b.center.x, b.center.y);
      return { tapped: c.name, at: b.center };
    }
    case 'tapAt':
      await clickLogical(c.x, c.y);
      return { tapped: [c.x, c.y] };
    case 'click':
      await page.mouse.click(c.x, c.y);
      return { clicked: [c.x, c.y] };
    case 'shot': {
      const p = c.path || SHOT_PATH;
      // CPU 節減: 普段は no-draw で回し、撮影時だけ描画を戻して撮り、終わったら再び止める
      const wasNoDraw = await withTimeout(page.evaluate(() => !!window.__noDraw), 15000, 'shot-state').catch(() => false);
      try {
        if (wasNoDraw) {
          await withTimeout(page.evaluate(() => { window.__noDraw = false; }), 15000, 'shot-drawon');
          await page.waitForTimeout(c.settleMs ?? 3000); // 描画が反映されるまで待つ
        }
        await withTimeout(page.screenshot({ path: p }), 20000, 'shot');
      } finally {
        if (wasNoDraw) await withTimeout(page.evaluate(() => { window.__noDraw = true; }), 15000, 'shot-drawoff').catch(() => { });
      }
      return { shot: p, drew: wasNoDraw };
    }
    case 'shotData': {
      // ファイルに書かず、PNG を base64 で直接返すスクリーンショット。
      // 描画 on/off の扱いは 'shot' と同じ。
      const wasNoDraw = await withTimeout(page.evaluate(() => !!window.__noDraw), 15000, 'shotData-state').catch(() => false);
      try {
        if (wasNoDraw) {
          await withTimeout(page.evaluate(() => { window.__noDraw = false; }), 15000, 'shotData-drawon');
          await page.waitForTimeout(c.settleMs ?? 3000);
        }
        const buf = await withTimeout(page.screenshot({}), 20000, 'shotData');
        return { shotData: Buffer.from(buf).toString('base64'), mime: 'image/png', drew: wasNoDraw };
      } finally {
        if (wasNoDraw) await withTimeout(page.evaluate(() => { window.__noDraw = true; }), 15000, 'shotData-drawoff').catch(() => { });
      }
    }
    case 'eval': {
      const r = await withTimeout(page.evaluate(c.js), c.timeout || 15000, 'eval');
      return { result: r ?? null };
    }
    case 'drawon':
      await withTimeout(page.evaluate(() => { window.__noDraw = false; return 'draw on'; }), 15000, 'drawon');
      return { draw: 'on' };
    case 'drawoff':
      await withTimeout(page.evaluate(() => { window.__noDraw = true; return 'draw off'; }), 15000, 'drawoff');
      return { draw: 'off' };
    case 'skipped': {
      const n = await withTimeout(page.evaluate(() => window.__drawSkipped ?? -1), 15000, 'skipped');
      return { drawSkipped: n };
    }
    case 'frames':
      return { frames: page.frames().map((f) => f.url().slice(0, 140)) };
    case 'feval': {
      const fr = page.frames().find((f) => f.url().includes(cmd.match || ''));
      if (!fr) return { error: 'frame not found' };
      const r = await withTimeout(fr.evaluate(cmd.js), 20000, 'feval');
      return { result: r };
    }
    case 'fclick': {
      const fr = page.frames().find((f) => f.url().includes(cmd.match || ''));
      if (!fr) return { error: 'frame not found' };
      const r = await withTimeout(fr.evaluate((text) => {
        const els = [...document.querySelectorAll('button, a, input[type=button], input[type=submit], [role=button]')];
        const vis = (e) => { const rc = e.getBoundingClientRect(); const s = getComputedStyle(e); return rc.width > 0 && rc.height > 0 && s.display !== 'none' && s.visibility !== 'hidden'; };
        const el = els.find((e) => vis(e) && (e.textContent || e.value || '').includes(text));
        if (!el) return 'not found. visible buttons: ' + els.filter(vis).map((e) => (e.textContent || e.value || '').trim().slice(0, 30)).join(' | ');
        el.click();
        return 'clicked: ' + (el.textContent || el.value || '').trim().slice(0, 40);
      }, cmd.text), 20000, 'fclick');
      return { result: r };
    }
    case 'reload':
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
      return { reloaded: true };
    case 'reloadScripts': {
      // ファイルを再読み込み → 前の init script を Disposable で消去 → 更新版を登録 → ページ再読み込みで適用
      battleSrc = fs.readFileSync(BATTLE_PATH, 'utf8');
      autoSrc = fs.readFileSync(AUTO_PATH, 'utf8');
      wingSrc = fs.readFileSync(WING_PATH, 'utf8');
      stepSrc = fs.readFileSync(STEP_PATH, 'utf8');
      fesSrc = fs.readFileSync(FES_PATH, 'utf8');
      haloSrc = fs.readFileSync(HALO_PATH, 'utf8');
      toolsSrc = fs.readFileSync(TOOLS_PATH, 'utf8');
      hluiSrc = fs.readFileSync(HLUI_PATH, 'utf8');
      try { await hluiInit?.dispose(); } catch (e) { }
      try { await battleInit?.dispose(); } catch (e) { }
      try { await autoInit?.dispose(); } catch (e) { }
      try { await wingInit?.dispose(); } catch (e) { }
      try { await stepInit?.dispose(); } catch (e) { }
      try { await fesInit?.dispose(); } catch (e) { }
      try { await haloInit?.dispose(); } catch (e) { }
      try { await toolsInit?.dispose(); } catch (e) { }
      hluiInit = await ctx.addInitScript({ content: hostGuard(hluiSrc) });
      battleInit = await ctx.addInitScript({ content: hostGuard(battleSrc) });
      autoInit = await ctx.addInitScript({ content: hostGuard(autoSrc) });
      wingInit = await ctx.addInitScript({ content: hostGuard(wingSrc) });
      stepInit = await ctx.addInitScript({ content: hostGuard(stepSrc) });
      fesInit = await ctx.addInitScript({ content: hostGuard(fesSrc) });
      haloInit = await ctx.addInitScript({ content: hostGuard(haloSrc) });
      toolsInit = await ctx.addInitScript({ content: hostGuard(toolsSrc) });
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
      const now = await withTimeout(page.evaluate(() => ({
        probe: typeof window.__scProbe !== 'undefined',
        hlui: typeof window.__scHLUI !== 'undefined',
        hluiBridge: typeof window.__scHluiSend === 'function',
        battle: typeof window.__scBattle !== 'undefined',
        auto: typeof window.__scAuto !== 'undefined',
        wing: typeof window.__scWing !== 'undefined',
        step: typeof window.__scStep !== 'undefined',
        fes: typeof window.__scFes !== 'undefined',
        halo: typeof window.__scHalo !== 'undefined',
        tools: typeof window.__scProbe !== 'undefined' ? Object.keys(window.__scProbe.tools || {}) : [],
      })), 15000, 'reloadScripts-check').catch(() => ({ probe: false, hlui: false, battle: false, auto: false, wing: false, step: false, fes: false, halo: false, tools: [] }));
      return { scriptsReloaded: true, hluiBytes: hluiSrc.length, battleBytes: battleSrc.length, autoBytes: autoSrc.length, wingBytes: wingSrc.length, stepBytes: stepSrc.length, fesBytes: fesSrc.length, haloBytes: haloSrc.length, toolsBytes: toolsSrc.length, ...now };
    }
    case 'hluiDeliver': {
      // server → ゲーム側 __scHLUI への配送 (値変更 / 閉じる / 状態応答)
      const ok = await withTimeout(page.evaluate((m) =>
        (window.__scHLUI && typeof window.__scHLUI._deliver === 'function')
          ? window.__scHLUI._deliver(m) : false, c.payload), 15000, 'hluiDeliver')
        .catch(() => false);
      return { delivered: !!ok };
    }
    case 'wait':
      await page.waitForTimeout(c.ms || 3000);
      return { waited: c.ms || 3000 };
    default:
      return { error: 'unknown cmd ' + c.cmd };
  }
}

const rl = readline.createInterface({ input: process.stdin });
for await (const line of rl) {
  const t = line.trim();
  if (!t) continue;
  let c;
  try { c = JSON.parse(t); } catch { console.log(JSON.stringify({ error: 'bad json' })); continue; }
  if (c.cmd === 'quit') break;
  try {
    const r = await handle(c);
    console.log(JSON.stringify({ id: c.id ?? null, ...r }));
  } catch (e) {
    logToFile({ cmdError: c.cmd, error: String(e).slice(0, 300) });
    console.log(JSON.stringify({ id: c.id ?? null, error: String(e).slice(0, 300) }));
  }
}
logToFile({ session: 'end' });
await ctx.close();
console.log(JSON.stringify({ bye: true }));
