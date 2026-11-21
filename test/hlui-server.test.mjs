// tool/scheadless/server.mjs の /api/hlui/* の検証。
// テスト用ポートでサーバーを起動し、REST の意味論と CORS を確認する。
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = 18099;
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
    try {
      const r = await fetch(BASE + '/api/info');
      if (r.ok) return;
    } catch { /* 起動待ち */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not start: ' + serverLog);
}

try {
  await waitReady();
  const j = async (r) => ({ status: r.status, headers: r.headers, body: await r.json().catch(() => null) });

  // PUT でタブ作成 → GET 一覧 / 個別
  let r = await j(await fetch(BASE + '/api/hlui/tabs/tabA', {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ content: [{ text: 'hi', id: 's' }] }),
  }));
  assert.equal(r.status, 200, 'PUT でタブ作成');
  assert.equal(r.headers.get('access-control-allow-origin'), '*', 'CORS ヘッダが付く');
  assert.equal(r.headers.get('access-control-allow-private-network'), 'true', 'PNA ヘッダが付く (公開サイト→localhost の fetch に必須)');
  r = await j(await fetch(BASE + '/api/hlui/tabs'));
  assert.deepEqual(r.body.tabs.map((t) => t.name), ['tabA'], '一覧に tabA');
  assert.equal(r.body.tabs[0].content[0].text, 'hi');

  // values の POST (WebUI / ゲーム側共通)
  r = await j(await fetch(BASE + '/api/hlui/tabs/tabA/values', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'enabled', value: false }),
  }));
  assert.equal(r.status, 200);
  assert.equal(r.body.tab.values.enabled, false, 'values が保存される');
  r = await j(await fetch(BASE + '/api/hlui/tabs/tabA/values', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ value: 1 }),
  }));
  assert.equal(r.status, 400, 'id 無しの values は 400');

  // close → 一覧から消えるが個別 GET では closed が見える
  r = await j(await fetch(BASE + '/api/hlui/tabs/tabA/close', { method: 'POST' }));
  assert.equal(r.status, 200);
  r = await j(await fetch(BASE + '/api/hlui/tabs'));
  assert.deepEqual(r.body.tabs, [], 'closed タブは一覧に出ない');
  r = await j(await fetch(BASE + '/api/hlui/tabs/tabA'));
  assert.equal(r.body.tab.closed, true, '個別 GET では closed=true');

  // PUT し直すと開いた状態に戻る
  r = await j(await fetch(BASE + '/api/hlui/tabs/tabA', {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ content: [] }),
  }));
  assert.equal(r.body.tab.closed, false, 'PUT で復活する');

  // DELETE → 404
  r = await j(await fetch(BASE + '/api/hlui/tabs/tabA', { method: 'DELETE' }));
  assert.equal(r.status, 200);
  r = await j(await fetch(BASE + '/api/hlui/tabs/tabA'));
  assert.equal(r.status, 404, 'DELETE 後は 404');

  // OPTIONS (プリフライト)
  const opt = await fetch(BASE + '/api/hlui/tabs/tabA', { method: 'OPTIONS' });
  assert.equal(opt.status, 204, 'OPTIONS は 204');
  assert.equal(opt.headers.get('access-control-allow-origin'), '*');

  // /shot.png はセッション未起動時は 409 (shotData 経路でも同じ)
  const shotRes = await fetch(BASE + '/shot.png');
  assert.equal(shotRes.status, 409, '/shot.png はセッション未起動で 409');

  console.log('ok: hlui-server (PUT/GET/values/close/DELETE/CORS)');
  console.log('HLUI-SERVER TESTS PASSED');
} finally {
  child.kill('SIGTERM');
  await Promise.race([
    new Promise((r) => child.once('exit', r)),
    new Promise((r) => setTimeout(r, 5000)),
  ]);
  try { child.kill('SIGKILL'); } catch { /* noop */ }
}
