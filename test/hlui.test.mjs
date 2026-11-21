// sc-hlui.js (__scHLUI) のモック検証。転送は enza-session ブリッジ
// (__scHluiSend) を偽物に差し替えて行う。偽サーバー側ストアは
// server.mjs の handleHluiFromGame と同じ意味論で実装し、'get' への
// 応答と WebUI 由来の変更は __scHLUI._deliver で配送する。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SRC = fs.readFileSync(new URL('../sc-hlui.js', import.meta.url), 'utf8');
const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

// ---- 偽サーバーストア (server.mjs と同じ意味論)
const store = new Map(); // name -> { content, values, closed }
const sent = [];         // ページ → server のペイロード履歴

const sandbox = { console, Promise, JSON, Object, Array, Map, setTimeout, clearTimeout };
sandbox.window = sandbox;
sandbox.setInterval = (fn) => { sandbox.__pollFn = fn; return 1; };
sandbox.clearInterval = () => {};
sandbox.__scHluiSend = (p) => {
  sent.push(clone(p));
  if (p.kind === 'put') {
    const cur = store.get(p.name);
    store.set(p.name, {
      content: clone(p.content) || [],
      values: { ...((cur && cur.values) || {}), ...(p.values || {}) },
      closed: false,
    });
  } else if (p.kind === 'value') {
    const t = store.get(p.name) || { content: [], values: {}, closed: false };
    t.values[p.id] = p.value;
    store.set(p.name, t);
  } else if (p.kind === 'close') {
    store.delete(p.name);
  } else if (p.kind === 'get') {
    const t = store.get(p.name);
    const msg = t
      ? { kind: 'state', name: p.name, exists: true, content: clone(t.content), values: { ...t.values }, closed: t.closed }
      : { kind: 'state', name: p.name, exists: false };
    setTimeout(() => sandbox.__scHLUI._deliver(msg), 0);
  }
  return Promise.resolve({ ok: true });
};
vm.createContext(sandbox);
vm.runInContext(SRC, sandbox);

const H = sandbox.__scHLUI;
assert.ok(H, '__scHLUI が定義される');
assert.equal(typeof H._deliver, 'function', '_deliver がある');
const tick = () => new Promise((r) => setTimeout(r, 10));
const kinds = (name) => sent.filter((p) => p.name === name).map((p) => p.kind);

// ---- Tab の一意性とサーバー作成
const tab = H.Tab('alpha');
assert.ok(tab, 'Tab がインスタンスを返す');
assert.equal(H.Tab('alpha'), tab, '同じ name は同じインスタンス');
await tick();
assert.ok(store.has('alpha'), 'ブリッジ経由でサーバーにタブが作られる');
assert.deepEqual(kinds('alpha'), ['get', 'put'], 'get で確認してから put で作成');

// ---- writeUi / pushUi / setText
assert.equal(tab.writeUi([
  { text: 'タイトル', tag: 'h2' },
  {
    section: [
      { text: '状態', id: 'status' },
      { input: '回数', id: 'count', spec: 'number[0,slider,0,1,10]' },
    ],
    id: 'main',
  },
  { input: '有効', id: 'flag', spec: 'bool[true]' },
  { unsafehtml: '<b>x</b>' },
]), true);
await tick();
assert.equal(store.get('alpha').content.length, 4, 'writeUi の内容がサーバーへ送られる');

assert.equal(tab.writeUi([
  { text: '差し替え', id: 'status' },
  { input: '回数', id: 'count', spec: 'number[0,slider,0,1,10]' },
], 'main'), true, 'section 指定の writeUi');
assert.equal(tab.writeUi([{ text: 'x' }], 'no-such'), false, '無い section は false');
await tick();
assert.equal(store.get('alpha').content[1].section.length, 2, 'section の中身が置き換わる');
assert.equal(tab.pushUi([{ text: '追加', id: 'status2' }], 'main'), true);
assert.equal(tab.pushUi([{ text: '末尾' }]), true);
await tick();
assert.equal(store.get('alpha').content[1].section.length, 3, 'pushUi は section へ追加');
assert.equal(store.get('alpha').content.length, 5, 'pushUi は root へ追加');

assert.equal(tab.setText('status', '実行中'), true);
assert.equal(tab.setText('nope', 'x'), false);
await tick();
assert.equal(store.get('alpha').content[1].section[0].text, '実行中', 'setText がサーバーへ届く');

// ---- getValue / setValue
assert.equal(tab.getValue('flag'), true, '未設定なら spec の規定値 (bool[true])');
assert.equal(tab.getValue('count'), 0, 'slider の規定値は 0');
assert.equal(tab.getValue('missing'), undefined);
tab.setValue('flag', false);
await tick();
assert.equal(tab.getValue('flag'), false);
assert.equal(store.get('alpha').values.flag, false, 'setValue がブリッジ経由で届く');

// ---- ポーリング: WebUI 側の変更を取り込む
store.get('alpha').values.count = 9;
sandbox.__pollFn(); // 'get' を送る → 応答が _deliver で返る
await tick();
assert.equal(tab.getValue('count'), 9, 'ポーリングで WebUI 側の値を取り込む');

// ---- WebUI 側で閉じられた (server が closed にして _deliver close)
store.get('alpha').closed = true;
assert.equal(H._deliver({ kind: 'close', name: 'alpha' }), true);
assert.equal(tab.state(), true, 'state() は閉じていることを返す');
assert.equal(H._deliver({ kind: 'close', name: 'ghost' }), false, '無いタブへの配送は false');

// ---- 閉じた後に Tab() すると新しいインスタンスで開き直す (サーバー側も復活)
const tab2 = H.Tab('alpha');
assert.notEqual(tab2, tab, '閉じた後の Tab は新しいインスタンス');
await tick();
assert.equal(store.get('alpha').closed, false, 'サーバー側タブが復活する');

// ---- close() はサーバーからも消える
tab2.close();
await tick();
assert.equal(tab2.state(), true);
assert.equal(store.has('alpha'), false, 'close でサーバーから削除される');

// ---- サーバー側に既存タブがある場合は引き継ぐ (開き直さない)
store.set('beta', { content: [{ text: '既存', id: 't1' }], values: { x: 1 }, closed: false });
const beta = H.Tab('beta');
await tick();
assert.equal(beta.content.length, 1, '既存タブの content を引き継ぐ');
assert.equal(beta.content[0].text, '既存');
assert.equal(beta.getValue('x'), 1, '既存タブの values を引き継ぐ');
assert.ok(!kinds('beta').includes('put'), '引き継ぎ時は put で上書きしない');

console.log('hlui.test: ok');
