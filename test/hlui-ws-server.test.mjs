// tool/scheadless/server.mjs の WebSocket (/api/hlui) の検証。
// テスト用ポートでサーバーを起動し、実 WebSocket で HLUI 中継と
// API 操作 (shot / cmd / eval) の応答形式を確認する。
// セッションは起動しないので shot/cmd/eval はエラー応答になる
// (形式と相関 id の確認が目的。成功系は実機検証で確認する)。
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = 18098;
const BASE = `http://127.0.0.1:${PORT}`;
const serverDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'tool', 'scheadless');

const child = spawn(process.execPath, ['server.mjs'], {
  cwd: serverDir,
  env: { ...process.env, SCHEADLESS_PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
child.stdout.on('data', (d) => { serverLog += d; });
child.stderr.on('data', (d) => { serverLog += d; });

async function waitReady() {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(BASE + '/api/info'); if (r.ok) return; } catch { /* 起動待ち */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not start: ' + serverLog);
}

function connectWs() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/api/hlui`);
    const waiters = new Map(); // key -> resolve
    const inbox = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      inbox.push(msg);
      for (const [key, fn] of [...waiters]) {
        if (key(msg)) { waiters.delete(key); fn(msg); }
      }
    });
    ws.waitFor = (pred, ms = 3000) => new Promise((res, rej) => {
      const hit = inbox.find(pred);
      if (hit) return res(hit);
      const timer = setTimeout(() => rej(new Error('ws wait timeout; inbox=' + JSON.stringify(inbox))), ms);
      waiters.set(pred, (m) => { clearTimeout(timer); res(m); });
    });
    ws.addEventListener('open', () => resolve(ws));
    ws.addEventListener('error', reject);
  });
}

try {
  await waitReady();
  const ws = await connectWs();

  // ping → pong
  ws.send(JSON.stringify({ kind: 'ping', id: 'p1' }));
  const pong = await ws.waitFor((m) => m.kind === 'pong');
  assert.equal(pong.id, 'p1');

  // HLUI put → HTTP 側ストアに現れる
  ws.send(JSON.stringify({ kind: 'put', name: 'wsTab', content: [{ text: 'hi', tag: 'p', id: 's' }, { table: [[{ text: 'a' }, { text: 'b' }]] }] }));
  await new Promise((r) => setTimeout(r, 200));
  let r = await fetch(BASE + '/api/hlui/tabs');
  let body = await r.json();
  assert.deepEqual(body.tabs.map((t) => t.name), ['wsTab'], 'WS put がストアに入る');
  assert.equal(body.tabs[0].content[1].table[0][1].text, 'b', 'table もそのまま保持される');

  // HLUI get → state が WS で返る
  ws.send(JSON.stringify({ kind: 'get', name: 'wsTab' }));
  const state = await ws.waitFor((m) => m.kind === 'state' && m.name === 'wsTab');
  assert.equal(state.exists, true);
  assert.equal(state.content[0].text, 'hi');

  // value → ストア反映
  ws.send(JSON.stringify({ kind: 'value', name: 'wsTab', id: 'flag', value: true }));
  await new Promise((r2) => setTimeout(r2, 200));
  r = await fetch(BASE + '/api/hlui/tabs/wsTab');
  body = await r.json();
  assert.equal(body.tab.values.flag, true);

  // WebUI (HTTP) からの値変更が WS クライアントへ配送される
  await fetch(BASE + '/api/hlui/tabs/wsTab/values', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'flag', value: false }),
  });
  const delivered = await ws.waitFor((m) => m.kind === 'value' && m.id === 'flag');
  assert.equal(delivered.value, false, 'HTTP 由来の変更が WS でゲーム側へ届く');

  // API 操作: セッション未起動なのでエラー応答 (相関 id 付き)
  ws.send(JSON.stringify({ kind: 'eval', id: 'e1', js: '1+1' }));
  const ev = await ws.waitFor((m) => m.kind === 'evalResult');
  assert.equal(ev.id, 'e1');
  assert.ok(ev.error && ev.error.includes('not ready'), 'eval はセッション未起動エラー: ' + ev.error);

  ws.send(JSON.stringify({ kind: 'cmd', id: 'c1', command: { cmd: 'status' } }));
  const cm = await ws.waitFor((m) => m.kind === 'cmdResult');
  assert.equal(cm.id, 'c1');
  assert.ok(cm.error && cm.error.includes('not ready'), 'cmd はセッション未起動エラー');

  ws.send(JSON.stringify({ kind: 'shot', id: 's1' }));
  const sh = await ws.waitFor((m) => m.kind === 'shotResult');
  assert.equal(sh.id, 's1');
  assert.ok(sh.error, 'shot はセッション未起動エラー');

  ws.close();
  console.log('ok: hlui-ws-server (WS put/get/value/deliver + shot/cmd/eval 応答)');
  console.log('HLUI-WS-SERVER TESTS PASSED');
} finally {
  child.kill('SIGTERM');
  await Promise.race([
    new Promise((r) => child.once('exit', r)),
    new Promise((r) => setTimeout(r, 5000)),
  ]);
  try { child.kill('SIGKILL'); } catch { /* noop */ }
}
