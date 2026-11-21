// scheadless client: scheadless server (localhost:8080) への CLI。
//
//   node client.mjs status                 サーバーとセッションの状態
//   node client.mjs start                  セッション起動 (ready まで待つ)
//   node client.mjs stop                   セッション終了
//   node client.mjs cmd '{"cmd":"status"}' ドライバコマンドをそのまま送る
//   node client.mjs snap                   スナップショット取得
//   node client.mjs shot                   スクリーンショット
//   node client.mjs tap 568 320            論理座標タップ
//   node client.mjs tapText 決定           テキストでタップ
//   node client.mjs eval 'window.__scProbe.state'  式を評価
//   node client.mjs cookies cook.json      cookie を設定 (セッション停止中のみ)
//
// サーバー URL は env SCHEADLESS_URL (既定 http://127.0.0.1:8080)。
import fs from 'node:fs';

const BASE = process.env.SCHEADLESS_URL || 'http://127.0.0.1:8080';

async function call(method, pathName, body) {
  const res = await fetch(BASE + pathName, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({ ok: false, error: 'non-json response: ' + res.status }));
  return { status: res.status, data };
}

function print({ status, data }) {
  console.log(JSON.stringify(data, null, 1));
  if (status >= 400 || data.ok === false) process.exitCode = 1;
}

const [cmd, ...args] = process.argv.slice(2);
try {
  switch (cmd) {
    case 'status':
      print(await call('GET', '/status'));
      break;
    case 'start':
      print(await call('POST', '/session/start'));
      break;
    case 'stop':
      print(await call('POST', '/session/stop'));
      break;
    case 'cmd':
      print(await call('POST', '/session/cmd', JSON.parse(args.join(' '))));
      break;
    case 'snap':
      print(await call('POST', '/session/cmd', { cmd: 'snapshot' }));
      break;
    case 'shot':
      print(await call('POST', '/session/cmd', { cmd: 'shot' }));
      break;
    case 'tap':
      print(await call('POST', '/session/cmd', { cmd: 'tapAt', x: Number(args[0]), y: Number(args[1]) }));
      break;
    case 'tapText':
      print(await call('POST', '/session/cmd', { cmd: 'tapText', text: args.join(' ') }));
      break;
    case 'eval':
      print(await call('POST', '/session/cmd', { cmd: 'eval', js: args.join(' ') }));
      break;
    case 'cookies': {
      const input = JSON.parse(fs.readFileSync(args[0], 'utf8'));
      print(await call('POST', '/cookies', input));
      break;
    }
    default:
      console.error('usage: node client.mjs <status|start|stop|cmd|snap|shot|tap|tapText|eval|cookies> ...');
      process.exitCode = 2;
  }
} catch (e) {
  console.error('client error:', String(e && e.message || e));
  process.exitCode = 1;
}
