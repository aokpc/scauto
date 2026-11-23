// shinycolors-hlui.user.js (__scHLUI の Tab 専用 userscript 版) のモック検証。
//   - __scHLUI が無い環境では Tab 機能だけが定義される (api は無い)
//   - 既に __scHLUI がある環境では即 return して既存を壊さない
// 転送は enza-session ブリッジ (__scHluiSend) の偽物で検証する
// (hlui.test.mjs と同じ意味論の最小版)。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SRC = fs.readFileSync(new URL('../shinycolors-hlui.user.js', import.meta.url), 'utf8');
const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

function makeWorld(preload) {
  const store = new Map();
  const sent = [];
  const sandbox = { console, Promise, JSON, Object, Array, Map, setTimeout, clearTimeout };
  sandbox.window = sandbox;
  sandbox.setInterval = () => 1;
  sandbox.clearInterval = () => {};
  sandbox.__scHluiSend = (p) => {
    sent.push(clone(p));
    if (p.kind === 'put') store.set(p.name, { content: clone(p.content) || [], values: {}, closed: false });
    if (p.kind === 'get') {
      const t = store.get(p.name);
      const msg = t
        ? { kind: 'state', name: p.name, exists: true, content: clone(t.content), values: { ...t.values }, closed: t.closed }
        : { kind: 'state', name: p.name, exists: false };
      setTimeout(() => sandbox.__scHLUI._deliver(msg), 0);
    }
    return Promise.resolve({ ok: true });
  };
  if (preload) preload(sandbox);
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox);
  return { sandbox, store, sent };
}

const tick = () => new Promise((r) => setTimeout(r, 10));

// ---- 1. 通常: Tab 機能だけが定義され、タブがサーバーに作られる
{
  const w = makeWorld();
  const H = w.sandbox.__scHLUI;
  assert.ok(H, '__scHLUI が定義される');
  assert.equal(typeof H.Tab, 'function', 'Tab がある');
  assert.equal(typeof H.tabs, 'function', 'tabs がある');
  assert.equal(typeof H._deliver, 'function', '_deliver がある');
  assert.equal(H.api, undefined, 'api (shot/cmd/eval) は含まない');
  assert.equal(H.wsConnected, undefined, 'wsConnected は含まない');
  const tab = H.Tab('alpha');
  assert.ok(tab, 'Tab がインスタンスを返す');
  assert.equal(H.Tab('alpha'), tab, '同じ name は同じインスタンス');
  await tick();
  assert.ok(w.store.has('alpha'), 'ブリッジ経由でサーバーにタブが作られる');
  tab.writeUi([{ text: '見出し', tag: 'h2' }, { input: '有効', id: 'enabled', spec: 'bool[true]' }]);
  await tick();
  assert.equal(tab.getValue('enabled'), true, 'spec の規定値が読める');
  console.log('ok: userscript 版 HLUI (Tab のみ) が動作する');
}

// ---- 2. 既存の __scHLUI がある場合は即 return (上書きしない)
{
  const sentinel = { version: 'existing', Tab: () => null };
  const w = makeWorld((s) => { s.__scHLUI = sentinel; });
  assert.equal(w.sandbox.__scHLUI, sentinel, '既存の __scHLUI がそのまま残る');
  assert.equal(w.sent.length, 0, 'サーバーへ何も送らない');
  console.log('ok: 既存 __scHLUI がある場合は即 return');
}

console.log('HLUI-USERSCRIPT TESTS PASSED');
