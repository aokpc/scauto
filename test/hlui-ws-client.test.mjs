// sc-hlui.js の WebSocket 主経路の検証。偽 WebSocket でサーバーを
// 模し、put/get が WS で流れ、api (eval/shot/cmd) が id 相関で
// 応答を返すこと、table ノードと setText (セル) を確認する。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SRC = fs.readFileSync(new URL('../sc-hlui.js', import.meta.url), 'utf8');
const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

const store = new Map();
const sent = [];
let fakeWs = null;

class FakeWebSocket {
  constructor(url) {
    this.url = url;
    fakeWs = this;
    setTimeout(() => { if (this.onopen) this.onopen(); }, 0);
  }
  send(data) {
    const p = JSON.parse(data);
    sent.push(clone(p));
    if (p.kind === 'put') {
      const cur = store.get(p.name);
      store.set(p.name, { content: clone(p.content) || [], values: { ...((cur && cur.values) || {}) }, closed: false });
    } else if (p.kind === 'value') {
      const t = store.get(p.name) || { content: [], values: {}, closed: false };
      t.values[p.id] = p.value; store.set(p.name, t);
    } else if (p.kind === 'close') {
      store.delete(p.name);
    } else if (p.kind === 'get') {
      const t = store.get(p.name);
      this._respond(t
        ? { kind: 'state', name: p.name, exists: true, content: clone(t.content), values: { ...t.values }, closed: t.closed }
        : { kind: 'state', name: p.name, exists: false });
    } else if (p.kind === 'eval') {
      this._respond({ kind: 'evalResult', id: p.id, result: 42 });
    } else if (p.kind === 'shot') {
      this._respond({ kind: 'shotResult', id: p.id, data: 'AAAA', dataUrl: 'data:image/png;base64,AAAA', mime: 'image/png' });
    } else if (p.kind === 'cmd') {
      this._respond({ kind: 'cmdResult', id: p.id, result: { echoed: p.command.cmd } });
    }
  }
  _respond(msg) { setTimeout(() => { if (this.onmessage) this.onmessage({ data: JSON.stringify(msg) }); }, 0); }
  close() {}
}

const sandbox = { console, Promise, JSON, Object, Array, Map, setTimeout, clearTimeout, WebSocket: FakeWebSocket };
sandbox.window = sandbox;
sandbox.setInterval = (fn) => { sandbox.__pollFn = fn; return 1; };
sandbox.clearInterval = () => {};
// ブリッジ (__scHluiSend) は置かない: WS だけで動くことを確認する
vm.createContext(sandbox);
vm.runInContext(SRC, sandbox);

const H = sandbox.__scHLUI;
const tick = () => new Promise((r) => setTimeout(r, 10));
await tick();
assert.equal(H.version, '0.3.0');
assert.equal(H.wsConnected(), true, 'WS が接続済みになる');
assert.ok(fakeWs.url.endsWith('/api/hlui'), '接続先は /api/hlui: ' + fakeWs.url);
assert.ok(fakeWs.url.startsWith('ws://127.0.0.1:8080'), 'ws://127.0.0.1:8080 へ接続: ' + fakeWs.url);

const tab = H.Tab('ws-alpha');
await tick();
assert.ok(store.has('ws-alpha'), 'WS 経由でサーバーにタブが作られる');
assert.deepEqual(sent.filter((p) => p.name === 'ws-alpha').map((p) => p.kind), ['get', 'put'], 'get→put が WS で流れる');

// ---- table ノード (二次元配列、セルは text のみ)
assert.equal(tab.writeUi([
  { text: '表', tag: 'h2' },
  {
    table: [
      [{ text: '名前', id: 'c00' }, { text: '値' }],
      [{ text: 'Vo' }, { text: '100', id: 'c11' }],
    ],
    id: 'tbl',
  },
]), true);
await tick();
assert.equal(store.get('ws-alpha').content[1].table[1][1].text, '100', 'table がサーバーへ送られる');
assert.equal(tab.setText('c11', '250'), true, 'table セルへの setText');
await tick();
assert.equal(store.get('ws-alpha').content[1].table[1][1].text, '250');
assert.equal(tab.setText('c00', '名前2'), true);

// ---- api: 直接 JS / スクショ / コマンド (WS 相関応答)
assert.equal(await H.api.eval('1+1'), 42, 'api.eval が evalResult を返す');
const shot = await H.api.shot();
assert.equal(shot.data, 'AAAA');
assert.equal(shot.dataUrl, 'data:image/png;base64,AAAA');
assert.deepEqual(await H.api.cmd({ cmd: 'status' }), { echoed: 'status' }, 'api.cmd が cmdResult.result を返す');
assert.ok(sent.some((p) => p.kind === 'shot') && sent.some((p) => p.kind === 'eval') && sent.some((p) => p.kind === 'cmd'),
  'shot/eval/cmd が WS で送られた');

console.log('hlui-ws-client.test: ok');
